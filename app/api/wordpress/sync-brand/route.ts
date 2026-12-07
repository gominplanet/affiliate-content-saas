/**
 * Push Brand Profile changes (author name, brand name, tagline, bio) to the
 * connected WordPress site.
 *
 * Reads stored Application Password from `integrations`, sends Basic Auth,
 * merges into the existing affiliateos/v1/customizations payload.
 */

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { getWordPressCredentials } from '@/lib/wordpress-sites'
import { tryWpProxy } from '@/lib/wp-proxy'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { snapshotActiveBlogIdentity } from '@/lib/site-identity'
import { fetchWithTimeout } from '@/lib/fetch-timeout'
import { readWpCustomizations, customizationsNotReadWords } from '@/lib/wp-customizations-read'

export async function POST(request: Request) {
  const supabase = await createServerClient()
  // 2026-06-09 Phase 2 (VA): brand sync pushes the owner's brand_profiles
  // values to the owner's WP site. /brand UI is route-blocked for VAs but
  // the auto-sync triggered by other surfaces still routes through here.
  const auth = await getAuthAndOwner(supabase)
  if (auth.error) return auth.error
  const { ownerId } = auth

  // The Brand Profile page has already written brand_profiles before calling us.
  // Snapshot the active blog's identity onto its own wordpress_sites row so this
  // blog keeps its own brand (logo, title, colors, socials…) across a blog
  // switch. Per-blog independence. Best-effort — never blocks the WP push.
  await snapshotActiveBlogIdentity(supabase, ownerId)

  const body = await request.json() as {
    authorName?: string
    brandName?: string
    tagline?: string
    authorBio?: string
    primaryColor?: string
    secondaryColor?: string
    headerBg?: string
    footerBg?: string
    fontTheme?: string
    logoUrl?: string
    headerBannerUrl?: string
    headshotUrl?: string
    youtubeUrl?: string
    instagramUrl?: string
    tiktokUrl?: string
    twitterUrl?: string
    pinterestUrl?: string
    facebookUrl?: string
    threadsUrl?: string
    contactEmail?: string
    niches?: string[]
    /** Multi-site (Pro): which site to sync the brand to. Omit → default
     *  site. Brand profile is per-user; multi-site users sync the same
     *  brand to each site individually. */
    siteId?: string | null
  }
  const {
    authorName, brandName, tagline, authorBio,
    primaryColor, secondaryColor, headerBg, footerBg, fontTheme, logoUrl,
    headerBannerUrl, headshotUrl,
    youtubeUrl, instagramUrl, tiktokUrl, twitterUrl,
    pinterestUrl, facebookUrl, threadsUrl, contactEmail,
    niches,
  } = body

  // Multi-site: target the specific site if siteId provided; default site otherwise.
  const site = await getWordPressCredentials(supabase, ownerId, body.siteId)
  if (!site) {
    return NextResponse.json({ ok: true, wordpress: 'not_connected' })
  }

  // Stored banner + logo from OUR source of truth (brand_profiles). We
  // always seed the `about` merge with these so a partial sync (e.g. a
  // logo-only upload) or a failed customizations-GET can never drop the
  // header banner the user already saved.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: brandRow } = await supabase
    .from('brand_profiles')
    .select('header_banner_url, logo_url')
    .eq('user_id', ownerId)
    .single()
  const storedBannerUrl = (brandRow?.header_banner_url as string | null)?.trim() || null
  const storedLogoUrl = (brandRow?.logo_url as string | null)?.trim() || null
  // Effective logo/banner to push: a fresh value in THIS request wins (even ''),
  // else our stored source of truth. Used to send an EXPLICIT value (empty string
  // when cleared) so a removed logo/banner actually clears on the live site.
  const effLogoUrl = logoUrl !== undefined ? logoUrl : storedLogoUrl
  const effBannerUrl = headerBannerUrl !== undefined ? headerBannerUrl : storedBannerUrl

  const wpBase = site.wordpress_url.replace(/\/$/, '')
  const cleanPw = site.wordpress_app_password.replace(/\s+/g, '')
  const authHeader = `Basic ${Buffer.from(`${site.wordpress_username}:${cleanPw}`).toString('base64')}`

  const debug: Record<string, unknown> = {}

  try {
    // Update WP user display name
    if (authorName) {
      const userRes = await fetchWithTimeout(`${wpBase}/wp-json/wp/v2/users/me`, {
        method: 'POST',
        headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: authorName, nickname: authorName }),
      }).catch((e) => ({ ok: false, status: 0, text: () => Promise.resolve(String(e)) } as Response))
      debug.userUpdate = { ok: userRes.ok, status: userRes.status }
      if (!userRes.ok) {
        debug.userUpdateBody = (await userRes.text()).slice(0, 200)
      }
    }

    // Update site title + tagline via WP Settings API so they flow through
    // the theme natively (header, footer, browser tab, RSS, etc.)
    let frontPageId: number | undefined
    if (brandName || tagline) {
      const settingsBody: Record<string, string> = {}
      if (brandName) settingsBody.title       = brandName
      if (tagline)   settingsBody.description = tagline
      const settingsRes = await fetchWithTimeout(`${wpBase}/wp-json/wp/v2/settings`, {
        method: 'POST',
        headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify(settingsBody),
      }).catch((e) => ({ ok: false, status: 0, text: () => Promise.resolve(String(e)) } as Response))
      debug.settingsUpdate = { ok: settingsRes.ok, status: settingsRes.status }
      if (settingsRes.ok) {
        try {
          const settingsJson = await settingsRes.json() as { page_on_front?: number }
          frontPageId = settingsJson.page_on_front
        } catch { /* ignore */ }
      }
      if (!settingsRes.ok) {
        const body = await settingsRes.text()
        debug.settingsUpdateBody = body.slice(0, 300)
        return NextResponse.json({
          ok: true, wordpress: 'failed',
          wordpressError: `WordPress rejected the site title/tagline update (${settingsRes.status}). Make sure your user has admin rights. ${body.slice(0, 150)}`,
          debug,
        })
      }
    }

    // Merge into existing customizations. The plugin's save REPLACES the
    // option, so a merge built on a failed read erased the blog's ads, Pick of
    // the Day, theme and verification tags. No read, no write
    // (lib/wp-customizations-read).
    const read = await readWpCustomizations({ siteUrl: wpBase, proxySecret: site.wordpress_api_token, authHeader, timeoutMs: 15_000 })
    if (!read.ok) {
      return NextResponse.json({ ok: true, wordpress: 'failed', wordpressError: customizationsNotReadWords(read.reason), debug })
    }
    const existing: Record<string, unknown> = read.data

    const existingProfile = (existing.profile as Record<string, unknown>) ?? {}
    const existingAbout   = (existing.about   as Record<string, unknown>) ?? {}
    const merged = {
      ...existing,
      profile: {
        ...existingProfile,
        ...(brandName      ? { brandName }                : {}),
        ...(tagline        ? { tagline }                  : {}),
        ...(authorName     ? { authorName }               : {}),
        ...(authorBio      ? { authorBio }                : {}),
        ...(primaryColor   ? { accentColor:    primaryColor   } : {}),
        ...(primaryColor   ? { primaryColor:   primaryColor   } : {}),
        ...(secondaryColor ? { secondaryColor: secondaryColor } : {}),
        // header/footer bg: write even when '' so a "reset to default" clears
        // the stored value; skip only when the field wasn't sent at all
        // (e.g. an image-only sync) so it isn't wiped by accident.
        ...(headerBg !== undefined ? { headerBg } : {}),
        ...(footerBg !== undefined ? { footerBg } : {}),
        ...(fontTheme      ? { fontTheme:      fontTheme      } : {}),
        // Social URLs + contact email — moved from blog_customizations.footer.socials
        // to brand profile. Sent whenever the field is PRESENT (even empty ''), so
        // CLEARING one in Brand Profile pushes '' and the theme drops that icon.
        // (`? {} : {}` omitted empties, which made a cleared social/email impossible
        // to remove from the live site — it stayed stuck forever.) `undefined` = a
        // partial caller that didn't send the field, so we leave WP's value alone.
        ...(youtubeUrl     !== undefined ? { youtubeUrl }   : {}),
        ...(instagramUrl   !== undefined ? { instagramUrl } : {}),
        ...(tiktokUrl      !== undefined ? { tiktokUrl }    : {}),
        ...(twitterUrl     !== undefined ? { twitterUrl }   : {}),
        ...(pinterestUrl   !== undefined ? { pinterestUrl } : {}),
        ...(facebookUrl    !== undefined ? { facebookUrl }  : {}),
        ...(threadsUrl     !== undefined ? { threadsUrl }   : {}),
        ...(contactEmail   !== undefined ? { contactEmail } : {}),
        // Round About-Us photo (theme reads profile.headshotUrl).
        ...(headshotUrl    ? { headshotUrl } : {}),
      },
      about: {
        ...existingAbout,
        // ALWAYS write an explicit value — sending '' when cleared — so removing a
        // logo/banner in Brand Profile actually clears it on the live site. The
        // old `? {k} : {}` idiom OMITTED empties, so `...existingAbout` restored
        // WordPress's previous logo/banner and a deleted one stayed stuck forever.
        // effLogoUrl/effBannerUrl prefer a fresh value in this request, else the
        // stored source of truth; null (cleared) → ''.
        logoUrl: effLogoUrl || '',
        // Wide top banner — theme renders this in place of the small centered
        // logo when present (falls back to logoUrl otherwise).
        headerBannerUrl: effBannerUrl || '',
      },
    }

    // Prefer the body-auth proxy (plugin v1.0.25+) so Hostinger LiteSpeed
    // and similar hosts that strip Authorization on POST still get the
    // brand sync. Falls back to Basic Auth on plugin-too-old / no-secret.
    const proxied = await tryWpProxy({
      siteUrl: wpBase,
      proxySecret: site.wordpress_api_token,
      innerPath: '/affiliateos/v1/customizations',
      method: 'POST',
      body: merged,
    })

    let postOk = false
    let postStatus = 0
    let postText = ''
    if (proxied) {
      postOk = proxied.ok
      postStatus = proxied.status
      if (!postOk) postText = typeof proxied.data === 'string' ? proxied.data : JSON.stringify(proxied.data)
    } else {
      const postRes = await fetchWithTimeout(`${wpBase}/wp-json/affiliateos/v1/customizations`, {
        method: 'POST',
        headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify(merged),
      })
      postOk = postRes.ok
      postStatus = postRes.status
      if (!postOk) postText = await postRes.text()
    }

    if (!postOk) {
      let msg: string
      if (postStatus === 401 || postStatus === 403) {
        msg = 'WordPress rejected the Application Password. Reconnect WordPress in Site & Integrations.'
      } else if (postStatus === 404) {
        msg = 'MVP Affiliate plugin not responding. Make sure it\'s activated in wp-admin → Plugins.'
      } else {
        msg = `WordPress returned ${postStatus}: ${postText.slice(0, 200)}`
      }
      return NextResponse.json({ ok: true, wordpress: 'failed', wordpressError: msg })
    }

    // Update the home page (page_on_front) so the hero title/content reflects
    // the new brand name. Users never touch wp-admin to edit the home page.
    if (brandName && frontPageId) {
      try {
        // Fetch the current page content
        const pageRes = await fetchWithTimeout(`${wpBase}/wp-json/wp/v2/pages/${frontPageId}?context=edit`, {
          headers: { Authorization: authHeader },
        })
        if (pageRes.ok) {
          const page = await pageRes.json() as { title?: { raw?: string }; content?: { raw?: string } }
          const oldTitle = page.title?.raw ?? ''
          const oldContent = page.content?.raw ?? ''
          // Replace previous brand name occurrences in title + content with new one.
          // We always update the page title; for content, we do a best-effort
          // replacement of the previous brand name we sent (existingProfile.brandName).
          const previousBrand = (existingProfile.brandName as string) || oldTitle
          let newContent = oldContent
          if (previousBrand && previousBrand !== brandName) {
            // Replace all occurrences of previousBrand in content with brandName
            const escaped = previousBrand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            newContent = oldContent.replace(new RegExp(escaped, 'g'), brandName)
          }
          const updateRes = await fetchWithTimeout(`${wpBase}/wp-json/wp/v2/pages/${frontPageId}`, {
            method: 'POST',
            headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: brandName,
              ...(newContent !== oldContent ? { content: newContent } : {}),
            }),
          })
          debug.homePageUpdate = { id: frontPageId, ok: updateRes.ok, status: updateRes.status }
        }
      } catch (e) {
        debug.homePageError = e instanceof Error ? e.message : String(e)
      }
    }

    // ─── Sync selected Affiliate Niches → WordPress categories ────────────
    // Every niche the user has ticked on Brand Profile becomes a category on
    // their WordPress site. Idempotent: existing categories with the same
    // slug are skipped (no duplicate). We never DELETE categories — users
    // unticking a niche just stops new category creation; any existing
    // category they want to remove they can delete in wp-admin.
    if (Array.isArray(niches) && niches.length > 0) {
      const createdCategories: string[] = []
      const skippedCategories: string[] = []
      try {
        for (const nicheLabel of niches) {
          const slug = nicheLabel
            .toLowerCase()
            .replace(/&/g, 'and')
            .replace(/[^a-z0-9\s-]/g, '')
            .trim()
            .replace(/\s+/g, '-')
            .replace(/-+/g, '-')
          if (!slug) continue

          // Check if a category with this slug already exists.
          const checkRes = await fetchWithTimeout(
            `${wpBase}/wp-json/wp/v2/categories?slug=${encodeURIComponent(slug)}`,
            { headers: { Authorization: authHeader } },
          )
          if (checkRes.ok) {
            const found = await checkRes.json() as Array<{ id: number; slug: string }>
            if (Array.isArray(found) && found.length > 0) {
              skippedCategories.push(slug)
              continue
            }
          }

          // Create it.
          const createRes = await fetchWithTimeout(`${wpBase}/wp-json/wp/v2/categories`, {
            method: 'POST',
            headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: nicheLabel, slug }),
          })
          if (createRes.ok) {
            createdCategories.push(slug)
          }
        }
        debug.nicheCategoriesCreated = createdCategories
        debug.nicheCategoriesSkipped = skippedCategories
      } catch (e) {
        debug.nicheCategoriesError = e instanceof Error ? e.message : String(e)
      }
    }

    return NextResponse.json({ ok: true, wordpress: 'pushed', debug })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return NextResponse.json({ ok: true, wordpress: 'failed', wordpressError: msg, debug })
  }
}
