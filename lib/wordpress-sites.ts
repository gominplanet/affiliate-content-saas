/**
 * Helpers for the multi-site WordPress feature (Pro tier).
 *
 * The wordpress_sites table replaces the singular `integrations.wordpress_*`
 * columns. Pro plans support up to 10 sites (one per niche / client / project);
 * Creator + Studio stay at 1 site (the existing behaviour, just stored in
 * the new table).
 *
 * DOWNGRADE HANDLING
 * ------------------
 * A Pro can connect up to 10 sites. If they later drop to Creator (cap 1) we
 * NEVER delete or disconnect anything — their rows, credentials and live
 * WordPress content are left completely untouched. Instead the cap is enforced
 * at PUBLISH time: the first `cap` sites in canonical order (default first)
 * stay "active"; the rest are "paused" in MVP until they upgrade again or pick
 * a different site to keep active (by making it the default). See
 * resolvePublishableSiteIds + the guard inside getWordPressCredentials.
 *
 * USAGE
 * -----
 * Every WP route that used to read integrations.wordpress_* now reads via
 * one of:
 *
 *   getDefaultSite(supabase, userId)     // most common path
 *   getSite(supabase, userId, siteId)    // when the user explicitly picks
 *   listSites(supabase, userId)          // Settings UI + site pickers
 *
 * The route can optionally accept a `siteId` query/body param so the user
 * can target a non-default site for a single action (e.g. "publish this
 * comparison to my Wine blog, not my main").
 *
 * BACKWARDS COMPAT
 * ----------------
 * Phase 1 (this file) ONLY backfills + exposes helpers. The actual route
 * migration happens in Phase 3. Until then, routes still read the legacy
 * integrations.wordpress_* columns. Both paths return the same data because
 * the migration backfilled wordpress_sites from integrations.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { maybeDecrypt, maybeEncrypt } from '@/lib/secrets'
import type { Database } from '@/lib/types/database'
import { TIERS, normalizeTier, type Tier } from '@/lib/tier'
import { createAdminClient } from '@/lib/supabase/admin'

type Client = SupabaseClient<Database>

/** THE SITE ROWS ARE READ WITH THE SERVER KEY. A team member (VA) never reads
 *  the owner's WordPress app password or posting key (Seb, 2026-12-20: "The
 *  VA should never see the WordPress app password and posting key").
 *  Migration 504 closed the database read that let an accepted team member
 *  load the owner's rows, credentials included, straight from the browser.
 *  The server still publishes for them, so it reads the owner's sites here
 *  with its own key, scoped by the user id the route resolved on the server,
 *  and every route hands the browser the safe fields only (the sites list
 *  strips appPassword and apiToken). The client passed in is kept in the
 *  signatures so no caller changed. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const siteReader = (_sb: Client): Client => createAdminClient() as unknown as Client

/** A single WordPress site connection. The shape consumers care about — we
 *  drop the timestamps + display_order that the Settings UI handles itself. */
export interface WordPressSite {
  id: string
  label: string
  url: string
  username: string
  appPassword: string
  apiToken: string | null
  isDefault: boolean
  /** Bring-your-own-theme: MVP only generates articles for this site and
   *  suppresses MVP theme/plugin/curation surfaces. Default false. */
  contentOnly: boolean
  /** How the in-article affiliate CTA renders: a styled MVP button, or a
   *  plain themed text link that inherits the creator's own theme. */
  ctaStyle: 'button' | 'link'
  /** Optional creator-chosen Geniuslink group name for this blog's links.
   *  Null → MVP derives the group name from the domain. */
  geniuslinkGroupName?: string | null
}

/** Per-tier site cap. Reads from `lib/tier.ts` so future tier changes
 *  (e.g. raising Pro from 10 → 15 sites) only need a TIERS update.
 *  Per the 2026-06-04 matrix: trial/creator/studio = 1, pro = 10, admin = 999. */
export function maxSitesForTier(tier: Tier): number {
  return TIERS[normalizeTier(tier)].sites
}

/** Read the user's current tier from integrations. Used by the publish-time
 *  downgrade guard when the caller didn't already have the tier in hand. */
async function fetchTier(supabase: Client, userId: string): Promise<Tier> {
  const { data } = await supabase
    .from('integrations')
    .select('tier')
    .eq('user_id', userId)
    .maybeSingle()
  return normalizeTier((data as { tier?: string | null } | null)?.tier)
}

/** The set of site IDs the user is allowed to PUBLISH to right now, given their
 *  tier's site cap.
 *
 *  Canonical order (default first, then display_order, then created_at — the
 *  same order listSites returns) means the first `cap` sites are "active"; any
 *  beyond that are "paused". A Pro who connected 3 sites and dropped to Creator
 *  (cap 1) keeps all 3 rows, but only their default publishes until they
 *  upgrade again or promote a different site to default.
 *
 *  NEVER destructive: this only decides publish eligibility. Paused sites keep
 *  their rows, credentials, labels and live WordPress content untouched. The
 *  default site is always index 0, so it is never paused — a downgraded user
 *  can always still publish to their primary blog. */
export async function resolvePublishableSiteIds(
  supabase: Client,
  userId: string,
  tier: Tier,
): Promise<Set<string>> {
  const cap = maxSitesForTier(tier)
  const sites = await listSites(supabase, userId)
  return new Set(sites.slice(0, cap).map(s => s.id))
}

/** True when a specific connected site is currently PAUSED for the user's tier
 *  (i.e. over the site cap after a downgrade). Sentinels + the default primary
 *  are never paused. Convenience wrapper over resolvePublishableSiteIds. */
export async function isSitePaused(
  supabase: Client,
  userId: string,
  siteId: string,
  tier: Tier,
): Promise<boolean> {
  if (!siteId || siteId === 'legacy' || siteId === 'default') return false
  const allowed = await resolvePublishableSiteIds(supabase, userId, tier)
  return !allowed.has(siteId)
}

/** Whether the user can add another site (true when below their tier cap).
 *  The DB-level trigger enforces the hard cap; this is for UX gating. */
export async function canAddSite(
  supabase: Client,
  userId: string,
  tier: Tier,
): Promise<{ allowed: boolean; current: number; cap: number }> {
  const { count } = await siteReader(supabase)
    .from('wordpress_sites')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
  const current = count ?? 0
  const cap = maxSitesForTier(tier)
  return { allowed: current < cap, current, cap }
}

/** All connected sites for a user, default first then by display_order.
 *  Returns empty array if none — the calling route should check and surface
 *  "WordPress not connected" to the user.
 *
 *  Single-site users get a 1-element array; multi-site users get up to 5. */
export async function listSites(
  supabase: Client,
  userId: string,
): Promise<WordPressSite[]> {
  const { data, error } = await siteReader(supabase)
    .from('wordpress_sites')
    .select('id, label, url, username, app_password, api_token, is_default, display_order, content_only, cta_style, geniuslink_group_name')
    .eq('user_id', userId)
    .order('is_default', { ascending: false })
    .order('display_order', { ascending: true })
    .order('created_at', { ascending: true })
  if (error || !data) return []
  return (data as unknown as WordPressSiteRow[]).map(rowToSite)
}

/** Default site for the user — what generations + publish actions target
 *  unless the user explicitly picks another. Returns null when the user has
 *  no sites connected.
 *
 *  Falls back to legacy integrations.wordpress_* when wordpress_sites is empty
 *  AND integrations has a WP connection. This bridge is here ONLY while
 *  Phase 1 + 2 + 3 are in flight; remove it when Phase 3 ships. */
export async function getDefaultSite(
  supabase: Client,
  userId: string,
): Promise<WordPressSite | null> {
  // 1. Prefer the new table — that's the post-migration source of truth.
  const { data } = await siteReader(supabase)
    .from('wordpress_sites')
    .select('id, label, url, username, app_password, api_token, is_default, display_order, content_only, cta_style, geniuslink_group_name')
    .eq('user_id', userId)
    .eq('is_default', true)
    .maybeSingle()
  if (data) return rowToSite(data as unknown as WordPressSiteRow)

  // 2. No default? Take whatever ONE site they have — handles the edge case
  //    where a user has sites but none is_default (shouldn't happen because
  //    backfill marks one true, but a partial restore could).
  const { data: any1 } = await siteReader(supabase)
    .from('wordpress_sites')
    .select('id, label, url, username, app_password, api_token, is_default, display_order, content_only, cta_style, geniuslink_group_name')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (any1) return rowToSite(any1 as unknown as WordPressSiteRow)

  // 3. Bridge: read from legacy integrations columns. Lets Phase 1 ship
  //    without breaking every WP route for users whose backfill somehow
  //    didn't pick them up. Remove this branch when Phase 3 completes.
  const { data: legacy } = await supabase
    .from('integrations')
    .select('wordpress_url, wordpress_username, wordpress_app_password, wordpress_api_token, content_only, cta_style')
    .eq('user_id', userId)
    .maybeSingle()
  if (
    legacy?.wordpress_url &&
    legacy?.wordpress_username &&
    legacy?.wordpress_app_password
  ) {
    // Same transparent decryption as rowToSite — handles legacy
    // plaintext + new encrypted rows uniformly.
    const legacyRow = legacy as Record<string, unknown>
    return {
      id: 'legacy',
      label: 'Main',
      url: legacy.wordpress_url,
      username: legacy.wordpress_username,
      appPassword: maybeDecrypt(legacy.wordpress_app_password) ?? '',
      apiToken: maybeDecrypt(legacy.wordpress_api_token) ?? null,
      isDefault: true,
      contentOnly: legacyRow.content_only === true,
      ctaStyle: legacyRow.cta_style === 'link' ? 'link' : 'button',
    }
  }
  return null
}

/** Drop-in replacement for the legacy
 *  `select('wordpress_url, wordpress_username, wordpress_app_password, wordpress_api_token').from('integrations')`
 *  pattern. Returns credentials in the SAME snake_case shape so every WP route
 *  can swap a 4-line `from('integrations')` call for a 1-line helper call
 *  without renaming anything downstream.
 *
 *  PASS A siteId WHEN: the route is targeting a specific user-picked site
 *  (e.g. content-page "publish to my Wine blog" dropdown sends siteId in body).
 *  OMIT siteId WHEN: there's no user choice in scope and the action should
 *  go to the user's default site (cron jobs, backfills, single-site users).
 *
 *  RESOLUTION ORDER:
 *  1. siteId provided → that exact site (RLS-scoped to the user).
 *  2. siteId 'legacy' / 'default' / null / undefined → default site.
 *  3. No default but exactly one site exists → that single site.
 *  4. No rows at all → legacy integrations.wordpress_* (Phase-3 bridge).
 *  5. Still nothing → returns null. Caller must surface "WordPress not connected".
 *
 *  RETURNS site_id + site_label alongside the credentials so routes that
 *  WRITE to blog_posts can populate wordpress_site_id without a second query. */
export async function getWordPressCredentials(
  supabase: Client,
  userId: string,
  siteId?: string | null,
  opts?: {
    /** The user's tier, if the caller already has it — saves a lookup for the
     *  downgrade guard. Omit and we read it ourselves when needed. */
    tier?: Tier
    /** Skip the publish-time site-cap (downgrade) guard. Use ONLY for
     *  maintenance/read paths that must still reach a paused site (e.g. a
     *  cleanup that touches every connected blog). Default false. */
    skipCapGuard?: boolean
  },
): Promise<{
  wordpress_url: string
  wordpress_username: string
  wordpress_app_password: string
  wordpress_api_token: string | null
  site_id: string
  site_label: string
  content_only: boolean
  cta_style: 'button' | 'link'
} | null> {
  const site = siteId
    ? await getSite(supabase, userId, siteId)
    : await getDefaultSite(supabase, userId)
  if (!site) return null

  // Downgrade guard. Only bites when an EXPLICIT, non-default site is targeted
  // and that site is over the user's current tier cap ("paused"). The default
  // primary is always index 0 in canonical order, so it is never paused — a
  // downgraded user can always still publish to their main blog. Cron jobs and
  // single-site users hit the default path and never pay the extra lookup.
  if (!opts?.skipCapGuard && site.id !== 'legacy' && !site.isDefault) {
    const tier = opts?.tier ?? (await fetchTier(supabase, userId))
    const allowed = await resolvePublishableSiteIds(supabase, userId, tier)
    if (!allowed.has(site.id)) return null
  }

  return {
    wordpress_url: site.url,
    wordpress_username: site.username,
    wordpress_app_password: site.appPassword,
    wordpress_api_token: site.apiToken,
    site_id: site.id,
    site_label: site.label,
    content_only: site.contentOnly,
    cta_style: site.ctaStyle,
  }
}

/** Specific site by id, scoped to the user (RLS enforces same; this
 *  query just makes the not-found case explicit for the caller). */
export async function getSite(
  supabase: Client,
  userId: string,
  siteId: string,
): Promise<WordPressSite | null> {
  // Sentinel 'legacy' means "use the default site" — keeps callers simple
  // during the migration window.
  if (siteId === 'legacy' || siteId === 'default' || !siteId) {
    return getDefaultSite(supabase, userId)
  }
  const { data } = await siteReader(supabase)
    .from('wordpress_sites')
    .select('id, label, url, username, app_password, api_token, is_default, display_order, content_only, cta_style, geniuslink_group_name')
    .eq('user_id', userId)
    .eq('id', siteId)
    .maybeSingle()
  return data ? rowToSite(data as unknown as WordPressSiteRow) : null
}

/** Mark a site as default. Atomic: clears the previous default in the
 *  same transaction so we never have two defaults (the partial unique
 *  index would reject the second one anyway, but this avoids the user
 *  having to dance around it).
 *
 *  Errors when site_id doesn't belong to the user — RLS handles that. */
export async function setDefaultSite(
  supabase: Client,
  userId: string,
  siteId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  // Clear the existing default first. The partial unique index would reject
  // the new is_default = true if we didn't unset the old one first.
  const { error: clearErr } = await supabase
    .from('wordpress_sites')
    .update({ is_default: false })
    .eq('user_id', userId)
    .eq('is_default', true)
  if (clearErr) return { ok: false, error: clearErr.message }

  const { error } = await supabase
    .from('wordpress_sites')
    .update({ is_default: true })
    .eq('user_id', userId)
    .eq('id', siteId)
  if (error) return { ok: false, error: error.message }
  return { ok: true }
}

/** Add a new site. Tier-gates BEFORE the insert (the DB trigger also
 *  enforces a hard 10-cap as a safety net regardless of tier). The first
 *  site a user adds becomes the default automatically.
 *
 *  Verifies the credentials WORK against WordPress before the insert.
 *  Without this, a user with bad creds (typo, wrong AP, plugin not
 *  installed) would still see their site in the picker, then hit
 *  publish errors silently. Now we refuse with a specific reason. */
export async function addSite(
  supabase: Client,
  userId: string,
  tier: Tier,
  input: {
    label: string
    url: string
    username: string
    appPassword: string
    apiToken?: string | null
    /** Set to true to skip the live WP verification — useful for tests
     *  or callers that already ran probeUnverifiedCreds. Default false. */
    skipVerify?: boolean
    /** Bring-your-own-theme: create the site in content-only mode straight
     *  away (onboarding path 2). Default false (full MVP treatment). */
    contentOnly?: boolean
    /** In-article CTA style for this site. Default 'button'. */
    ctaStyle?: 'button' | 'link'
  },
): Promise<{ ok: true; site: WordPressSite } | { ok: false; error: string; code?: string }> {
  const cap = await canAddSite(supabase, userId, tier)
  if (!cap.allowed) {
    return {
      ok: false,
      error: tier === 'pro'
        ? `You've reached the ${cap.cap}-site limit for Pro. Remove a site first.`
        : `Multi-site is a Pro feature. Upgrade to Pro to connect up to ${maxSitesForTier('pro')} WordPress sites.`,
      code: 'tier_capped',
    }
  }

  // Verify the credentials work before saving anything. Imports inline to
  // avoid a circular dep at module load (wordpress-health imports this
  // file's getWordPressCredentials).
  if (!input.skipVerify) {
    const { probeUnverifiedCreds } = await import('./wordpress-health')
    const probe = await probeUnverifiedCreds({
      url: normalizeUrl(input.url),
      username: input.username.trim(),
      appPassword: input.appPassword,
    })
    if (probe.state !== 'verified') {
      // Map to a friendly per-state message so the UI can show the user
      // exactly what to fix without dumping raw DB errors.
      const msg = probe.state === 'auth_failed'
        ? `${probe.message} (HTTP ${probe.details?.httpStatus || '?'}).`
        : probe.state === 'plugin_missing'
          ? probe.message + ' Install the MVP Affiliate plugin via the Blog Setup wizard, then try adding the site again.'
          : probe.message
      return { ok: false, error: msg, code: probe.state }
    }
  }

  const isFirst = cap.current === 0
  const { data, error } = await supabase
    .from('wordpress_sites')
    .insert({
      user_id: userId,
      label: input.label.trim() || (isFirst ? 'Main' : `Site ${cap.current + 1}`),
      url: normalizeUrl(input.url),
      username: input.username.trim(),
      // Encrypted at rest like every other site password (it was stored as
      // typed, readable by anyone who could read the row).
      app_password: maybeEncrypt(input.appPassword),
      api_token: maybeEncrypt(input.apiToken ?? null) ?? null,
      is_default: isFirst,
      display_order: cap.current,
      content_only: input.contentOnly ?? false,
      cta_style: input.ctaStyle === 'link' ? 'link' : 'button',
    } as never)
    .select('id, label, url, username, app_password, api_token, is_default, display_order, content_only, cta_style, geniuslink_group_name')
    .single()
  if (error || !data) return { ok: false, error: error?.message || 'Insert failed', code: 'db_error' }
  return { ok: true, site: rowToSite(data as unknown as WordPressSiteRow) }
}

/** Remove a site. Refuses to delete the last site (forces the user to
 *  add a replacement first, or use Settings → Disconnect WordPress entirely
 *  if they really want zero sites). If the deleted site was the default,
 *  the next site (by display_order) becomes the new default. */
export async function removeSite(
  supabase: Client,
  userId: string,
  siteId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const sites = await listSites(supabase, userId)
  if (sites.length <= 1) {
    return {
      ok: false,
      error: 'Can\'t remove your only site. Use Settings → Disconnect WordPress to fully disconnect, or add another site first.',
    }
  }
  const target = sites.find(s => s.id === siteId)
  if (!target) return { ok: false, error: 'Site not found' }

  const { error } = await supabase
    .from('wordpress_sites')
    .delete()
    .eq('user_id', userId)
    .eq('id', siteId)
  if (error) return { ok: false, error: error.message }

  // If we just deleted the default, promote the next remaining site.
  if (target.isDefault) {
    const remaining = sites.filter(s => s.id !== siteId)
    if (remaining[0]) {
      await setDefaultSite(supabase, userId, remaining[0].id)
    }
  }
  return { ok: true }
}

/**
 * Make sure the user's ACTIVE blog (the one in the legacy integrations.wordpress_*
 * columns) is represented in the wordpress_sites table, and that the table's
 * `is_default` flag points at it.
 *
 * WHY: most users connected their FIRST blog through the legacy path
 * (connect-token / app-password writes integrations.wordpress_*, NOT
 * wordpress_sites — see migration 144). When they later add a SECOND blog via
 * the manager, only that second blog lands in wordpress_sites. The result: the
 * site list (and the topbar switcher) shows just the second blog, and its
 * `is_default` is stale relative to the truly-active site. This backfills the
 * missing primary and aligns the default so the switcher lists EVERY blog and
 * marks the right one active.
 *
 * Idempotent + self-correcting: safe to call on every list read. Credentials
 * are raw-copied (readers run maybeDecrypt), so encryption format is preserved.
 * Best-effort: never throws — a failure just leaves the list as-is.
 */
export async function ensureLegacySiteInTable(
  supabase: Client,
  userId: string,
): Promise<void> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: legacy } = await (supabase as any)
      .from('integrations')
      .select('wordpress_url, wordpress_username, wordpress_app_password, wordpress_api_token, content_only, cta_style')
      .eq('user_id', userId)
      .maybeSingle()
    const url = (legacy?.wordpress_url as string | null)?.trim()
    if (!url || !legacy?.wordpress_username || !legacy?.wordpress_app_password) return
    const target = normalizeUrl(url)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: rows } = await (supabase as any)
      .from('wordpress_sites').select('id, url, is_default').eq('user_id', userId)
    const list = (rows ?? []) as { id: string; url: string; is_default: boolean }[]
    const match = list.find(r => normalizeUrl(r.url) === target)

    if (match) {
      // Present already — just make sure the active site is the default.
      if (!match.is_default) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (supabase as any).from('wordpress_sites').update({ is_default: false }).eq('user_id', userId).eq('is_default', true)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (supabase as any).from('wordpress_sites').update({ is_default: true }).eq('user_id', userId).eq('id', match.id)
      }
      return
    }

    // Missing → insert the active blog and make it the default (clearing any
    // existing default first, so the partial unique index is never violated).
    if (list.some(r => r.is_default)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as any).from('wordpress_sites').update({ is_default: false }).eq('user_id', userId).eq('is_default', true)
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabase as any).from('wordpress_sites').insert({
      user_id: userId,
      label: target.replace(/^https?:\/\//, '') || 'Main',
      url: target,
      username: legacy.wordpress_username,
      app_password: legacy.wordpress_app_password, // raw copy; readers maybeDecrypt
      api_token: legacy.wordpress_api_token ?? null,
      is_default: true,
      display_order: list.length,
      content_only: legacy.content_only ?? false,
      cta_style: legacy.cta_style === 'link' ? 'link' : 'button',
    })
  } catch {
    // Best-effort backfill — never block the list read.
  }
}

// ─── internals ─────────────────────────────────────────────────────────────

/** Trim trailing slash + lowercase host so two writes of the same site
 *  don't end up as two rows that "look different to Postgres." */
function normalizeUrl(raw: string): string {
  let s = (raw || '').trim()
  s = s.replace(/\/$/, '')
  try {
    const u = new URL(s)
    u.host = u.host.toLowerCase()
    return u.toString().replace(/\/$/, '')
  } catch {
    // Caller already validated; return what they gave us.
    return s
  }
}

interface WordPressSiteRow {
  id: string
  label: string | null
  url: string
  username: string
  app_password: string
  api_token: string | null
  is_default: boolean
  display_order: number
  content_only?: boolean | null
  cta_style?: string | null
  geniuslink_group_name?: string | null
}

function rowToSite(r: WordPressSiteRow): WordPressSite {
  // Transparent decryption (2026-06-02 secrets-encryption rollout):
  // app_password and api_token may be plaintext (legacy rows) or
  // encrypted with enc:v1: prefix. maybeDecrypt detects the format and
  // returns plaintext either way. Throws on tampered ciphertext —
  // surfaces as a "WordPress not connected" rather than silent garbage.
  return {
    id: r.id,
    label: r.label || 'Main',
    url: r.url,
    username: r.username,
    appPassword: maybeDecrypt(r.app_password) ?? '',
    apiToken: maybeDecrypt(r.api_token) ?? null,
    isDefault: r.is_default,
    contentOnly: r.content_only ?? false,
    ctaStyle: r.cta_style === 'link' ? 'link' : 'button',
    geniuslinkGroupName: r.geniuslink_group_name ?? null,
  }
}
