import { NextResponse, type NextRequest } from 'next/server'
import { createMiddlewareClient } from '@/lib/supabase/middleware'
import { isPathBlockedForVa } from '@/lib/agency-routes'
import { isLinkDomainPage, previewCode } from '@/lib/link-trust'
import { trybeDomainTarget } from '@/lib/trybe-free'
import { signedOutApiCall, SIGNED_OUT_WORDS } from '@/lib/page-visit'

const publicPaths = [
  '/login', '/signup', '/reset-password',
  // Passport Links geo-redirect — public by definition (anyone clicking a link).
  // The short domain (mvpl.ink) rewrites /<code> → /go/<code> in middleware below;
  // this also keeps the app-domain fallback (mvpaffiliate.io/go/<code>) public.
  '/go',
  // A QR burned into a YouTube video, scanned off a television by somebody
  // with no account and no session. It resolves to the creator's own page and
  // never to Amazon (lib/video-codes), and it keeps resolving for ever, long
  // after the creator who burned it has stopped paying.
  '/v',
  '/api/auth', '/api/proxy-image', '/api/cron', '/api/wp-version', '/api/campaigns/ingest',
  // SCOUT's answer for a Page Reel job, from Chrome's background with no
  // session: the job's own one-time key is checked by the route
  // (lib/reel-jobs). It can only post that job's Reel, once.
  '/api/clip-factory/reel-job/ready',
  // Which commit is serving. Public because it has to be answerable without a
  // session: it exists so "is my fix live?" is one request instead of reading a
  // dashboard screenshot. Returns a short SHA and production/preview, nothing
  // else. See app/api/version/route.ts.
  '/api/version',
  // The public API. Its callers send an API key (Authorization: Bearer
  // mvp_live_...) and never a session cookie, so without this entry every call,
  // /api/v1/health included, was sent to the /login page instead of reaching
  // the route. Each route checks the key itself (lib/api-keys
  // authenticateApiKey) and answers 401 JSON without one; health is open by
  // design. scripts/test-public-routes holds every /api/v1 route to that.
  '/api/v1',
  // Plugin/theme zip downloads — served as octet-stream so Safari doesn't
  // auto-unzip them (which leaves users with the inner .php). The underlying
  // static /public/*.zip is public, so keep the download route public too.
  '/api/download',
  // Stripe webhook — Stripe POSTs with no session cookie, so without this the
  // middleware 307-redirects every event to /login and Stripe (which never
  // follows redirects) marks the delivery failed → paid customers never get
  // upgraded. The route enforces its own auth via constructEvent signature
  // verification, exactly like the newsletter webhooks below.
  '/api/stripe/webhook',
  // Newsletter public surfaces — these are hit by the WP blog form, by Resend's
  // webhook, and by anonymous click-through links in delivered emails. Each
  // route enforces its OWN auth (HMAC for /subscribe, Svix sig for the webhook,
  // bearer token for /confirm + /unsubscribe). Without whitelisting them
  // middleware redirects every public hit (including CORS preflight) to
  // /login, which silently breaks the WP signup form + open/bounce tracking.
  '/api/newsletter/subscribe',
  '/api/newsletter/confirm',
  '/api/newsletter/unsubscribe',
  '/api/newsletter/resend-webhook',
  // Instagram webhook — Meta hits it with no session for the verification
  // handshake (GET hub.challenge) + signed comment events (POST). Without this
  // the middleware 307-redirects to /login and Meta's verification fails / the
  // subscription gets disabled. The route enforces its own auth: the verify
  // token on GET + X-Hub-Signature-256 (INSTAGRAM_APP_SECRET) on POST.
  '/api/instagram/webhook',
  // Facebook Page webhook — Meta hits it unauthenticated for the verification
  // handshake (GET hub.challenge) + signed comment events (POST). Same reasons
  // as the Instagram webhook; auth is the verify token on GET +
  // X-Hub-Signature-256 (FACEBOOK_APP_SECRET) on POST.
  '/api/facebook/webhook',
  // Broadcast unsubscribe — hit from an operator-broadcast email in the user's
  // inbox (no session). Authenticates via a signed token (lib/broadcast-token);
  // also serves RFC 8058 one-click POST from Gmail/Apple Mail.
  '/api/email/unsubscribe',
  // AI Product Finder — public endpoint hit from the JS widget that runs in
  // customer-blog visitors' browsers. CORS preflight (OPTIONS) must reach the
  // route handler too, which is why it's allowlisted here.
  '/api/blog/product-finder',
  // Apify calls this when a storefront run finishes. It has no session; the
  // route checks the secret it was given at the start. Without this entry the
  // call was sent to /login and every finished run was silently lost.
  '/api/creator/sync/callback',
  // The ingest service reports a background render here (a long clip whose
  // render cannot finish inside the request). No session; the route checks the
  // ingest secret and a signed job token (lib/render-job).
  '/api/youtube/shorts/render-callback',
  // The video server reports a Review Editor or Video Builder edit (and a clip
  // first batch, item by item) here, and a long talking take it cut into its
  // parts (Seb, 2026-11-28). No session; each route checks the ingest secret
  // and a signed job token (lib/render-job). Without these entries each report
  // was sent to /login, and the result waited for the two-minute cron to find
  // it on the video server: every next video started up to two minutes late.
  '/api/review-edit/callback',
  '/api/labs/trybe-studio/cut-callback',
  // "Work with brands" inbox — public POST hit by the WP blog's brand-contact
  // form (cross-origin, no session). Enforces its OWN auth: HMAC + honeypot +
  // hCaptcha. CORS preflight (OPTIONS) must reach the handler too. Note the
  // isPublic() segment-boundary match below keeps this from also whitelisting
  // the AUTHENTICATED inbox at /api/brand-inquiries (plural).
  '/api/brand-inquiry',
  // Agency accept page — invitee may not yet have an account, but they need
  // to land on the page to sign in / sign up. Page-level auth check does the
  // rest.
  '/agency/accept',
  // Public link-in-bio / "Shop Grid" storefront at /shop/<handle>. This is the
  // whole point of the feature: a page tapped from an Instagram/TikTok bio by
  // logged-out visitors. Without this, middleware 307s every public hit to
  // /login (creators saw their bio link land on the MVP login page). The page
  // renders server-side with the service-role client and shows only PUBLISHED
  // pages, so there's nothing session-gated to protect.
  '/shop',
  // The click-through behind every product on a Link in Bio page. It was not
  // listed, so a shopper who was not logged in to MVP (every real shopper) was
  // sent to the MVP login page instead of the store. It needs no session: it
  // counts the click and redirects to the tile's link.
  '/api/link-click',
  // The short-link domain's own front page. Reached only by a rewrite from
  // mvpl.ink/, and it must render for a logged-out visitor or a crawler, which
  // is the entire population that will ever see it.
  '/link-domain',
  // The short domain's other pages (lib/link-trust): its published link policy,
  // the report form and where it posts, and the mvpl.ink/CODE+ preview. Read by
  // visitors and platform reviewers, none of whom has a session.
  '/link-policy', '/report-a-link', '/link-preview', '/api/link-report',
  '/pricing', '/privacy', '/terms',
  // Public product tour — the marketing twin of the in-app /pro-tour page.
  '/tour',
  // Public affiliate-program recruitment page. Logged-out creators must be able
  // to read it + click through to Rewardful signup — without this it 307s to
  // /login.
  '/affiliates',
  // ── Marketing + ad destinations ─────────────────────────────────────────
  //
  // Every one of these was reachable only by somebody already logged in, which
  // is nobody they are written for. /amazon-influencer is the page a live ad
  // campaign points at: every logged-out click 307'd to /login, so the campaign
  // read as a near-total bounce with no visible cause, and the page itself
  // looked fine to anyone testing it from inside the app.
  //
  // '/join' covers the whole tree, because isPublic matches on segment
  // boundaries: /join/amazon and any later /join/creator are whitelisted by
  // this one entry.
  '/features',
  // TRYBE MVP Free landing page (lib/trybe-free): a dedicated page that promotes
  // the free TRYBE feature to logged-out visitors and sends them to the no-card
  // sign-up (/signup?for=trybe). Reached from ads, so a 307 to /login would
  // spend the click on a bounce. Caught by scripts/test-public-routes too.
  '/trybe-free',
  // The sales pages' videos (public/videos): an .mp4 is not in the matcher's
  // static list, so without this a logged-out visitor's play is sent to /login.
  '/videos',
  // MVP's own short test clip for the listening service (lib/trybe-top-hear
  // listenCheck): the service fetches it signed out, so a 307 to /login would
  // read as the service refusing it.
  '/audio',
  '/amazon-influencer',
  // The paid-ads landing page. The same mistake as /amazon-influencer above
  // would be more expensive here: every click is bought, and a 307 to /login
  // spends the budget on a bounce that looks like bad targeting rather than a
  // routing rule. Caught by scripts/test-public-routes before it ever ran.
  '/own-your-blog',
  // The second paid-ads landing page, for the Amazon tier. Same reasoning as
  // the line above, and it has to be added by hand every time a page like this
  // is born: a landing page is the one route where being logged out is the
  // normal case, so the default (gate it) is exactly backwards.
  '/run-your-storefront',
  // Staging slot for the redesigned sales page, shared by link so Seb can
  // compare it against the live homepage. Public so the link just opens (logged
  // in or out) instead of 307ing to /login, and noindex on the page itself so
  // it stays out of search while it is a work in progress.
  '/landing-preview',
  // A letter from Seb to the communities he wants to partner with, sent by
  // hand to people who are not signed in. Kept out of the sitemap and
  // marked noindex on the page itself.
  '/partner',
  '/join',
  // Reached ONLY from a link in an email, by definition from a logged-out
  // browser. A confirmation that lands on a login page is a subscriber who
  // thinks the signup failed.
  '/newsletter-confirmed',
  '/newsletter-unsubscribed',
  // The free Amazon Influencer guide, a static file served from public/ through
  // a rewrite in next.config. It is a lead magnet: every single person it is
  // written for is logged out, which is the exact case the default (gate it)
  // gets backwards, and the same mistake that spent ad budget on /login
  // bounces for /amazon-influencer. Segment matching means this also covers
  // /freeguide/index.html, which is what the rewrite actually asks for.
  '/freeguide',
  // Help pages support sends to people mid-problem. Someone whose Instagram
  // connection just broke is not necessarily signed in when they open the link,
  // and a support link that lands on /login is worse than no link.
  '/docs',
  // The legal URL filed with Meta's app review. Whitelisted as the exact path
  // rather than the whole /gominplanet tree, so a future sibling has to be
  // considered rather than inherited.
  '/gominplanet/privacy',
  // Where Meta sends someone after they remove MVP from their Threads account
  // (app/api/auth/threads/delete-data returns this address). Read by that
  // person and by Meta's reviewers, neither of whom has an MVP session.
  '/threads-deletion-confirmed',
  // The homepage's share picture (app/opengraph-image.tsx), named by og:image on
  // every public page. Facebook, X and LinkedIn fetch it with no session, and it
  // was sent to /login, so a shared link showed no picture. /tour and /trybe-free
  // have their own, public with their pages.
  '/opengraph-image',
]

function isPublicRoot(pathname: string) {
  return pathname === '/'
}

function isPublic(pathname: string) {
  // Match on segment boundaries — an entry matches the exact path or a deeper
  // sub-path (…/x), never a longer sibling that merely shares the prefix. This
  // keeps '/api/brand-inquiry' (public form POST) from also whitelisting
  // '/api/brand-inquiries' (the authenticated owner inbox).
  return publicPaths.some((p) => pathname === p || pathname.startsWith(p + '/'))
}

export async function middleware(request: NextRequest) {
  // Internal service calls — the generation-job worker invoking
  // /api/blog/generate on its own deployment — carry the x-mvp-service
  // header instead of a session cookie. Middleware must NOT bounce them to
  // the /login HTML page (discovered on the queue's first production run:
  // every job died on 307 → /login). This is a routing bypass only, not an
  // auth grant: the route handler compares the header against CRON_SECRET
  // and falls back to normal cookie auth (→ 401 JSON) on mismatch, so a
  // forged header buys an attacker nothing they couldn't get by calling
  // the API without cookies.
  if (request.nextUrl.pathname.startsWith('/api/') && request.headers.has('x-mvp-service')) {
    return NextResponse.next()
  }

  // ── Passport Links short domain (mvpl.ink) ──────────────────────────────
  // On the branded short domain, a bare /<code> IS a geo-redirect link. Rewrite
  // it to the public /go/<code> route BEFORE the auth check below (which would
  // otherwise bounce the logged-out clicker to /login). Done here rather than in
  // next.config so it's guaranteed to run before the session gate. No DB/session
  // work for these hits.
  {
    const host = (request.headers.get('host') || '').toLowerCase().split(':')[0]
    const passportHost = (process.env.PASSPORT_LINK_HOST || 'mvpl.ink').toLowerCase()
    if (host === passportHost || host === `www.${passportHost}`) {
      // Its own pages (link policy, report form) are served as they are. Each
      // path has a hyphen, which a link code never has.
      if (isLinkDomainPage(request.nextUrl.pathname)) return NextResponse.next()
      const seg = request.nextUrl.pathname.replace(/^\/+/, '').split('/')[0]
      // mvpl.ink/CODE+ shows where the link goes instead of going there.
      const preview = previewCode(seg)
      if (preview) {
        const url = request.nextUrl.clone()
        url.pathname = `/link-preview/${preview}`
        return NextResponse.rewrite(url)
      }
      if (seg && seg !== 'go' && /^[A-Za-z0-9]{1,32}$/.test(seg)) {
        const url = request.nextUrl.clone()
        url.pathname = `/go/${seg}`
        return NextResponse.rewrite(url)
      }
      // THE ROOT SERVES A REAL PAGE, it does not bounce.
      //
      // This used to 302 to the main site. A domain whose root is itself a
      // redirect, with nothing but redirects underneath, has no page anywhere on
      // it for a filter or a reviewer to assess, and that absence is itself one
      // of the signals that gets a shortener classified as disposable. Pinterest
      // already refuses links here for that family of reason.
      //
      // Rewrite, not redirect: the page is served AT mvpl.ink so the domain has
      // real content of its own rather than borrowing the main site's.
      if (request.nextUrl.pathname === '/' || request.nextUrl.pathname === '') {
        const url = request.nextUrl.clone()
        url.pathname = '/link-domain'
        return NextResponse.rewrite(url)
      }
      // robots.txt is served from the app; anything else on this domain is a
      // typo or a probe, and the root page is the honest answer to both.
      if (request.nextUrl.pathname === '/robots.txt') return NextResponse.next()
      const rootUrl = request.nextUrl.clone()
      rootUrl.pathname = '/link-domain'
      return NextResponse.rewrite(rootUrl)
    }
  }

  // ── TRYBE's own domain (trybemvp.com) ────────────────────────────────────
  // Every address on it opens the TRYBE sales page on MVP (lib/trybe-free),
  // before the sign-in check, so a logged-out visitor from an ad lands on the
  // page and not on /login. Temporary, so the page it goes to can change.
  {
    const to = trybeDomainTarget(request.headers.get('host') || '', request.nextUrl.search, process.env.NEXT_PUBLIC_APP_URL)
    if (to) return NextResponse.redirect(to, 307)
  }

  const { supabase, response } = createMiddlewareClient(request)
  const { data: { session } } = await supabase.auth.getSession()

  const { pathname } = request.nextUrl

  if (!session && !isPublic(pathname) && !isPublicRoot(pathname)) {
    // A CALL MADE BY CODE IS TOLD IT IS SIGNED OUT (2026-12-24): fetch
    // followed the redirect to the login page's HTML with a 200, and screens
    // read that as an empty answer. Only a page the browser opens is still
    // sent to /login (lib/page-visit).
    if (signedOutApiCall(pathname, request.method, request.headers)) {
      return NextResponse.json({ error: SIGNED_OUT_WORDS, signedOut: true }, { status: 401, headers: { 'Cache-Control': 'no-store' } })
    }
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  if (session && (pathname === '/login' || pathname === '/signup')) {
    const url = request.nextUrl.clone()
    // A signed-in visitor who clicked "Get Pro" on the homepage or an ad page
    // arrives as /signup?plan=pro (or ?tier=). Sending them to /dashboard threw
    // the purchase away; /billing?plan= highlights that plan's card instead.
    const plan = pathname === '/signup' ? (url.searchParams.get('tier') || url.searchParams.get('plan')) : null
    url.search = ''
    if (plan === 'amazon' || plan === 'pro') {
      url.pathname = '/billing'
      url.searchParams.set('plan', plan)
    } else {
      url.pathname = '/dashboard'
    }
    return NextResponse.redirect(url)
  }

  // ── Labs early-access gate — RETIRED 2026-07-08 ─────────────────────────
  // The shared-password (LABS_PASSWORD → labs_unlocked cookie) gate only ever
  // guarded /ltk + /api/ltk. MVP x LTK graduated out of Labs into Create (all
  // paid tiers, enforced per-route via tierAllowsFinders), so this gate now
  // protects nothing and is removed. Levanta/PartnerBoost/AMZ Finder graduated
  // earlier. The lib/labs-access + /labs-unlock infra stays dormant for any
  // future invite-only tool. Social Launch Kit (the last Labs item) is gated by
  // tier at its sidebar entry + API (canUseLabs), not by this password.

  // ── Virtual Assistant guard ─────────────────────────────────────────────
  // VAs (agency_members) can never access owner-only surfaces (branding,
  // integrations / setup, WP customization, billing, the VA management
  // page itself, API keys). Bounce them to /dashboard with a flash code
  // so the dashboard can show "this page is owner-only" if it wants.
  //
  // We check BLOCKED_FOR_VAS first (cheap string match) before hitting the
  // DB — the vast majority of requests aren't to blocked paths so we don't
  // want a per-request VA-status lookup. Only when the path matches do we
  // resolve agency context.
  // A VA never connects or disconnects a social account: the OAuth would save
  // it on the VA's own login, not the owner's, and a disconnect would cut the
  // owner off. They post through the owner's connections (lib/agency-publish).
  // YouTube has its own explained stop in /api/auth/youtube.
  // WHO IS SIGNED IN, CHECKED WITH SUPABASE (2026-12-22): the session read
  // above comes from the browser's cookie unchecked, and reading its user made
  // Supabase warn in Vercel's log on every owner-only page (/billing, /setup,
  // /admin/support-tickets). The two team-member guards below ask Supabase
  // instead, and only on their own paths, so other pages cost nothing more.
  const checkedUserId = async (): Promise<string | null> => {
    try { return (await supabase.auth.getUser()).data.user?.id ?? null } catch { return null }
  }
  if (session && /^\/api\/auth\/(facebook|instagram|threads|pinterest|tiktok|twitter|linkedin|bluesky|telegram)(\/|$)/.test(pathname) && !/\/callback(\/|$)/.test(pathname)) {
    const uid = await checkedUserId()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = uid ? await (supabase as any)
      .from('agency_members')
      .select('owner_user_id')
      .eq('member_user_id', uid)
      .is('revoked_at', null)
      .maybeSingle() : { data: null }
    if (data?.owner_user_id) {
      if (request.method !== 'GET') return NextResponse.json({ error: 'Only the account owner can connect or disconnect social accounts. You post through the accounts they connected.', vaOwnerConnects: true }, { status: 403 })
      const url = request.nextUrl.clone()
      url.pathname = '/connect-socials'
      url.search = ''
      return NextResponse.redirect(url)
    }
  }
  if (session && isPathBlockedForVa(pathname)) {
    const uid = await checkedUserId()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = uid ? await (supabase as any)
      .from('agency_members')
      .select('owner_user_id')
      .eq('member_user_id', uid)
      .is('revoked_at', null)
      .maybeSingle() : { data: null }
    if (data?.owner_user_id) {
      const url = request.nextUrl.clone()
      url.pathname = '/dashboard'
      url.searchParams.set('blocked', pathname.split('/')[1] || 'page')
      return NextResponse.redirect(url)
    }
  }
  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|zip|ico|webmanifest|txt|xml|json)$).*)'],
}
