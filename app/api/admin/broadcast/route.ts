// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// POST /api/admin/broadcast — admin-only. Email your MVP users at once.
//
//   { action: 'count',  audience }                → { count, total }
//   { action: 'test',   audience, subject, body, testTo? } → sends ONE test
//   { action: 'send',   audience, subject, body }  → sends to the whole segment
//   { action: 'people' }                           → every account, for the picker
//
// PICK PEOPLE (Seb, 2026-12-20): audience 'picked' with `userIds` mails the
// accounts ticked on the page. The page sends ids, never addresses; each id is
// looked up again here at send time, and one that unsubscribed, is staff or
// has no address is skipped and counted as skipped (lib/broadcast-picks).
//
// `fromName` picks the name in the inbox (MVP Affiliate or TRYBE MVP) on MVP's
// own address, and {first_name} in the subject or body becomes each person's
// first name, or "there".
//
// Recipients come from auth.users (paginated) joined to integrations.tier.
// Audience segments:
//   all     → every non-admin user
//   trial   → tier 'trial' (or no integrations row)
//   paid    → every tier with a price, derived from lib/tier
//   <tier>  → that exact tier
// The segments live in lib/admin-segments so the admin user list and this
// route cannot disagree about who is in one.
// Anyone with integrations.marketing_opt_out = true is always excluded, and
// every email carries a one-click List-Unsubscribe that sets that flag.
//
// Sends go out in paced chunks (proven newsletter pattern) so we stay under
// Vercel's maxDuration and don't trip Resend's rate limit. The operator
// clicks send in the /admin/broadcast UI — nothing sends automatically.

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendEmail, sendEmailBatch, EmailQuotaError, isEmailConfigured } from '@/services/email'
import { signUnsub } from '@/lib/broadcast-token'
import { renderBroadcastHtml, renderBroadcastText } from '@/lib/broadcast-email'
import { inSegment, type Segment } from '@/lib/admin-segments'
import {
  pickPlanOf, leftPaidPlan, fromNameOf, fromHeader, firstNameOf, personalize, MAX_PICKED, FROM_NAMES,
  type Person,
} from '@/lib/broadcast-picks'
import { mailingAddressSet } from '@/lib/broadcast-email'

export const maxDuration = 300

const APP_BASE = process.env.NEXT_PUBLIC_APP_URL || 'https://www.mvpaffiliate.io'
// AUDIENCES COME FROM lib/admin-segments NOW. The set here was
// `['creator','studio','pro']`, written before the Amazon plan and never
// grown, so every Amazon subscriber was in no segment at all: not 'trial',
// not 'paid', and 'amazon' was not offered either. "All paid" skipped the
// people paying for the plan the ads sell, the send succeeded, the screen
// reported a count, and nothing said who was left out.
type Audience = Segment

// One Resend batch request per hundred people, with a breather between
// requests: Resend allows a couple of requests a second by default, and the
// old 40 single sends at once had most of each burst refused as rate limited
// and counted as bad addresses (services/email sendEmailBatch).
const BATCH = 100
const PAUSE_MS = 700

type Recipient = { id: string; email: string; name: string }

type Admin = ReturnType<typeof createAdminClient>
type IntegrationRow = {
  user_id: string; tier: string | null; marketing_opt_out: boolean | null
  subscription_status?: string | null; trybe_plan?: string | null; trybe_plan_status?: string | null
}

/** Every row of a table, a thousand at a time. A plain select stops at the
 *  database's row cap (1,000) without saying so, which would leave everyone
 *  past it with no tier and no opt-out flag. */
async function readAll<T>(admin: Admin, table: string, cols: string): Promise<T[]> {
  const out: T[] = []
  const PAGE = 1000
  for (let from = 0; from < 100_000; from += PAGE) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (admin as any).from(table).select(cols).order('user_id').range(from, from + PAGE - 1)
    if (error) throw new Error(`${table}: ${error.message}`)
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < PAGE) break
  }
  return out
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AuthUser = any

/** Every auth account, a thousand at a time. */
async function listAllUsers(admin: Admin): Promise<AuthUser[]> {
  const out: AuthUser[] = []
  const PAGE_SIZE = 1000
  const MAX_PAGES = 50 // 50k users — well past current scale
  for (let page = 1; page <= MAX_PAGES; page++) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: list, error } = await (admin.auth.admin as any).listUsers({ page, perPage: PAGE_SIZE })
    if (error) throw new Error(error.message)
    const users = list?.users ?? []
    out.push(...users)
    if (users.length < PAGE_SIZE) break
  }
  return out
}

const nameOf = (u: AuthUser): string => String(u?.user_metadata?.full_name ?? u?.user_metadata?.name ?? '').trim()
const bannedNow = (u: AuthUser): boolean => !!u?.banned_until && Date.parse(u.banned_until) > Date.now()

/** Walk auth.users + integrations, return de-duped recipients for a segment. */
async function resolveRecipients(
  admin: Admin,
  audience: Audience,
): Promise<Recipient[]> {
  // Tier + opt-out per user id.
  const rows = await readAll<IntegrationRow>(admin, 'integrations', 'user_id,tier,marketing_opt_out')
  const meta = new Map<string, { tier: string; optOut: boolean }>()
  for (const r of rows) {
    if (r.user_id) meta.set(r.user_id, { tier: (r.tier || 'trial'), optOut: !!r.marketing_opt_out })
  }

  const wants = (tier: string): boolean => inSegment(tier, audience)

  const out: Recipient[] = []
  const seen = new Set<string>()
  for (const u of await listAllUsers(admin)) {
    const email = (u.email ?? '').trim().toLowerCase()
    if (!email || seen.has(email)) continue
    const m = meta.get(u.id)
    if (m?.optOut) continue
    const tier = m?.tier ?? 'trial' // no integrations row → treat as trial
    if (!wants(tier)) continue
    seen.add(email)
    out.push({ id: u.id, email: u.email as string, name: nameOf(u) })
  }
  return out
}

/** The ticked accounts, looked up again now. The page's list may be minutes
 *  old: someone who unsubscribed since, or whose account became staff or lost
 *  its address, is left out here and counted in `skipped`. */
async function resolvePicked(admin: Admin, userIds: string[]): Promise<{ recipients: Recipient[]; skipped: number }> {
  const want = new Set(userIds)
  const rows = await readAll<IntegrationRow>(admin, 'integrations', 'user_id,tier,marketing_opt_out')
  const meta = new Map(rows.map((r) => [r.user_id, r]))
  const recipients: Recipient[] = []
  const seen = new Set<string>()
  for (const u of await listAllUsers(admin)) {
    if (!want.has(u.id)) continue
    const email = (u.email ?? '').trim().toLowerCase()
    const m = meta.get(u.id)
    const tier = m?.tier || 'trial'
    if (!email || seen.has(email) || m?.marketing_opt_out || !inSegment(tier, 'all') || bannedNow(u)) continue
    seen.add(email)
    recipients.push({ id: u.id, email: u.email as string, name: nameOf(u) })
  }
  return { recipients, skipped: want.size - recipients.length }
}

/** The list the picker shows: every account but staff and banned ones. */
async function listPeople(admin: Admin): Promise<{ people: Person[]; usedTrybeRead: boolean }> {
  const rows = await readAll<IntegrationRow>(admin, 'integrations',
    'user_id,tier,marketing_opt_out,subscription_status,trybe_plan,trybe_plan_status')
  const meta = new Map(rows.map((r) => [r.user_id, r]))
  // "Used TRYBE MVP": a TRYBE settings row exists, which MVP writes once the
  // member saves a message or SCOUT reports their inbox. If it cannot be read,
  // every row says unknown rather than "never".
  let trybeIds: Set<string> | null = null
  try {
    const t = await readAll<{ user_id: string }>(admin, 'trybe_outreach_settings', 'user_id')
    trybeIds = new Set(t.map((r) => r.user_id))
  } catch { trybeIds = null }

  const people: Person[] = []
  for (const u of await listAllUsers(admin)) {
    const m = meta.get(u.id)
    const tier = m?.tier || 'trial'
    if (!inSegment(tier, 'all') || bannedNow(u)) continue
    const row = { tier, subscription_status: m?.subscription_status, trybe_plan: m?.trybe_plan, trybe_plan_status: m?.trybe_plan_status }
    people.push({
      id: u.id,
      email: String(u.email ?? ''),
      name: nameOf(u) || null,
      plan: pickPlanOf(row),
      leftPaid: leftPaidPlan(row),
      optOut: !!m?.marketing_opt_out,
      confirmed: !!(u.email_confirmed_at || u.confirmed_at),
      joined: u.created_at ?? null,
      lastSignIn: u.last_sign_in_at ?? null,
      usedTrybe: trybeIds ? trybeIds.has(u.id) : null,
    })
  }
  people.sort((a, b) => String(b.joined ?? '').localeCompare(String(a.joined ?? '')))
  return { people, usedTrybeRead: !!trybeIds }
}

function buildEmail(subjectIn: string, bodyIn: string, userId: string, broadcastId?: string, opts?: { fullName?: string; brand?: string }) {
  const unsubscribeUrl = `${APP_BASE}/api/email/unsubscribe?token=${encodeURIComponent(signUnsub(userId))}`
  const first = firstNameOf(opts?.fullName)
  const subject = personalize(subjectIn, first)
  const body = personalize(bodyIn, first)
  return {
    subject,
    html: renderBroadcastHtml({ subject, bodyText: body, unsubscribeUrl, brand: opts?.brand }),
    text: renderBroadcastText(body, unsubscribeUrl),
    headers: {
      'List-Unsubscribe': `<${unsubscribeUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
    // Tags come back on Resend's webhook events so we can attribute each
    // open/click/bounce to this blast + recipient (send-history log).
    tags: [
      { name: 'kind', value: 'broadcast' },
      { name: 'user_id', value: userId },
      ...(broadcastId ? [{ name: 'broadcast_id', value: broadcastId }] : []),
    ],
  }
}

const sleep = (ms: number) => new Promise<void>(res => { setTimeout(res, ms) })

export async function POST(request: Request) {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: caller } = await supabase
      .from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
    if (caller?.tier !== 'admin') {
      return NextResponse.json({ error: 'Admin only' }, { status: 403 })
    }

    const body = await request.json().catch(() => ({})) as {
      action?: 'count' | 'test' | 'send' | 'log' | 'people'
      audience?: string
      subject?: string
      body?: string
      testTo?: string
      userIds?: unknown
      fromName?: string
    }
    const action = body.action ?? 'count'
    const picked = body.audience === 'picked'
    const audience = (['all', 'trial', 'paid', 'creator', 'studio', 'pro'].includes(body.audience || '')
      ? body.audience : 'all') as Audience
    const userIds = Array.isArray(body.userIds)
      ? [...new Set(body.userIds.filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)))]
      : []
    const fromName = fromNameOf(body.fromName)
    const from = fromHeader(fromName, process.env.EMAIL_FROM)
    const admin = createAdminClient()

    if (action === 'people') {
      const { people, usedTrybeRead } = await listPeople(admin)
      return NextResponse.json({ ok: true, people, usedTrybeRead, mailingAddressSet: mailingAddressSet() })
    }

    if (action === 'count' && picked) {
      const { recipients, skipped } = await resolvePicked(admin, userIds.slice(0, MAX_PICKED))
      return NextResponse.json({ ok: true, count: recipients.length, skipped })
    }

    if (action === 'count') {
      const recipients = await resolveRecipients(admin, audience)
      return NextResponse.json({ ok: true, count: recipients.length })
    }

    // Send-history log — recent blasts + unique engagement from webhook events.
    if (action === 'log') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: rows } = await (admin as any)
        .from('admin_broadcasts')
        .select('id,created_at,subject,audience,total,sent,failed')
        .order('created_at', { ascending: false }).limit(25)
      const list = (rows ?? []) as Array<{
        id: string; created_at: string; subject: string; audience: string
        total: number; sent: number; failed: number
      }>
      const ids = list.map(r => r.id)
      const tally: Record<string, Record<string, number>> = {}
      if (ids.length) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: evts } = await (admin as any)
          .from('admin_broadcast_events').select('broadcast_id,event_type').in('broadcast_id', ids)
        for (const e of (evts ?? []) as { broadcast_id: string; event_type: string }[]) {
          (tally[e.broadcast_id] ??= {})[e.event_type] = (tally[e.broadcast_id]?.[e.event_type] || 0) + 1
        }
      }
      const broadcasts = list.map(r => ({
        id: r.id, createdAt: r.created_at, subject: r.subject, audience: r.audience,
        total: r.total, sent: r.sent, failed: r.failed,
        delivered: tally[r.id]?.delivered || 0,
        opened: tally[r.id]?.opened || 0,
        clicked: tally[r.id]?.clicked || 0,
        bounced: (tally[r.id]?.bounced || 0) + (tally[r.id]?.complained || 0),
      }))
      // The exact From line each sender name sends with, so the page shows
      // what goes out rather than a typed guess at the address.
      const senders = Object.fromEntries(FROM_NAMES.map((n) => [n, fromHeader(n, process.env.EMAIL_FROM)]))
      return NextResponse.json({ ok: true, broadcasts, senders, mailingAddressSet: mailingAddressSet() })
    }

    if (!isEmailConfigured()) {
      return NextResponse.json({ error: 'Email is not configured (RESEND_API_KEY missing).' }, { status: 503 })
    }
    const subject = (body.subject || '').trim()
    const text = (body.body || '').trim()
    if (!subject || !text) {
      return NextResponse.json({ error: 'Subject and body are both required.' }, { status: 400 })
    }
    // Replies should reach the operator, not the noreply mailbox.
    const replyTo = user.email || undefined

    // TEST — one email to the given address (defaults to the admin's own).
    if (action === 'test') {
      const to = (body.testTo || user.email || '').trim()
      if (!to) return NextResponse.json({ error: 'No test address.' }, { status: 400 })
      // Sign with admin id → real, working unsub. {first_name} is the admin's own.
      const email = buildEmail(subject, text, user.id, undefined, { fullName: nameOf(user), brand: fromName })
      await sendEmail({ to, from, replyTo, ...email })
      return NextResponse.json({ ok: true, test: true, to, from })
    }

    // SEND — the whole segment, or the people picked, chunked + paced.
    if (picked && userIds.length > MAX_PICKED) {
      return NextResponse.json({ error: `Pick at most ${MAX_PICKED.toLocaleString()} people per send.` }, { status: 400 })
    }
    let skipped = 0
    let recipients: Recipient[]
    if (picked) {
      if (!userIds.length) return NextResponse.json({ error: 'Nobody is picked.' }, { status: 400 })
      const r = await resolvePicked(admin, userIds)
      recipients = r.recipients
      skipped = r.skipped
    } else {
      recipients = await resolveRecipients(admin, audience)
    }
    if (!recipients.length) {
      return NextResponse.json({
        error: picked
          ? 'None of the people picked can be mailed now (unsubscribed, staff, or no address).'
          : 'That segment has no reachable recipients.',
      }, { status: 400 })
    }
    const logAudience = picked ? 'picked' : audience

    // Log the blast first so webhook events arriving mid-send can attribute.
    // Best-effort: if the log table isn't migrated yet, still send the emails.
    let broadcastId: string | undefined
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: row } = await (admin as any)
        .from('admin_broadcasts')
        .insert({ created_by: user.id, subject, audience: logAudience, total: recipients.length })
        .select('id').single()
      broadcastId = row?.id
    } catch { /* logging is optional — never block the send */ }

    let sent = 0
    let failed = 0
    let notSent = 0
    let stoppedBy: string | null = null
    const failReasons = new Map<string, number>()
    for (let i = 0; i < recipients.length; i += BATCH) {
      const chunk = recipients.slice(i, i + BATCH)
      try {
        const r = await sendEmailBatch(
          chunk.map(r => ({ to: r.email, from, replyTo, ...buildEmail(subject, text, r.id, broadcastId, { fullName: r.name, brand: fromName }) })),
        )
        failed += r.errors.length
        sent += chunk.length - r.errors.length
        for (const e of r.errors) failReasons.set(e.message, (failReasons.get(e.message) || 0) + 1)
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        if (e instanceof EmailQuotaError) {
          // Nothing more can go out today: the rest were never tried.
          stoppedBy = msg
          notSent = recipients.length - i
          break
        }
        failed += chunk.length
        failReasons.set(msg, (failReasons.get(msg) || 0) + chunk.length)
      }
      if (i + BATCH < recipients.length) await sleep(PAUSE_MS)
    }

    if (broadcastId) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      try { await (admin as any).from('admin_broadcasts').update({ sent, failed: failed + notSent }).eq('id', broadcastId) }
      catch { /* count update optional */ }
    }

    return NextResponse.json({
      ok: true, total: recipients.length, sent, failed, skipped, notSent, stoppedBy,
      failReasons: [...failReasons].slice(0, 5).map(([message, count]) => ({ message, count })),
      audience: logAudience, from,
    })
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
