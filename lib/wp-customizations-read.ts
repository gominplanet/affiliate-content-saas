// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// READ THE BLOG'S SETTINGS BEFORE REPLACING THEM, OR DO NOT REPLACE THEM.
//
// The plugin's POST /affiliateos/v1/customizations REPLACES the whole
// affiliateos_customizations option (update_option with the posted object).
// Every MVP writer therefore reads the current option, merges its own slice in
// and posts the result back. Those writers used to treat a failed read as "the
// blog has nothing" and post anyway, which erased whatever the read would have
// returned:
//
//   Customize Save and Themes  dropped `profile` (brand colors, fonts, brand
//                              name, author byline, socials) from the blog
//   Brand sync                 dropped ads, Pick of the Day, the theme, the
//                              site verification tags and the AdSense ID
//
// and the screen said "pushed". The usual trigger: an Application Password that
// was revoked or changed. WordPress answers 401 to ANY REST request carrying bad
// Basic credentials, even a public route, while the write went through the
// body-auth proxy, which does not use that password, and succeeded.
//
// So the read tries the same proxy first (it authenticates with the posting key
// and runs as the site admin), then a direct GET with a browser User-Agent (the
// route is public; a stale password is retried without it). When none of them
// answers, the caller is told, and must not post.

import { tryWpProxy } from '@/lib/wp-proxy'
import { fetchWithTimeout } from '@/lib/fetch-timeout'
import { WP_USER_AGENT } from '@/lib/wp-user-agent'

export type WpCustomizationsRead =
  | { ok: true; data: Record<string, unknown>; via: 'proxy' | 'direct' | 'anonymous' }
  | { ok: false; reason: string }

/** The option as the plugin returns it: an object, or `[]` when the blog has
 *  never saved one (PHP's empty array). Anything else is not a read. */
export function asCustomizations(data: unknown): Record<string, unknown> | null {
  if (Array.isArray(data)) return data.length === 0 ? {} : null
  if (data && typeof data === 'object') return data as Record<string, unknown>
  return null
}

/** Read the blog's current affiliateos_customizations option. Never throws. */
export async function readWpCustomizations(args: {
  /** Site root, no trailing slash. */
  siteUrl: string
  /** The body-auth proxy secret (wordpress_api_token), when the site has one. */
  proxySecret?: string | null
  /** `Basic …` header for the direct read, when the caller has credentials. */
  authHeader?: string | null
  timeoutMs?: number
}): Promise<WpCustomizationsRead> {
  const base = args.siteUrl.replace(/\/$/, '')
  const timeoutMs = args.timeoutMs ?? 15_000
  const reasons: string[] = []

  // 1. The proxy: independent of the Application Password and of hosts that
  //    strip Authorization.
  if (args.proxySecret) {
    const proxied = await tryWpProxy({
      siteUrl: base, proxySecret: args.proxySecret,
      innerPath: '/affiliateos/v1/customizations', method: 'GET', timeoutMs,
    })
    if (proxied) {
      const data = proxied.ok ? asCustomizations(proxied.data) : null
      if (data) return { ok: true, data, via: 'proxy' }
      reasons.push(proxied.ok ? 'the proxy answered with something that is not the settings' : `the proxy answered ${proxied.status}`)
    }
  }

  // 2. Direct, with credentials when given, then without them when WordPress
  //    refused the credentials (the route itself needs none).
  const attempts: Array<{ auth: string | null; via: 'direct' | 'anonymous' }> = args.authHeader
    ? [{ auth: args.authHeader, via: 'direct' }, { auth: null, via: 'anonymous' }]
    : [{ auth: null, via: 'anonymous' }]
  for (const a of attempts) {
    try {
      const res = await fetchWithTimeout(`${base}/wp-json/affiliateos/v1/customizations`, {
        headers: { Accept: 'application/json', 'User-Agent': WP_USER_AGENT, ...(a.auth ? { Authorization: a.auth } : {}) },
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!res.ok) {
        reasons.push(`WordPress answered ${res.status}`)
        // Only a refusal of the credentials is worth asking again without them.
        if (a.auth && (res.status === 401 || res.status === 403)) continue
        break
      }
      const data = asCustomizations(await res.json().catch(() => undefined))
      if (data) return { ok: true, data, via: a.via }
      reasons.push('WordPress answered with something that is not the settings')
      break
    } catch (e) {
      reasons.push(e instanceof Error ? e.message : String(e))
      break
    }
  }
  return { ok: false, reason: reasons.join('; ').slice(0, 200) || 'no answer' }
}

/** What a writer says when it did not post because the read failed. */
export function customizationsNotReadWords(reason: string): string {
  return `MVP could not read your blog's current settings (${reason}), so nothing was sent to the blog: sending would have replaced the settings it could not read. Your change is saved in MVP. Try again in a minute; if it keeps happening, run the connection check under Blog Set Up.`
}
