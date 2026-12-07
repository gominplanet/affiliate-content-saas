'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { toast } from 'sonner'
import PageHero from '@/components/layout/PageHero'
import { CustomizeGuide } from '@/components/guide/tool-guides'
import { createBrowserClient } from '@/lib/supabase/client'
import { NEWSLETTER_FOR_MEMBERS } from '@/lib/feature-flags'
import { useEffectiveTier } from '@/lib/useEffectiveTier'
import { asBlogLook, asBlogLookColors } from '@/lib/blog-looks'
import BlogLookPicker from '@/components/customize/BlogLookPicker'
import {
  Plus, Trash2, Save, Loader2, ToggleLeft, ToggleRight,
  RefreshCw, Sparkles, AlertCircle, Check,
} from 'lucide-react'

// ── Types ─────────────────────────────────────────────────────────────────────

interface SocialLinks {
  youtube: string
  facebook: string
  instagram: string
  threads: string
  pinterest: string
  tiktok: string
  twitter: string
  contact: string
}

interface CustomLink {
  id: string
  label: string
  url: string
}

interface AboutData {
  bio: string
  logoUrl: string
  headerBg: 'black' | 'white'
}

interface FooterData {
  socials: SocialLinks
  links: CustomLink[]
}

interface PickOfDayConfig {
  enabled: boolean
  label: string
  showOnSidebar: boolean
  showOnHomepage: boolean
  rotation: '12h' | '24h' | 'pinned'
  pinnedPostId: string  // only used when rotation === 'pinned'
}

/**
 * Reviewer Trust Block — shows at the top of every blog post (right under
 * the H1) when enabled. Builds E-E-A-T signals for Google, makes the
 * "real person behind the review" obvious to readers, and bumps AI
 * Overviews credibility. Defaults pull from brand_profiles; everything
 * here is per-blog override.
 */
interface AuthorBlockData {
  enabled: boolean
  name: string         // "Seb & Michelle"
  tagline: string      // 1-2 sentence credibility line, e.g. "I've personally tested 200+ Amazon products on camera since 2024"
  photoUrl: string     // Author/host headshot
  linkUrl: string      // Optional link — author page, YouTube channel, etc.
  linkLabel: string    // Display text for the link ("More about me", "Watch my reviews")
}

/**
 * Mid-article newsletter form — appears inline at a configurable paragraph
 * position on every single post. Uses the same submit endpoint + visual
 * treatment as the [mvp-newsletter] sidebar shortcode; just placed in the
 * flow of reading. Best-performing email-capture pattern for affiliate sites
 * (1-3% conversion of post readers vs <0.5% for sidebar-only).
 */
interface NewsletterInlineData {
  enabled: boolean
  afterParagraph: number  // 1-8, where in the body it inserts
  title: string
  subtitle: string
  button: string
}

/**
 * Post meta display switches. showDate hides every visible date on the
 * blog (byline publish date, "Updated" chips, homepage hero "Updated"
 * line, Recently Published mini-dates) — for evergreen positioning.
 * Machine-readable dates (JSON-LD datePublished, sitemap lastmod) are
 * untouched, so SEO freshness signals survive. Default ON.
 */
interface PostMetaData {
  showDate: boolean
  /** Include current Amazon price in Product schema. Default ON. Disable
   *  to omit price entirely (avoids GSC "missing price" warnings but also
   *  means posts won't qualify for Google Merchant price rich results). */
  schemaIncludePrice: boolean
}

/**
 * Featured posts (Editor's Picks curation). Five slots of post URLs:
 * index 0 pins the homepage hero ("Editor's Pick"), 1-4 pin the
 * "Editor's Picks" 4-card strip. Empty slots fall back to most-recent —
 * so an uncurated site renders exactly as before, and bulk-publishing
 * can never bump a pinned post off the homepage.
 */
interface BlogCustomizations {
  about: AboutData
  authorBlock: AuthorBlockData
  newsletterInline: NewsletterInlineData
  postMeta: PostMetaData
  footer: FooterData
  pickOfDay: PickOfDayConfig
  /** 5 post URLs: [hero, strip1..strip4]. '' = automatic (most recent). */
  featuredPosts: string[]
  /** Raw <meta> tags injected into the site's <head> — domain verification
   *  for Google Search Console, Pinterest, Facebook, Bing, etc. One full
   *  tag string per entry. Sanitized server-side in the WP plugin. */
  headMetaTags: string[]
  /** Analytics IDs the theme injects:
   *  - ga4Id:  a GA4 Measurement ID (G-XXXXXXXX) → theme injects gtag.js
   *            directly. The simple, one-step path; no GTM needed.
   *  - gtmId:  a Google Tag Manager container (GTM-XXXXXXX) → theme injects
   *            the GTM head <script> + <body> noscript. Advanced path for
   *            users who want multiple pixels / custom events.
   *  Both are strictly format-validated before injection. */
  analytics: { gtmId: string; ga4Id: string }
  /** "Work with brands" — a discreet blog banner inviting brands to reach the
   *  creator via a media-kit link and/or an in-app contact form (→ dashboard). */
  brandCta: BrandCtaData
  /** Blog layout options the theme reads (mvp_affiliate_data().layout). */
  layout: LayoutData
}

interface LayoutData {
  /** Sticky (pinned) header on/off. Default on; off = a normal static header so
   *  a long nav can't pin over the page. */
  stickyHeader: boolean
  /** Show the bio + photo on the generated About page. Default on; off = they
   *  appear only in the footer band (no duplication). */
  aboutBio: boolean
  /** Opt-in aggregate "N reads across the blog" badge on the main blog. Default
   *  OFF. Shows only once the whole-blog total passes blogReadCountThreshold. */
  showReadCount: boolean
  /** Opt-in per-post "N reads" chip in each post's byline, right after the read
   *  time. Default OFF. Shows only once THAT post passes readCountThreshold, so a
   *  new post never shows a low number. Independent of the aggregate badge. */
  showPerPostReadCount: boolean
  /** Reads a single POST must pass before its own chip appears. Default 100. */
  readCountThreshold: number
  /** Total reads across the whole blog before the aggregate "N reads across the
   *  blog" chip appears on the main blog. Independent from the per-post number.
   *  Default 100. */
  blogReadCountThreshold: number
  /** Opt-in reader comments on each post. Default OFF. WordPress handles spam
   *  (required email, first comments held, Akismet). When the newsletter is on,
   *  the comment form also carries an opt-in checkbox that feeds the same
   *  double-opt-in subscriber list. */
  enableComments: boolean
  /** Connection-only mode. Default OFF. ON = MVP keeps posting + connection but
   *  makes NO changes to the blog design: no homepage "Recently Updated" strip,
   *  no in-content review blocks, no extra homepage paging. For creators who want
   *  their own theme layout untouched. Read plugin-side as layout.connectionOnly. */
  connectionOnly: boolean
}

interface BrandCtaData {
  enabled: boolean
  pillLabel: string
  headline: string
  intro: string
  mediaKitUrl: string
  mediaKitLabel: string
  inbox: boolean
  directLink: boolean
}

const emptyAbout: AboutData = { bio: '', logoUrl: '', headerBg: 'black' }
const emptyAuthorBlock: AuthorBlockData = {
  enabled: true,
  name: '',
  tagline: '',
  photoUrl: '',
  linkUrl: '',
  linkLabel: 'More about me',
}
const emptyNewsletterInline: NewsletterInlineData = {
  enabled: false,
  afterParagraph: 3,
  title: 'Want the best Amazon finds in your inbox?',
  subtitle: 'A short monthly email with the products I tested + actually liked. No spam.',
  button: 'Subscribe',
}
const emptyFooter: FooterData = {
  socials: { youtube: '', facebook: '', instagram: '', threads: '', pinterest: '', tiktok: '', twitter: '', contact: '' },
  links: [],
}
const emptyLayout: LayoutData = {
  stickyHeader: true,
  aboutBio: true,
  showReadCount: false,
  showPerPostReadCount: false,
  readCountThreshold: 100,
  blogReadCountThreshold: 100,
  enableComments: false,
  connectionOnly: false,
}
const emptyBrandCta: BrandCtaData = {
  enabled: false,
  pillLabel: 'Work with us',
  headline: 'Are you a brand that wants to get featured here?',
  intro: '',
  mediaKitUrl: '',
  mediaKitLabel: 'View my media kit',
  inbox: true,
  directLink: false,
}
const defaultPickOfDay: PickOfDayConfig = {
  enabled: true,
  label: 'Our Pick of the Day',
  showOnSidebar: true,
  showOnHomepage: false,
  rotation: '24h',
  pinnedPostId: '',
}

const defaultCustomizations: BlogCustomizations = {
  about: emptyAbout,
  authorBlock: emptyAuthorBlock,
  newsletterInline: emptyNewsletterInline,
  postMeta: { showDate: true, schemaIncludePrice: true },
  footer: emptyFooter,
  pickOfDay: defaultPickOfDay,
  featuredPosts: ['', '', '', '', ''],
  headMetaTags: [],
  analytics: { gtmId: '', ga4Id: '' },
  brandCta: emptyBrandCta,
  layout: emptyLayout,
}


// ── Section wrapper ────────────────────────────────────────────────────────────

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <div className="card p-6">
      <div className="mb-5">
        <h2 className="text-sm font-semibold text-[var(--text)]">{title}</h2>
        <p className="text-xs text-[var(--text-3)] mt-0.5">{description}</p>
      </div>
      {children}
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function CustomizePage() {
  const supabase = createBrowserClient()
  const [data, setData] = useState<BlogCustomizations>(defaultCustomizations)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [wpPushError, setWpPushError] = useState<string | null>(null)
  const [purging, setPurging] = useState(false)
  const [purged, setPurged] = useState(false)
  const [userId, setUserId] = useState('')
  // Published posts for the Featured-posts dropdowns (title + live URL).
  const [pubPosts, setPubPosts] = useState<Array<{ title: string; url: string }>>([])
  // Newsletter master switch (managed in Newsletter, mirrored here so the
  // comment opt-in can be turned on in the same place). null = still loading.
  const [newsletterOn, setNewsletterOn] = useState<boolean | null>(null)
  const [newsletterSaving, setNewsletterSaving] = useState(false)
  // The member newsletter is retired (lib/feature-flags NEWSLETTER_FOR_MEMBERS),
  // so its two controls here (the comment opt-in and the mid-article form) are
  // hidden unless the viewer is admin. The customizations route also pushes
  // the form switched off, so a stale saved toggle cannot bring it back.
  const viewerTier = useEffectiveTier()
  const showNewsletter = NEWSLETTER_FOR_MEMBERS || viewerTier === 'admin'
  // Installed WP plugin version — Connection-only needs 1.0.93+ to take effect, so
  // the card can tell the creator whether any WordPress step is required.
  // undefined = still checking, null = couldn't read (assume needs update).
  const [pluginVer, setPluginVer] = useState<string | null | undefined>(undefined)
  // The blog's MVP theme version and address, for Themes (lib/blog-looks):
  // undefined while read, null when they could not be.
  const [themeVer, setThemeVer] = useState<string | null | undefined>(undefined)
  // Whether the MVP theme is the ACTIVE theme (null when unknown): installed
  // alone does not show Themes on the blog.
  const [themeActive, setThemeActive] = useState<boolean | null>(null)
  const [siteUrl, setSiteUrl] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetch('/api/wordpress/wp-status')
      .then(r => (r.ok ? r.json() : null))
      .then((d: { plugin?: { installed?: string | null }; theme?: { installed?: string | null; active?: boolean | null }; siteUrl?: string | null } | null) => {
        if (!alive) return
        setPluginVer(d?.plugin?.installed ?? null)
        setThemeVer(d?.theme?.installed ?? null)
        setThemeActive(typeof d?.theme?.active === 'boolean' ? d.theme.active : null)
        setSiteUrl(typeof d?.siteUrl === 'string' ? d.siteUrl : null)
      })
      .catch(() => { if (alive) { setPluginVer(null); setThemeVer(null) } })
    return () => { alive = false }
  }, [])

  // a.b.c >= x.y.z
  const verGte = (a: string | null | undefined, b: string) => {
    const pa = String(a || '').split('.').map(n => parseInt(n, 10) || 0)
    const pb = b.split('.').map(n => parseInt(n, 10) || 0)
    for (let i = 0; i < 3; i++) { const x = pa[i] || 0, y = pb[i] || 0; if (x !== y) return x > y }
    return true
  }
  const connOnlyReady = pluginVer != null && verGte(pluginVer, '1.0.93')

  // (Logo upload / bio / socials editing was removed — those are managed in Brand Profile now.)

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    setUserId(user.id)
    // Published posts feed the Featured-posts pickers. Best-effort — an
    // empty list just means the dropdowns only offer "Automatic".
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: postRows } = await (supabase.from('blog_posts') as any)
        .select('title,wordpress_url')
        .eq('user_id', user.id)
        .eq('status', 'published')
        .not('wordpress_url', 'is', null)
        .order('published_at', { ascending: false, nullsFirst: false })
        .limit(200)
      setPubPosts(((postRows ?? []) as Array<{ title: string | null; wordpress_url: string | null }>)
        .filter(p => p.title && p.wordpress_url)
        .map(p => ({ title: p.title as string, url: p.wordpress_url as string })))
    } catch { /* non-fatal */ }
    // Newsletter master switch — mirrored into the Comments section so it can be
    // enabled right beside the comment toggle. Best-effort.
    try {
      const nlRes = await fetch('/api/newsletter/settings')
      if (nlRes.ok) {
        const nl = await nlRes.json()
        setNewsletterOn(nl?.settings?.enabled === true)
      }
    } catch { /* non-fatal — leave null, the row just won't prefill */ }
    // Pull the canonical logo URL from brand_profiles — that's the single source
    // of truth (set in Brand Profile). We only use blog_customizations.about
    // for blog-specific layout choices (the banner background color).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: brandRow } = await supabase
      .from('brand_profiles')
      .select('logo_url, author_name, headshot_url, youtube_channel_url')
      .eq('user_id', user.id)
      .single()
    const canonicalLogoUrl: string = brandRow?.logo_url ?? ''
    // Author block defaults pulled from Brand Profile (single source of truth
    // for who-you-are). User can override per-blog in the form below.
    const brandAuthorName: string = brandRow?.author_name ?? ''
    const brandHeadshot: string = brandRow?.headshot_url ?? ''
    const brandYouTube: string = brandRow?.youtube_channel_url ?? ''
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: row } = await supabase
      .from('integrations')
      .select('blog_customizations')
      .eq('user_id', user.id)
      .single()
    if (row?.blog_customizations) {
      // blog_customizations is a JSONB column (Postgrest types it Json). We
      // narrow at the read boundary because our /api/wordpress/customizations
      // writer is the single source of truth for the shape — Partial<>
      // because older rows can be missing newer fields, and `profile` is a
      // legacy sub-object the WP plugin used to emit alongside the canonical
      // ones (we still read it as a fallback for socials).
      const bc = row.blog_customizations as Partial<BlogCustomizations> & {
        profile?: {
          youtubeUrl?: string; instagramUrl?: string; facebookUrl?: string;
          pinterestUrl?: string; tiktokUrl?: string; twitterUrl?: string;
          threadsUrl?: string; contactEmail?: string;
        }
        about?: AboutData & { imageUrl?: string }
        footer?: FooterData & { bio?: string }
      }
      const profile = bc.profile ?? {}
      const socials: SocialLinks = {
        youtube:   bc.footer?.socials?.youtube   || profile.youtubeUrl   || '',
        instagram: bc.footer?.socials?.instagram || profile.instagramUrl || '',
        facebook:  bc.footer?.socials?.facebook  || profile.facebookUrl  || '',
        pinterest: bc.footer?.socials?.pinterest || profile.pinterestUrl || '',
        tiktok:    bc.footer?.socials?.tiktok    || profile.tiktokUrl    || '',
        twitter:   bc.footer?.socials?.twitter   || profile.twitterUrl   || '',
        threads:   bc.footer?.socials?.threads   || profile.threadsUrl   || '',
        contact:   bc.footer?.socials?.contact   || profile.contactEmail || '',
      }
      const about: AboutData = {
        bio:      bc.about?.bio ?? bc.footer?.bio ?? '',
        // Brand Profile is the source of truth for the logo. Fall back to any
        // value stored in blog_customizations only if brand_profiles is empty.
        logoUrl:  canonicalLogoUrl || bc.about?.logoUrl || bc.about?.imageUrl || '',
        headerBg: bc.about?.headerBg === 'white' ? 'white' : 'black',
      }
      // Author block — start from brand defaults, let blog overrides win
      // for each individual field. enabled defaults to true on first load
      // so the trust signal is on by default.
      const authorBlock: AuthorBlockData = {
        enabled:   typeof bc.authorBlock?.enabled === 'boolean' ? bc.authorBlock.enabled : true,
        name:      bc.authorBlock?.name      ?? brandAuthorName,
        tagline:   bc.authorBlock?.tagline   ?? '',
        photoUrl:  bc.authorBlock?.photoUrl  ?? brandHeadshot,
        linkUrl:   bc.authorBlock?.linkUrl   ?? brandYouTube,
        linkLabel: bc.authorBlock?.linkLabel ?? 'More about me',
      }
      // Mid-article newsletter — OFF by default; user opts in.
      const newsletterInline: NewsletterInlineData = {
        enabled:        typeof bc.newsletterInline?.enabled === 'boolean' ? bc.newsletterInline.enabled : false,
        afterParagraph: Math.max(1, Math.min(8, Number(bc.newsletterInline?.afterParagraph) || 3)),
        title:          bc.newsletterInline?.title    ?? emptyNewsletterInline.title,
        subtitle:       bc.newsletterInline?.subtitle ?? emptyNewsletterInline.subtitle,
        button:         bc.newsletterInline?.button   ?? emptyNewsletterInline.button,
      }
      setData({
        ...defaultCustomizations,
        ...bc,
        authorBlock,
        newsletterInline,
        // Dates default ON — only an explicit saved false turns them off.
        postMeta: {
          showDate: bc.postMeta?.showDate !== false,
          schemaIncludePrice: bc.postMeta?.schemaIncludePrice !== false,
        },
        // Always exactly 5 slots (hero + 4 strip), padded/truncated.
        featuredPosts: Array.from({ length: 5 }, (_, i) =>
          typeof bc.featuredPosts?.[i] === 'string' ? bc.featuredPosts[i] : ''),
        about,
        footer: { ...emptyFooter, ...(bc.footer ?? {}), socials },
        pickOfDay: { ...defaultPickOfDay, ...(bc.pickOfDay ?? {}) },
        headMetaTags: Array.isArray(bc.headMetaTags) ? bc.headMetaTags.filter((t: unknown): t is string => typeof t === 'string') : [],
        analytics: {
          gtmId: typeof bc.analytics?.gtmId === 'string' ? bc.analytics.gtmId : '',
          ga4Id: typeof bc.analytics?.ga4Id === 'string' ? bc.analytics.ga4Id : '',
        },
        brandCta: {
          enabled:       typeof bc.brandCta?.enabled === 'boolean' ? bc.brandCta.enabled : false,
          pillLabel:     bc.brandCta?.pillLabel ?? emptyBrandCta.pillLabel,
          headline:      bc.brandCta?.headline ?? emptyBrandCta.headline,
          intro:         bc.brandCta?.intro ?? '',
          mediaKitUrl:   bc.brandCta?.mediaKitUrl ?? '',
          mediaKitLabel: bc.brandCta?.mediaKitLabel ?? emptyBrandCta.mediaKitLabel,
          inbox:         typeof bc.brandCta?.inbox === 'boolean' ? bc.brandCta.inbox : true,
          directLink:    typeof bc.brandCta?.directLink === 'boolean' ? bc.brandCta.directLink : false,
        },
        layout: {
          // Both default ON — only an explicit saved false turns them off.
          stickyHeader: bc.layout?.stickyHeader !== false,
          aboutBio: bc.layout?.aboutBio !== false,
          showReadCount: bc.layout?.showReadCount === true, // opt-in
          showPerPostReadCount: bc.layout?.showPerPostReadCount === true, // opt-in
          readCountThreshold: typeof bc.layout?.readCountThreshold === 'number' && bc.layout.readCountThreshold >= 0 ? bc.layout.readCountThreshold : 100,
          blogReadCountThreshold: typeof bc.layout?.blogReadCountThreshold === 'number' && bc.layout.blogReadCountThreshold >= 0 ? bc.layout.blogReadCountThreshold : 100,
          enableComments: bc.layout?.enableComments === true, // opt-in
          connectionOnly: bc.layout?.connectionOnly === true, // opt-in
        },
      })
    }
    setLoading(false)
  }, [supabase])

  useEffect(() => { load() }, [load])

  async function purgeCache() {
    setPurging(true)
    try {
      const res = await fetch('/api/wordpress/purge-cache', { method: 'POST' })
      const json = await res.json()
      if (json.error) { toast.error(json.error); return }
      setPurged(true)
      toast.success('Cache purged across your site.')
      setTimeout(() => setPurged(false), 3000)
    } finally { setPurging(false) }
  }

  async function save() {
    setSaving(true)
    setWpPushError(null)
    try {
      // Themes (BlogLookPicker) saves blogLook on its own; the copy loaded
      // with this page is left out, so this Save never undoes a theme picked since.
      const body: Record<string, unknown> = { ...data }
      delete body.blogLook
      delete body.blogLookColors
      const res = await fetch('/api/wordpress/customizations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || json.error) { toast.error(json.error || `Save failed (${res.status})`); return }
      if (json.wordpress === 'failed') {
        const msg = json.wordpressError || 'WordPress push failed. Check your credentials in Site & Integrations.'
        setWpPushError(msg)
        toast.error(msg)
      } else {
        // Auto-purge cache so changes appear immediately on the live blog.
        fetch('/api/wordpress/purge-cache', { method: 'POST' }).catch(() => {})
        // Rebuild the live About page to match the bio-on-About toggle (drops or
        // restores the headshot + bio). Best-effort; never blocks the save.
        fetch('/api/wordpress/regenerate-about', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ showBio: data.layout.aboutBio }),
        }).catch(() => {})
        toast.success('Saved: pushed to your blog.')
      }
      setSaved(true); setTimeout(() => setSaved(false), 3000)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed')
    } finally { setSaving(false) }
  }

  function updateAuthorBlock(patch: Partial<AuthorBlockData>) {
    setData(d => ({ ...d, authorBlock: { ...d.authorBlock, ...patch } }))
  }
  function updateNewsletterInline(patch: Partial<NewsletterInlineData>) {
    setData(d => ({ ...d, newsletterInline: { ...d.newsletterInline, ...patch } }))
  }
  function updateAbout(patch: Partial<AboutData>) {
    setData(d => ({ ...d, about: { ...d.about, ...patch } }))
  }

  function updatePickOfDay(patch: Partial<PickOfDayConfig>) {
    setData(d => ({ ...d, pickOfDay: { ...d.pickOfDay, ...patch } }))
  }

  function updateFooter(patch: Partial<FooterData>) { setData(d => ({ ...d, footer: { ...d.footer, ...patch } })) }
  function addCustomLink() {
    updateFooter({ links: [...data.footer.links, { id: crypto.randomUUID(), label: '', url: '' }] })
  }
  function updateCustomLink(id: string, patch: Partial<CustomLink>) {
    updateFooter({ links: data.footer.links.map(l => l.id === id ? { ...l, ...patch } : l) })
  }
  function deleteCustomLink(id: string) {
    updateFooter({ links: data.footer.links.filter(l => l.id !== id) })
  }

  if (loading) {
    return (
      <>
        <PageHero title="Blog design" subtitle="Edit the bits of your site that Brand Profile does not cover: featured posts, Pick of the Day, the reviewer box, footer links and tracking." />
        <div className="flex items-center gap-2 text-sm text-[var(--text-3)] py-8">
          <Loader2 size={16} className="animate-spin" /> Loading…
        </div>
      </>
    )
  }

  return (
    <>
      <PageHero
        guide={<CustomizeGuide />}
        title="Blog design"
        subtitle={<>Edit the bits of your site that Brand Profile does not cover: featured posts, Pick of the Day, the reviewer box, footer links and tracking.<span className="block mt-1 text-[12px]">Formerly Customize Blog.</span></>}
        actions={
          <div data-tour="cz-save" className="flex items-center gap-2">
            <button onClick={purgeCache} disabled={purging || saving} className="btn-secondary flex items-center gap-2"
              title="Clear cache so your latest changes appear immediately">
              {purging ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              {purged ? 'Cleared!' : purging ? 'Clearing…' : 'Clear Cache'}
            </button>
            <button onClick={save} disabled={saving} className="btn-primary flex items-center gap-2">
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {saved ? 'Saved!' : saving ? 'Saving…' : 'Save & Push to Blog'}
            </button>
          </div>
        }
      />

      {wpPushError && (
        <div className="max-w-2xl mb-2 rounded-xl border border-[#ff9500]/30 bg-[#ff9500]/5 px-4 py-3 flex items-start gap-3">
          <AlertCircle size={15} className="text-[#ff9500] flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-0.5">Saved to dashboard, but WordPress push failed</p>
            <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0]">{wpPushError}</p>
            <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0] mt-1">Check your WordPress credentials in <a href="/setup?tab=integrations" className="text-[#7C3AED] hover:underline">Site & Integrations</a>, then save again.</p>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-6 max-w-2xl">

        {/* Connection only — the master "leave my design alone" switch. Pinned to
            the very top in an accent card so a creator who only wants MVP's
            posting/connection (not the blog restyle) can't miss it. */}
        <div data-tour="cz-connection-only" className="rounded-2xl border-2 p-5" style={{ borderColor: 'var(--accent)', background: 'linear-gradient(160deg, rgb(var(--brand-rgb) / 0.10), rgb(var(--brand-rgb) / 0.02))' }}>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="w-6 h-6 rounded-lg grid place-items-center flex-shrink-0 text-white" style={{ background: 'var(--accent)' }}><Sparkles size={13} /></span>
                <h2 className="text-[15px] font-bold text-[var(--text)]">Connection only (keep my blog design)</h2>
              </div>
              <p className="text-xs text-[var(--text-3)] leading-relaxed">
                Turn this on to use MVP&rsquo;s posting and connection features <b>without changing your blog&rsquo;s design</b>. No homepage &ldquo;Recently Updated&rdquo; strip, no in-content review blocks, and your theme&rsquo;s own homepage and post layout are left exactly as they are.
              </p>
            </div>
            <button
              onClick={() => setData(d => ({ ...d, layout: { ...d.layout, connectionOnly: !d.layout.connectionOnly } }))}
              className="flex-shrink-0 text-[var(--text-3)]"
              aria-label="Toggle connection only"
            >
              {data.layout.connectionOnly
                ? <ToggleRight size={34} className="text-[#7C3AED]" />
                : <ToggleLeft size={34} />}
            </button>
          </div>
          {data.layout.connectionOnly && (
            <p className="text-[11px] mt-3 font-medium" style={{ color: 'var(--accent)' }}>
              On: MVP is connected and posting, but making no changes to your blog layout.
            </p>
          )}
          {/* Point the creator to the one possible WordPress step (a plugin
              update), or reassure them there's nothing to do. */}
          {connOnlyReady ? (
            <p className="text-[11px] mt-2 flex items-center gap-1" style={{ color: '#16a34a' }}>
              <Check size={12} /> Nothing to do on WordPress: your MVP plugin already supports this.
            </p>
          ) : pluginVer !== undefined ? (
            <p className="text-[11px] mt-2" style={{ color: 'var(--text-3)' }}>
              One quick WordPress step: update the MVP Affiliate plugin to <b>1.0.93</b> on your site&rsquo;s Plugins page (one click, WordPress often does it automatically). Until then this switch won&rsquo;t take effect. Nothing else on WordPress needs changing.
            </p>
          ) : null}
        </div>

        {/* THEMES: one-click looks for the whole blog (lib/blog-looks), for every member (Seb, 2026-12-07: "launch it public"). */}
        {!loading && (
          <BlogLookPicker
            initialLook={asBlogLook((data as unknown as Record<string, unknown>).blogLook)}
            initialColors={asBlogLookColors((data as unknown as Record<string, unknown>).blogLookColors)}
            themeVersion={themeVer}
            themeActive={themeActive}
            siteUrl={siteUrl}
            samplePostUrl={pubPosts[0]?.url ?? null}
          />
        )}

        {/* Cross-link banner */}
        <div className="rounded-xl border border-blue-200 dark:border-blue-500/30 bg-blue-50/50 dark:bg-blue-500/5 px-4 py-3 flex items-start gap-3">
          <Sparkles size={16} className="text-[#7C3AED] flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-0.5">Brand stuff lives in Brand Profile</p>
            <p className="text-xs text-[#6e6e73] dark:text-[#ebebf0]">
              Your logo, header banner, bio, social links, brand name, tagline, fonts, and colors are all managed in <a href="/brand" className="text-[#7C3AED] hover:underline font-medium">Brand Profile</a>. This page is for blog-specific layout: sidebar/in-content ads, Pick of the Day, and custom footer links.
            </p>
          </div>
        </div>

        {/* Logo Banner section removed from the UI — the live header is now
            driven by Brand Profile's Header Banner image (full-width wide
            asset). headerBg + logo fallback still persisted in
            data.about for backwards compat with users who haven't
            uploaded a header banner yet. */}

        {/* Reviewer Trust Block — author byline at top of every post */}
        <Section
          title="Reviewer Trust Block"
          description={`Shown at the top of every blog post, right under the headline. Tells Google + AI Overviews who's actually behind the review (E-E-A-T signal, big ranking lift), and tells readers "this is a real human" so they don't bounce. Defaults pull from your Brand Profile; override here per blog if you want.`}
        >
          <div data-tour="cz-trust" className="flex flex-col gap-4">
            <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-2)]">
              <div>
                <p className="text-sm font-medium text-[var(--text)]">Show on every post</p>
                <p className="text-xs text-[var(--text-3)]">Turn the trust block on or off site-wide.</p>
              </div>
              <button
                onClick={() => updateAuthorBlock({ enabled: !data.authorBlock.enabled })}
                className="text-[var(--text-3)]"
                aria-label="Toggle Reviewer Trust Block"
              >
                {data.authorBlock.enabled
                  ? <ToggleRight size={28} className="text-[#7C3AED]" />
                  : <ToggleLeft size={28} />}
              </button>
            </div>

            {data.authorBlock.enabled && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-2)] mb-1.5">Reviewer name</label>
                  <input
                    type="text"
                    value={data.authorBlock.name}
                    onChange={e => updateAuthorBlock({ name: e.target.value })}
                    placeholder="e.g. Seb & Michelle"
                    className="input-field w-full"
                  />
                  <p className="text-[11px] text-[var(--text-3)] mt-1">Defaults to Brand Profile → Author name.</p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-2)] mb-1.5">Credibility tagline</label>
                  <textarea
                    value={data.authorBlock.tagline}
                    onChange={e => updateAuthorBlock({ tagline: e.target.value })}
                    placeholder={'1-2 sentences proving you\'re the real deal.\n\ne.g. "I\'ve personally tested 200+ Amazon products on camera since 2024. Every review here is based on hands-on use, not paid placements."'}
                    rows={3}
                    maxLength={300}
                    className="input-field w-full resize-y"
                  />
                  <p className="text-[11px] text-[var(--text-3)] mt-1">The single most important field. Concrete numbers + how long you've been doing this beats vague "passionate about reviews" claims. {data.authorBlock.tagline.length}/300</p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-2)] mb-1.5">Photo URL</label>
                  <input
                    type="url"
                    value={data.authorBlock.photoUrl}
                    onChange={e => updateAuthorBlock({ photoUrl: e.target.value })}
                    placeholder="https://…/your-headshot.jpg"
                    className="input-field w-full"
                  />
                  <p className="text-[11px] text-[var(--text-3)] mt-1">Defaults to Brand Profile → Headshot. Use a real photo (face visible): animated avatars hurt trust signals.</p>
                  {data.authorBlock.photoUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={data.authorBlock.photoUrl} alt="Reviewer headshot preview" className="mt-2 rounded-full object-cover border border-[var(--border-2)]" style={{ width: 56, height: 56 }} />
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-2)] mb-1.5">Link URL <span className="text-[var(--text-3)] font-normal">(optional)</span></label>
                    <input
                      type="url"
                      value={data.authorBlock.linkUrl}
                      onChange={e => updateAuthorBlock({ linkUrl: e.target.value })}
                      placeholder="https://youtube.com/@you"
                      className="input-field w-full"
                    />
                    <p className="text-[11px] text-[var(--text-3)] mt-1">Where the "More about me" link goes: YouTube channel, About page, etc.</p>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-2)] mb-1.5">Link label</label>
                    <input
                      type="text"
                      value={data.authorBlock.linkLabel}
                      onChange={e => updateAuthorBlock({ linkLabel: e.target.value })}
                      placeholder="More about me"
                      maxLength={40}
                      className="input-field w-full"
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        </Section>

        {/* Post dates */}
        <Section
          title="Post dates"
          description="Show or hide the date on your posts: the byline date on articles and cards, “Updated” stamps, and the homepage date column. Hiding dates keeps reviews looking evergreen; search engines still see the real dates in your page data either way."
        >
          <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-2)]">
            <div>
              <p className="text-sm font-medium text-[var(--text)]">Show post dates</p>
              <p className="text-xs text-[var(--text-3)]">Site-wide. Turn off to remove visible dates everywhere on the blog.</p>
            </div>
            <button
              onClick={() => setData(d => ({ ...d, postMeta: { ...d.postMeta, showDate: !d.postMeta.showDate } }))}
              className="text-[var(--text-3)]"
              aria-label="Toggle post dates"
            >
              {data.postMeta.showDate
                ? <ToggleRight size={28} className="text-[#7C3AED]" />
                : <ToggleLeft size={28} />}
            </button>
          </div>
        </Section>

        {/* Sticky header */}
        <Section
          title="Sticky header"
          description="Keep the top menu pinned as readers scroll, or let it scroll away with the page. Turn this off if your menu feels like it's taking up too much of the screen."
        >
          <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-2)]">
            <div>
              <p className="text-sm font-medium text-[var(--text)]">Pin the header to the top</p>
              <p className="text-xs text-[var(--text-3)]">On = the header stays visible while scrolling. Off = a normal header that scrolls away.</p>
            </div>
            <button
              onClick={() => setData(d => ({ ...d, layout: { ...d.layout, stickyHeader: !d.layout.stickyHeader } }))}
              className="text-[var(--text-3)]"
              aria-label="Toggle sticky header"
            >
              {data.layout.stickyHeader
                ? <ToggleRight size={28} className="text-[#7C3AED]" />
                : <ToggleLeft size={28} />}
            </button>
          </div>
        </Section>

        {/* Read counter */}
        <Section
          title="Read counter"
          description="Show real read counts as social proof: a per-post number in each post’s byline (right after the read time), a blog-wide badge on your main blog, or both. Each appears only after it passes the threshold you set, so a brand-new post or blog never shows a low number. Both off by default."
        >
          {/* Per-post byline counter */}
          <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-2)]">
            <div>
              <p className="text-sm font-medium text-[var(--text)]">Show a read count on each post</p>
              <p className="text-xs text-[var(--text-3)]">A subtle “1,240 reads” chip in the byline, right after the read time. Different on every post. Hidden until that post passes the threshold below.</p>
            </div>
            <button
              onClick={() => setData(d => ({ ...d, layout: { ...d.layout, showPerPostReadCount: !d.layout.showPerPostReadCount } }))}
              className="text-[var(--text-3)]"
              aria-label="Toggle per-post read counter"
            >
              {data.layout.showPerPostReadCount
                ? <ToggleRight size={28} className="text-[#7C3AED]" />
                : <ToggleLeft size={28} />}
            </button>
          </div>
          {data.layout.showPerPostReadCount && (
            <div className="flex items-center justify-between p-3 mt-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-2)]">
              <div>
                <p className="text-sm font-medium text-[var(--text)]">On a post, show it after</p>
                <p className="text-xs text-[var(--text-3)]">Reads that single post must pass before its byline chip appears. Set 0 to always show it.</p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  value={data.layout.readCountThreshold}
                  onChange={e => setData(d => ({ ...d, layout: { ...d.layout, readCountThreshold: Math.max(0, parseInt(e.target.value || '0', 10) || 0) } }))}
                  className="w-24 px-3 py-2 rounded-lg text-sm bg-[var(--surface)] border border-[var(--border-2)] text-[var(--text)] outline-none focus:border-[#7C3AED]"
                />
                <span className="text-xs text-[var(--text-3)]">reads</span>
              </div>
            </div>
          )}

          {/* Aggregate blog-wide badge */}
          <div className="flex items-center justify-between p-3 mt-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-2)]">
            <div>
              <p className="text-sm font-medium text-[var(--text)]">Show a read count on your main blog</p>
              <p className="text-xs text-[var(--text-3)]">A subtle, modern badge (e.g. “1.2k reads across the blog”). Hidden until your total passes the threshold below.</p>
            </div>
            <button
              onClick={() => setData(d => ({ ...d, layout: { ...d.layout, showReadCount: !d.layout.showReadCount } }))}
              className="text-[var(--text-3)]"
              aria-label="Toggle read counter"
            >
              {data.layout.showReadCount
                ? <ToggleRight size={28} className="text-[#7C3AED]" />
                : <ToggleLeft size={28} />}
            </button>
          </div>
          {data.layout.showReadCount && (
            <>
              <div className="flex items-center justify-between p-3 mt-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-2)]">
                <div>
                  <p className="text-sm font-medium text-[var(--text)]">On the main blog, show it after</p>
                  <p className="text-xs text-[var(--text-3)]">Total reads across every post before the “N reads across the blog” badge appears. Set 0 to always show it.</p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    value={data.layout.blogReadCountThreshold}
                    onChange={e => setData(d => ({ ...d, layout: { ...d.layout, blogReadCountThreshold: Math.max(0, parseInt(e.target.value || '0', 10) || 0) } }))}
                    className="w-24 px-3 py-2 rounded-lg text-sm bg-[var(--surface)] border border-[var(--border-2)] text-[var(--text)] outline-none focus:border-[#7C3AED]"
                  />
                  <span className="text-xs text-[var(--text-3)]">reads</span>
                </div>
              </div>
            </>
          )}
        </Section>

        {/* Comments */}
        <Section
          title="Comments"
          description="Let readers comment on each post. WordPress handles spam and abuse: email is required, first-time comments are held for you to approve, and Akismet (if you activate it) filters the rest. Off by default."
        >
          <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-2)]">
            <div>
              <p className="text-sm font-medium text-[var(--text)]">Allow comments on posts</p>
              <p className="text-xs text-[var(--text-3)]">Adds a comment section under each post. Turning this off hides it everywhere, nothing is deleted.</p>
            </div>
            <button
              onClick={() => setData(d => ({ ...d, layout: { ...d.layout, enableComments: !d.layout.enableComments } }))}
              className="text-[var(--text-3)]"
              aria-label="Toggle comments"
            >
              {data.layout.enableComments
                ? <ToggleRight size={28} className="text-[#7C3AED]" />
                : <ToggleLeft size={28} />}
            </button>
          </div>
          {showNewsletter && data.layout.enableComments && (
            <label className="flex items-start gap-3 p-3 mt-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border-2)] cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[#7C3AED] cursor-pointer"
                checked={newsletterOn === true}
                disabled={newsletterOn === null || newsletterSaving}
                onChange={async e => {
                  const next = e.target.checked
                  setNewsletterSaving(true)
                  const prev = newsletterOn
                  setNewsletterOn(next) // optimistic
                  try {
                    const res = await fetch('/api/newsletter/settings', {
                      method: 'PUT',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ enabled: next }),
                    })
                    if (!res.ok) throw new Error('failed')
                  } catch {
                    setNewsletterOn(prev) // revert on failure
                  } finally {
                    setNewsletterSaving(false)
                  }
                }}
              />
              <span>
                <span className="block text-sm font-medium text-[var(--text)]">
                  Also turn on the newsletter to keep these emails
                  {newsletterSaving && <span className="ml-2 text-xs text-[var(--text-3)]">saving…</span>}
                </span>
                <span className="block text-xs text-[var(--text-3)] mt-0.5">
                  Adds an opt-in checkbox to the comment form. Commenters who tick it get a confirmation email and land in your Subscribers list. You email them the best product reviews just a few times a month, never every post. Their email is never published with the comment.
                </span>
              </span>
            </label>
          )}
        </Section>

        {/* About page bio */}
        <Section
          title="Bio on the About page"
          description="Your bio and photo already show in the footer on every page. Turn this off to drop them from the About page too, so they aren't duplicated. Saving updates your live About page."
        >
          <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-2)]">
            <div>
              <p className="text-sm font-medium text-[var(--text)]">Show bio &amp; photo on the About page</p>
              <p className="text-xs text-[var(--text-3)]">Off = they appear only in the footer. The About page keeps its heading, socials and contact.</p>
            </div>
            <button
              onClick={() => setData(d => ({ ...d, layout: { ...d.layout, aboutBio: !d.layout.aboutBio } }))}
              className="text-[var(--text-3)]"
              aria-label="Toggle bio on About page"
            >
              {data.layout.aboutBio
                ? <ToggleRight size={28} className="text-[#7C3AED]" />
                : <ToggleLeft size={28} />}
            </button>
          </div>
        </Section>

        {/* Product price in schema: removed. Amazon allows a price on a page only
            from its own API with a time stamp, and this one was read off
            amazon.com and refreshed by hand, so it is never included now. */}
        <Section
          title="Product price in schema"
          description="MVP no longer puts a price in your posts' structured data. Amazon only allows a price that comes from its own API with a time stamp, and a price copied from the product page breaks that rule the moment it changes. Your posts still carry the product, its availability and where to buy it."
        >
          <p className="text-xs text-[var(--text-3)]">Nothing to set here.</p>
        </Section>

        {/* Mid-article newsletter form */}
        {showNewsletter && <Section
          title="Mid-article newsletter form"
          description="Capture emails mid-read while attention is highest. Inserts an inline subscribe form after the Nth paragraph of every single review post. Best converting placement for affiliate sites, typically 1-3% of readers vs <0.5% sidebar-only."
        >
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-2)]">
              <div>
                <p className="text-sm font-medium text-[var(--text)]">Show on every post</p>
                <p className="text-xs text-[var(--text-3)]">Site-wide toggle. Uses your existing MVP newsletter list: same signups as the sidebar form.</p>
              </div>
              <button
                onClick={() => updateNewsletterInline({ enabled: !data.newsletterInline.enabled })}
                className="text-[var(--text-3)]"
                aria-label="Toggle mid-article newsletter form"
              >
                {data.newsletterInline.enabled
                  ? <ToggleRight size={28} className="text-[#7C3AED]" />
                  : <ToggleLeft size={28} />}
              </button>
            </div>

            {data.newsletterInline.enabled && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-2)] mb-1.5">Show after paragraph</label>
                  <select
                    value={data.newsletterInline.afterParagraph}
                    onChange={e => updateNewsletterInline({ afterParagraph: Number(e.target.value) })}
                    className="input-field w-40"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8].map(n => (
                      <option key={n} value={n}>After paragraph {n}</option>
                    ))}
                  </select>
                  <p className="text-[11px] text-[var(--text-3)] mt-1">3-4 is the sweet spot: past the hook, before the reader bounces. If the post has fewer paragraphs than this, the form appends at the end so it still has a shot.</p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-2)] mb-1.5">Headline</label>
                  <input
                    type="text"
                    value={data.newsletterInline.title}
                    onChange={e => updateNewsletterInline({ title: e.target.value })}
                    maxLength={120}
                    className="input-field w-full"
                  />
                  <p className="text-[11px] text-[var(--text-3)] mt-1">Curiosity-driven beats generic. "Get the next review in your inbox" converts about half as well as "The 5 best Amazon finds I tested this month".</p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-2)] mb-1.5">Subtitle</label>
                  <textarea
                    value={data.newsletterInline.subtitle}
                    onChange={e => updateNewsletterInline({ subtitle: e.target.value })}
                    maxLength={300}
                    rows={2}
                    className="input-field w-full resize-y"
                  />
                  <p className="text-[11px] text-[var(--text-3)] mt-1">One short sentence. Include the "no spam" reassurance. It lifts opt-ins.</p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-2)] mb-1.5">Button label</label>
                  <input
                    type="text"
                    value={data.newsletterInline.button}
                    onChange={e => updateNewsletterInline({ button: e.target.value })}
                    maxLength={40}
                    className="input-field w-44"
                  />
                </div>
              </>
            )}
          </div>
        </Section>}

        {/* "Work with brands" banner settings moved to the Brand Inquiries page
            (Collaborate → Brand Inquiries), co-located with the inbox they feed.
            brandCta is still loaded into `data` and saved here so a Customize
            save never wipes it — but it's edited over there now. */}

        {/* Pick of the Day */}
        <Section
          title="Pick of the Day"
          description="A featured post that rotates automatically every 24 hours. Shows in the sidebar, the homepage, or both. Picked randomly from all published posts: same pick all day for every visitor, different pick each day."
        >
          <div data-tour="cz-pick" className="flex flex-col gap-4">
            <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border-2)]">
              <div>
                <p className="text-sm font-medium text-[var(--text)]">Enable Pick of the Day</p>
                <p className="text-xs text-[var(--text-3)]">Turn the whole feature on or off site-wide.</p>
              </div>
              <button
                onClick={() => updatePickOfDay({ enabled: !data.pickOfDay.enabled })}
                className="text-[var(--text-3)]"
                aria-label="Toggle Pick of the Day"
              >
                {data.pickOfDay.enabled
                  ? <ToggleRight size={28} className="text-[#7C3AED]" />
                  : <ToggleLeft size={28} />}
              </button>
            </div>

            {data.pickOfDay.enabled && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-2)] mb-1.5">Label shown above the pick</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={data.pickOfDay.label}
                      onChange={e => updatePickOfDay({ label: e.target.value })}
                      maxLength={40}
                      className="input-field flex-1 text-sm"
                      placeholder="Our Pick of the Day"
                    />
                    <div className="flex gap-1">
                      {['Our Pick of the Day', "Editor's Choice", 'Best Value', 'Today\'s Pick'].map(preset => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => updatePickOfDay({ label: preset })}
                          className="px-2 py-1 text-[10px] rounded-md border border-[var(--border-2)] text-[var(--text-3)] hover:text-[#7C3AED] hover:border-[#7C3AED]/40 transition-colors whitespace-nowrap"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="flex items-center gap-2 p-3 rounded-xl border border-[var(--border-2)] cursor-pointer hover:border-[#7C3AED]/40 transition-colors">
                    <input
                      type="checkbox"
                      checked={data.pickOfDay.showOnSidebar}
                      onChange={e => updatePickOfDay({ showOnSidebar: e.target.checked })}
                      className="w-4 h-4 accent-[#7C3AED]"
                    />
                    <div>
                      <p className="text-sm font-medium text-[var(--text)]">Show in sidebar</p>
                      <p className="text-xs text-[var(--text-3)]">On every single post page.</p>
                    </div>
                  </label>
                  <label className="flex items-center gap-2 p-3 rounded-xl border border-[var(--border-2)] cursor-pointer hover:border-[#7C3AED]/40 transition-colors">
                    <input
                      type="checkbox"
                      checked={data.pickOfDay.showOnHomepage}
                      onChange={e => updatePickOfDay({ showOnHomepage: e.target.checked })}
                      className="w-4 h-4 accent-[#7C3AED]"
                    />
                    <div>
                      <p className="text-sm font-medium text-[var(--text)]">Show on homepage</p>
                      <p className="text-xs text-[var(--text-3)]">As a dedicated section.</p>
                    </div>
                  </label>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-2)] mb-1.5">Rotation</label>
                  <div className="flex rounded-lg border border-[var(--border-2)] overflow-hidden w-fit">
                    {([
                      { key: '12h',    label: 'Every 12 hours' },
                      { key: '24h',    label: 'Every 24 hours' },
                      { key: 'pinned', label: 'Pin a specific post' },
                    ] as const).map(opt => {
                      const active = data.pickOfDay.rotation === opt.key
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => updatePickOfDay({ rotation: opt.key })}
                          className={`px-4 py-1.5 text-xs font-medium transition-colors ${active ? 'bg-[#7C3AED] text-white' : 'text-[var(--text-3)] hover:text-[var(--text)] bg-[var(--surface-2)]'}`}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                  <p className="text-[11px] text-[var(--text-3)] mt-1">
                    {data.pickOfDay.rotation === '12h' && 'A new pick at midnight and noon (server time). Same pick for every visitor in each window.'}
                    {data.pickOfDay.rotation === '24h' && 'A new pick at midnight (server time). Same pick all day for every visitor.'}
                    {data.pickOfDay.rotation === 'pinned' && 'Locked to the post you choose below: no rotation.'}
                  </p>
                </div>

                {data.pickOfDay.rotation === 'pinned' && (
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-2)] mb-1.5">Post URL to pin</label>
                    <input
                      type="url"
                      value={data.pickOfDay.pinnedPostId}
                      onChange={e => updatePickOfDay({ pinnedPostId: e.target.value })}
                      placeholder="https://yourdomain.com/your-review-post-slug/"
                      className="input-field text-sm"
                    />
                    <p className="text-[11px] text-[var(--text-3)] mt-1">Paste the full URL of the post you want to feature. Open your blog, click the post you want, copy the URL from your browser&apos;s address bar.</p>
                  </div>
                )}
              </>
            )}
          </div>
        </Section>

        {/* Featured posts (Editor's Picks curation) */}
        <Section
          title="Featured posts (Editor's Picks)"
          description="Hand-pick what leads your homepage. Slot 1 is the big Editor's Pick hero; slots 2 to 5 fill the Editor's Picks row. Anything left on Automatic shows your newest post. Pin your best reviews so a fresh batch of posts can never bump them off the top."
        >
          <div data-tour="cz-featured" className="flex flex-col gap-3">
            {data.featuredPosts.map((url, i) => (
              <div key={i}>
                <label className="block text-xs font-medium text-[var(--text-2)] mb-1.5">
                  {i === 0 ? 'Hero: the big Editor’s Pick' : `Editor’s Picks row · card ${i}`}
                </label>
                <select
                  value={url}
                  onChange={e => setData(d => {
                    const fp = [...d.featuredPosts]; fp[i] = e.target.value
                    return { ...d, featuredPosts: fp }
                  })}
                  className="input-field text-sm"
                >
                  <option value="">Automatic: latest post</option>
                  {/* Keep a saved URL selectable even if it fell out of the
                      200-post dropdown window (or the post was unpublished). */}
                  {url && !pubPosts.some(p => p.url === url) && (
                    <option value={url}>(current) {url}</option>
                  )}
                  {pubPosts.map(p => (
                    <option key={p.url} value={p.url}>{p.title}</option>
                  ))}
                </select>
              </div>
            ))}
            <p className="text-[11px] text-[var(--text-3)]">
              Pinned posts never show twice on the homepage: every other section skips them automatically. Save, then refresh your blog to see the new lineup.
            </p>
          </div>
        </Section>

        {/* Ad features (Sidebar Banners, Homepage Banner Strip, In-Content
            Banners, Google AdSense) moved to the dedicated Ads page
            (/ads, Set Up → Ads) on 2026-06-29. */}

        {/* Custom footer links */}
        <Section
          title="Custom Links"
          description="Extra links shown in the page footer alongside your social icons."
        >
          <div className="flex flex-col gap-2">
            {data.footer.links.map(link => (
              <div key={link.id} className="flex items-center gap-2">
                <input type="text" value={link.label} onChange={e => updateCustomLink(link.id, { label: e.target.value })}
                  placeholder="Label" className="input-field w-32" />
                <input type="url" value={link.url} onChange={e => updateCustomLink(link.id, { url: e.target.value })}
                  placeholder="https://…" className="input-field flex-1" />
                <button onClick={() => deleteCustomLink(link.id)} className="text-[var(--text-3)] hover:text-[#ff3b30]">
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
            <button onClick={addCustomLink}
              className="flex items-center gap-2 px-4 py-3 rounded-xl border-2 border-dashed border-[var(--border-2)] text-sm text-[var(--text-3)] hover:border-[#7C3AED] hover:text-[#7C3AED] transition-colors">
              <Plus size={15} /> Add link
            </button>
          </div>
        </Section>

        {/* Site verification / head meta tags */}
        <Section
          title="Site Verification & Meta Tags"
          description="Prove you own this site so outside services unlock their tools for you: Google Search Console (see your search traffic + get pages indexed), Pinterest (Rich Pins), Bing Webmaster, Facebook, and affiliate networks like Impact. Each gives you a short verification <meta> tag; paste it here and MVP drops it into every page's <head>, so the check passes without you ever editing WordPress."
        >
          <div className="flex flex-col gap-2">
            {/* Plain-language how-to so non-technical creators aren't left guessing
                what a "verification meta tag" is or where to get one. */}
            <div className="rounded-xl border border-[var(--border-2)] bg-[var(--surface-2)] px-4 py-3 text-xs text-[var(--text-2)] leading-relaxed">
              <p className="font-semibold text-[var(--text)] mb-1.5">How to use it</p>
              <ol className="list-decimal pl-4 space-y-1">
                <li>On the service (e.g. <strong>Google Search Console → add your site → choose &ldquo;HTML tag&rdquo;</strong>), copy the whole line it gives you. It looks like <code className="bg-[var(--surface)] px-1 rounded">&lt;meta name=&quot;…&quot; content=&quot;…&quot;&gt;</code>.</li>
                <li>Click <strong>Add meta tag</strong> below, paste one full tag per box, then hit <strong>Save changes</strong> at the top.</li>
                <li>Go back to that service and click its <strong>Verify</strong> button: it&rsquo;ll now find the tag on your live site. It stays on every page, so verification keeps passing.</li>
              </ol>
            </div>
            {data.headMetaTags.map((tag, i) => (
              <div key={i} className="flex items-start gap-2">
                <textarea
                  value={tag}
                  onChange={e => setData(d => {
                    const next = [...d.headMetaTags]
                    next[i] = e.target.value
                    return { ...d, headMetaTags: next }
                  })}
                  rows={2}
                  placeholder={'<meta name="google-site-verification" content="…" />'}
                  className="input-field flex-1 font-mono text-xs resize-none leading-relaxed"
                  spellCheck={false}
                />
                <button
                  onClick={() => setData(d => ({ ...d, headMetaTags: d.headMetaTags.filter((_, idx) => idx !== i) }))}
                  className="text-[var(--text-3)] hover:text-[#ff3b30] mt-2"
                  title="Remove"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
            <button
              onClick={() => setData(d => ({ ...d, headMetaTags: [...d.headMetaTags, ''] }))}
              className="flex items-center gap-2 px-4 py-3 rounded-xl border-2 border-dashed border-[var(--border-2)] text-sm text-[var(--text-3)] hover:border-[#7C3AED] hover:text-[#7C3AED] transition-colors"
            >
              <Plus size={15} /> Add meta tag
            </button>
            <p className="text-xs text-[var(--text-3)] leading-relaxed mt-1">
              Only <code className="bg-[var(--surface-2)] px-1 rounded">&lt;meta&gt;</code> tags are allowed: anything else (scripts, styles, arbitrary HTML) is stripped server-side for security. Changes
              go live on your next save.
            </p>
          </div>
        </Section>

        <Section
          title="Analytics & Tracking"
          description="See your blog traffic in Google Analytics. Most people only need the simple GA4 path below. Paste one ID and you're done. No code to copy anywhere."
        >
          <div data-tour="cz-analytics" className="flex flex-col gap-6">

            {/* ── Easy path: GA4 Measurement ID (injects gtag.js directly) ── */}
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium text-[var(--text)] flex items-center gap-2">
                Google Analytics 4: Measurement ID
                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[#34c759]/15 text-[#1c7a35]">Recommended</span>
              </label>
              <input
                type="text"
                value={data.analytics.ga4Id}
                onChange={e => setData(d => ({ ...d, analytics: { ...d.analytics, ga4Id: e.target.value.trim().toUpperCase() } }))}
                placeholder="G-XXXXXXXXXX"
                spellCheck={false}
                className="w-full max-w-xs px-3 py-2 rounded-lg border border-[var(--border-2)] bg-[var(--surface)] text-sm font-mono focus:outline-none focus:border-[#7C3AED]"
              />
              {data.analytics.ga4Id && !/^G-[A-Z0-9]{4,12}$/.test(data.analytics.ga4Id) && (
                <p className="text-xs text-[#ff9500]">⚠ That doesn&apos;t look like a GA4 Measurement ID. It should be <code>G-</code> followed by letters/numbers (e.g. <code>G-ABC123XYZ</code>). A <code>GTM-</code> ID goes in the box below instead. It won&apos;t inject until the format is valid.</p>
              )}

              <details className="mt-1 rounded-lg border border-[var(--border-2)] bg-[var(--surface-2)] p-3 text-xs text-[var(--text-2)] leading-relaxed">
                <summary className="cursor-pointer font-medium text-[var(--text)] select-none">How do I find my GA4 Measurement ID? (step by step)</summary>
                <ol className="list-decimal ml-4 mt-3 flex flex-col gap-2">
                  <li>Go to <a href="https://analytics.google.com" target="_blank" rel="noopener noreferrer" className="text-[#7C3AED] hover:underline">analytics.google.com</a> and sign in with the Google account you want to own your stats.</li>
                  <li><b>First time using Analytics?</b> Click <b>Start measuring</b>, then create an <b>Account</b> (your name or brand) and a <b>Property</b> (your blog): set your country, currency, and time zone.</li>
                  <li>When it asks what you want to measure, choose <b>Web</b>. Enter your blog&apos;s full URL (e.g. <code>https://yourblog.com</code>) and a stream name, then click <b>Create stream</b>.</li>
                  <li>You&apos;ll land on <b>Web stream details</b>. Your <b>Measurement ID</b> is at the top right. It looks like <code>G-XXXXXXXXXX</code>. Copy it.</li>
                  <li><b>Already had Analytics set up?</b> Click the <b>gear ⚙ (Admin)</b> at the bottom-left → under <b>Property</b> click <b>Data streams</b> → click your web stream → copy the <b>Measurement ID</b> at the top.</li>
                  <li>Paste it into the box above and click <b>Save</b> at the top of this page.</li>
                  <li><b>Check it works:</b> open your blog in a new tab, then in Analytics go to <b>Reports → Realtime</b>. Within ~30 seconds you should see <b>1 active user</b> (that&apos;s you). Full reports (sessions, top pages, traffic sources) fill in over the next 24 to 48 hours.</li>
                </ol>
                <p className="mt-3 text-[var(--text-3)]">No code to paste anywhere. The theme injects Google&apos;s official tag for you the moment a valid <code>G-</code> ID is saved.</p>
              </details>
            </div>

            {/* ── Advanced path: Google Tag Manager ── */}
            <div className="flex flex-col gap-2 border-t border-[var(--border-2)] pt-5">
              <label className="text-sm font-medium text-[var(--text)] flex items-center gap-2">
                Google Tag Manager: Container ID
                <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--text-3)]">Advanced · optional</span>
              </label>
              <input
                type="text"
                value={data.analytics.gtmId}
                onChange={e => setData(d => ({ ...d, analytics: { ...d.analytics, gtmId: e.target.value.trim().toUpperCase() } }))}
                placeholder="GTM-XXXXXXX"
                spellCheck={false}
                className="w-full max-w-xs px-3 py-2 rounded-lg border border-[var(--border-2)] bg-[var(--surface)] text-sm font-mono focus:outline-none focus:border-[#7C3AED]"
              />
              {data.analytics.gtmId && !/^GTM-[A-Z0-9]{4,12}$/.test(data.analytics.gtmId) && (
                <p className="text-xs text-[#ff9500]">⚠ ID format looks off. Should be <code>GTM-</code> followed by uppercase letters/numbers (e.g. <code>GTM-P9NPW64B</code>). It won&apos;t inject until the format is valid.</p>
              )}
              <p className="text-xs text-[var(--text-3)] leading-relaxed">
                Most creators can skip this. <b className="text-[var(--text-2)]">Just want Google Analytics? Use the GA4 box above and leave this blank.</b>
              </p>

              <details className="mt-1 rounded-lg border border-[var(--border-2)] bg-[var(--surface-2)] p-3 text-xs text-[var(--text-2)] leading-relaxed">
                <summary className="cursor-pointer font-medium text-[var(--text)] select-none">What is Tag Manager, and when do I need it?</summary>
                <p className="mt-3">Tag Manager is a single dashboard for running <b>several</b> marketing tags at once: Google Ads, Meta/Facebook Pixel, Pinterest tag, custom conversions. If you only want blog traffic stats, you don&apos;t need it.</p>
                <ol className="list-decimal ml-4 mt-3 flex flex-col gap-2">
                  <li>Create a free <b>Web</b> container at <a href="https://tagmanager.google.com" target="_blank" rel="noopener noreferrer" className="text-[#7C3AED] hover:underline">tagmanager.google.com</a>: it gives you a <code>GTM-XXXXXXX</code> ID.</li>
                  <li>Paste that ID into the box above and click <b>Save</b>. The theme adds both GTM snippets (head + body) for you: no code to copy.</li>
                  <li>Inside Tag Manager, add the tags you want (your GA4 tag, Meta Pixel, etc.) and <b>Publish</b> the container.</li>
                </ol>
                <p className="mt-3 text-[var(--text-3)]"><b>Don&apos;t double up:</b> if you put your GA4 tag inside Tag Manager, leave the GA4 box above blank. Using both counts every visit twice.</p>
              </details>
            </div>
          </div>
        </Section>


        {/* Bottom save bar — mirrors the top action so users don't have to
            scroll back up after editing a long page. */}
        <div className="mt-2 flex items-center justify-end gap-2 border-t border-[var(--border-2)] pt-5">
          {saved && <span className="text-xs text-[#34c759] font-medium">Saved!</span>}
          <button onClick={save} disabled={saving} className="btn-primary flex items-center gap-2">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {saved ? 'Saved!' : saving ? 'Saving…' : 'Save & Push to Blog'}
          </button>
        </div>

      </div>
    </>
  )
}
