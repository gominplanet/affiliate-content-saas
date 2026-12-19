import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { createServerClient } from '@/lib/supabase/server'
import { canSeeNav } from '@/lib/feature-access'
import { normalizeTier, type Tier } from '@/lib/tier'
import { signedUpWithoutTrial } from '@/lib/free-trial'
import { getOwnerUserId } from '@/lib/agency'
import DashboardShellV2 from '@/components/layout/DashboardShellV2'
import { lookFor } from '@/lib/look'
import LastSeenHeartbeat from '@/components/layout/LastSeenHeartbeat'
import CcRecipeSync from '@/components/scout/CcRecipeSync'
import { Toaster } from '@/components/ui/toaster'
import MigrationDriftBanner from '@/components/admin/MigrationDriftBanner'
import { HelpDeskProvider, HelpDeskPanel } from '@/components/HelpDeskSidebar'
import { TRYBE_FREE_LIVE } from '@/lib/trybe-free'
import { TRYBE_FRAME_FOR_MEMBERS, frameHome } from '@/lib/trybe-frame'
import { trybePlanFor } from '@/lib/trybe-plan-server'

// Content-creation features that need WordPress + YouTube. An un-onboarded user
// (nothing connected) who navigates to one of these is sent to /onboarding to
// connect first; everything else — the RESEARCH finders, Deal Radar, setup,
// billing, help, the dashboard home — stays open so cold prospects can explore
// the free tools. Missing one here is harmless: generation is still blocked at
// the API by lib/free-tier-gate.ts. Prefix match (route or a sub-path).
//
// /photobooth is deliberately NOT on this list. It needs no connection at all —
// it is selfies — and "1 face model and 6 photobooth headshots" is on the free
// trial's own advertised feature list. With it here, the Amazon thumbnails page
// (where the ads land) said "No face yet. Upload your selfies", and that link
// bounced a trial account into the YouTube funnel. The right qualifier for free
// AI is the Associates tag, and /api/photobooth already enforces it through
// freeTrialImageBlock, so the route gate was costing the trial its headline
// feature to protect something already protected.
const CONTENT_ROUTES = [
  '/content', '/co-pilot', '/script', '/comparison', '/buying-guides', '/ltk',
  '/deals', '/newsletter', '/social-launch-kit', '/link-in-bio', '/clip-factory',
  '/shorts-studio', '/customize', '/instagram-burner',
  '/instagram-dm', '/tiktok-publish', '/walmart-pb', '/storefront',
]
function isContentRoute(pathname: string): boolean {
  return CONTENT_ROUTES.some((r) => pathname === r || pathname.startsWith(r + '/'))
}

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: intRow } = await (supabase as any)
    .from('integrations')
    // wp_post_count / wp_post_count_updated_at dropped 2026-07-20: the
    // Buying Guides nav no longer depends on post volume, and nothing
    // else in this layout reads them.
    .select('wordpress_url, tier, onboarding_completed, content_only, youtube_oauth_access_token, youtube_channel_id')
    .eq('user_id', user.id)
    .maybeSingle()

  const wpSiteUrl = intRow?.wordpress_url || null
  const tier = (intRow?.tier as string | null) || 'trial'
  // Content-only ("bring your own theme") user: hide MVP-theme-dependent
  // surfaces like Customize Blog. Read from the legacy integrations mirror so
  // single-site content-only onboarders are covered (migration 144). Multi-site
  // users with a mix of modes keep the full nav.
  const contentOnly = (intRow as { content_only?: boolean } | null)?.content_only === true

  // ── No trial: an account made since the trial ended starts on Pro ──────────
  // (Seb, 2026-10-18). One still on the free tier has not paid yet (a checkout
  // left half way), so every page but Billing and Settings sends it to start
  // Pro. Accounts made before keep their free month. A team member joins free
  // and works on the owner's account, so they are never sent to pay.
  // TRYBE MVP FREE (Seb, 2026-11-20): an account with no plan is never bounced. It
  // keeps TRYBE, and every other page opens as a locked preview with the way
  // to Pro (components/layout/DashboardShellV2 freeLocks). A team member works
  // on the owner's account, so it is never locked as a free one.
  const ownsAccount = normalizeTier(tier) === 'trial' ? (await getOwnerUserId(user.id).catch(() => user.id)) === user.id : true
  const freeLocks = TRYBE_FREE_LIVE && normalizeTier(tier) === 'trial' && ownsAccount
  // The TRYBE-only frame says Free or Plus (lib/trybe-frame). Read apart from
  // the plan above, and safely, so a failed read never changes anyone's plan.
  const trybePlan = freeLocks && TRYBE_FRAME_FOR_MEMBERS ? await trybePlanFor(supabase, user.id) : null
  // In the TRYBE-only app the Dashboard is TRYBE: sent there before anything
  // draws (the shell does the same for a move made inside the app).
  if (freeLocks && TRYBE_FRAME_FOR_MEMBERS) {
    const to = frameHome((await headers()).get('x-pathname') || '')
    if (to) redirect(to)
  }
  if (!TRYBE_FREE_LIVE && normalizeTier(tier) === 'trial' && signedUpWithoutTrial(user.created_at) && ownsAccount) {
    const pathname = (await headers()).get('x-pathname') || ''
    // TRYBE MVP FREE (lib/trybe-free): once live, TRYBE is open without a plan.
    const open = ['/billing', '/settings', '/help', ...(TRYBE_FREE_LIVE ? ['/trybe'] : [])].some((r) => pathname === r || pathname.startsWith(r + '/'))
    // An unread path never redirects: a loop on Billing would lock them out.
    // A TRYBE MVP Free sign-up (signup_for, components/auth/SignupForm) goes back to
    // TRYBE; any other account without a plan is asked to start Pro.
    const forTrybe = TRYBE_FREE_LIVE && (user.user_metadata as { signup_for?: string } | null)?.signup_for === 'trybe'
    if (pathname && !open) redirect(forTrybe ? '/trybe' : '/billing?plan=pro&start=1')
  }

  // ── Onboarding funnel hard gate ─────────────────────────────────────────────
  // The hard requirement to enter the app is now a connected YOUTUBE channel, NOT
  // WordPress (2026-07-30). A free user who's made an account and connected
  // YouTube can explore the whole app and get teased by what each tier unlocks;
  // WordPress is only demanded later, when they actually go to spend one of their
  // 5 free posts (enforced at generation time — see lib/free-tier-gate.ts). This
  // lets the value land before we ask for the heavier WordPress setup.
  // onboarding_completed lets an existing user who finished the funnel through
  // (or connected WP the old way) skip the gate. /onboarding lives OUTSIDE this
  // layout, so there's no redirect loop.
  const ytConnected = !!(intRow as { youtube_oauth_access_token?: string | null; youtube_channel_id?: string | null } | null)?.youtube_oauth_access_token
    || !!(intRow as { youtube_channel_id?: string | null } | null)?.youtube_channel_id
  const onboardingCompleted = (intRow as { onboarding_completed?: boolean } | null)?.onboarding_completed === true
  const onboarded = ytConnected || !!wpSiteUrl || onboardingCompleted

  // A brand-new user who hasn't connected anything can still come straight into
  // the dashboard to use the FREE research tools (the "Skip / browse the free
  // tools" button on /onboarding lands them here). They only get sent to the
  // funnel when they reach a CONTENT feature, which needs WordPress + YouTube.
  // So the hard redirect now fires only for content routes, not the whole app.
  // Never for the Amazon plan. The funnel this bounce leads to asks for a
  // YouTube channel and a WordPress site; an Amazon Influencer has neither and
  // is never going to. Their plan does not include a blog, so "un-onboarded"
  // describes their permanent and perfectly valid state. Sending a paying
  // customer to connect two things we do not sell them is how a Studio customer
  // paid at 19:25 and never signed in again (see lib/onboarding-path
  // youtubeRequiredForTier); the Amazon plan meets the same wall on
  // /link-in-bio and /storefront, which ARE their plan's features.
  // A free account meets the locked preview, never the YouTube funnel.
  if (!onboarded && normalizeTier(tier) !== 'amazon' && !freeLocks) {
    const pathname = (await headers()).get('x-pathname') || ''
    if (isContentRoute(pathname)) {
      redirect('/onboarding')
    }
  }

  // Sidebar visibility. Every rule lives in lib/feature-access.ts: tier
  // only, never post counts or connection state, and each rule names the
  // route that does the real enforcing. See that file for why the nav and
  // the enforcement are deliberately allowed to differ.
  const showBuyingGuides = canSeeNav('buyingGuides', tier as Tier)
  const showDeals = canSeeNav('deals', tier as Tier)
  const showBurner = canSeeNav('burner', tier as Tier)

  // The new look, for every account (lib/look).
  const look = lookFor()

  return (
    <HelpDeskProvider>
      <DashboardShellV2
        email={user.email}
        wpSiteUrl={wpSiteUrl}
        tier={tier}
        showBuyingGuides={showBuyingGuides}
        showDeals={showDeals}
        showBurner={showBurner}
        contentOnly={contentOnly}
        // The new look (lib/look), decided here so the page is drawn in it
        // from the first paint.
        look={look}
        freeLocks={freeLocks}
        trybePlan={trybePlan}
      >
        {/* Migration drift banner — admin-only sticky warning that
            recent feature-gating migrations haven't been applied on the
            target DB. Renders nothing for non-admins. See
            components/admin/MigrationDriftBanner.tsx for which migs are
            checked. */}
        <MigrationDriftBanner />
        {children}
      </DashboardShellV2>
      {/* Single Toaster mount for every dashboard route — see
          components/ui/toaster.tsx for usage. */}
      <Toaster />
      {/* Help Desk panel — persists across all dashboard pages */}
      <HelpDeskPanel />
      {/* Throttled activity ping so the admin Users list shows real last-seen. */}
      <LastSeenHeartbeat />
      {/* Keeps SCOUT's learned Creator Connections recipe backed up to the
          account so it survives reinstalls / build switches. Silent. */}
      <CcRecipeSync />
    </HelpDeskProvider>
  )
}
