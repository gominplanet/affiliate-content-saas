// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ONE-CLICK BLOG THEMES (Seb, 2026-12-07: "build it behind labs for all 6, and
// I'll test it out. And then we might add way more than 6"). A member picks a
// theme in Blog design, saves, and their blog changes look. MVP sends one word
// (`blogLook`) with the rest of Blog design; the MVP Affiliate theme (1.4.46
// and later; looks with their own layouts need a newer theme, see layout.from)
// turns it into a body class, its fonts and its colors
// (wp-plugin/mvp-affiliate-theme/functions.php, assets/css/looks.css).
//
// ADDING A THEME: add it here, to mvp_affiliate_blog_looks() in the theme's
// functions.php, and a block to looks.css; scripts/test-blog-looks.ts fails
// until all three agree. Pure.

export type BlogLook = 'editorial' | 'magazine' | 'clean' | 'night' | 'home' | 'deals' | 'ledger' | 'pop' | 'guide' | 'glow' | 'luxe'

/** How the picker card draws the homepage: the usual page, or a look's own layout. */
export type BlogLookSketch = 'standard' | 'tiles' | 'paper' | 'pop' | 'trio' | 'tall' | 'wide'

/** Whose colors a theme uses: its own palette, or the member's Brand Profile color as the accent. */
export type BlogLookColors = 'theme' | 'brand'

export interface BlogLookInfo {
  id: BlogLook
  name: string
  /** Who it suits, in a few words. */
  forWho: string
  /** The small drawing on the picker card: the theme's own colors and fonts. */
  preview: {
    bg: string; ink: string; muted: string; card: string; line: string
    accent: string; header: string; headerInk: string
    headFont: string; bodyFont: string; radius: number
    sketch?: BlogLookSketch
  }
  /** A theme that also changes the page layout, not only colors and fonts: what changes, and the MVP theme version that has it. */
  layout?: { from: string; what: string }
}

export const BLOG_LOOK_DEFAULT: BlogLook = 'editorial'

/** The theme version that understands blogLook. An older theme ignores it. */
export const BLOG_LOOKS_THEME_VERSION = '1.4.46'

export const BLOG_LOOKS: readonly BlogLookInfo[] = [
  {
    id: 'editorial', name: 'Editorial', forWho: 'The look every MVP blog has today',
    preview: { bg: '#ffffff', ink: '#1a1a1a', muted: '#5d5d65', card: '#ffffff', line: '#e5e5ea', accent: '#0071e3', header: '#ffffff', headerInk: '#1a1a1a', headFont: 'Georgia, serif', bodyFont: 'system-ui, sans-serif', radius: 8 },
  },
  {
    id: 'magazine', name: 'Magazine', forWho: 'Blogs with lots of posts and categories',
    preview: { bg: '#ffffff', ink: '#111111', muted: '#444444', card: '#ffffff', line: '#111111', accent: '#d7263d', header: '#ffffff', headerInk: '#111111', headFont: '"Archivo Narrow", "Arial Narrow", sans-serif', bodyFont: 'Archivo, system-ui, sans-serif', radius: 0 },
  },
  {
    id: 'clean', name: 'Clean', forWho: 'Review-first blogs that want calm pages',
    preview: { bg: '#ffffff', ink: '#111111', muted: '#6b6b6b', card: '#ffffff', line: '#e6e6e6', accent: '#111111', header: '#ffffff', headerInk: '#111111', headFont: 'Inter, system-ui, sans-serif', bodyFont: 'Inter, system-ui, sans-serif', radius: 0 },
  },
  {
    id: 'night', name: 'Night', forWho: 'Tech, audio, gaming and desk setups',
    preview: { bg: '#14161a', ink: '#eef0f3', muted: '#a3a9b3', card: '#1c1f25', line: '#2a2e36', accent: '#ff8a65', header: '#14161a', headerInk: '#eef0f3', headFont: 'Manrope, system-ui, sans-serif', bodyFont: 'Inter, system-ui, sans-serif', radius: 12, sketch: 'tiles' },
    layout: { from: '1.4.47', what: 'a homepage of tiles and a shelf per category, a search bar with category chips, and posts with Where to buy beside the title' },
  },
  {
    id: 'home', name: 'Warm Home', forWho: 'Kitchen, home, family and gift blogs',
    preview: { bg: '#f8f4ef', ink: '#2d2a26', muted: '#6b645b', card: '#ffffff', line: '#e6ddd2', accent: '#4f7a63', header: '#f8f4ef', headerInk: '#2d2a26', headFont: 'Fraunces, Georgia, serif', bodyFont: '"Nunito Sans", system-ui, sans-serif', radius: 16 },
  },
  {
    id: 'deals', name: 'Deal Hunter', forWho: 'Deal and price-drop blogs',
    preview: { bg: '#ffffff', ink: '#111111', muted: '#555555', card: '#ffffff', line: '#111111', accent: '#111111', header: '#ffd23f', headerInk: '#111111', headFont: 'Rubik, system-ui, sans-serif', bodyFont: 'Rubik, system-ui, sans-serif', radius: 10 },
  },
  // Five with their own layouts (theme 1.4.48), from blogs Seb likes
  // (2026-12-07): original designs that borrow a structure, never a look.
  {
    id: 'ledger', name: 'Ledger', forWho: 'Money, business, tech and news blogs',
    preview: { bg: '#ffffff', ink: '#111111', muted: '#555555', card: '#ffffff', line: '#e0e0e0', accent: '#0a7a55', header: '#121212', headerInk: '#ffffff', headFont: 'Newsreader, Georgia, serif', bodyFont: '"Public Sans", system-ui, sans-serif', radius: 0, sketch: 'paper' },
    layout: { from: '1.4.48', what: 'a dark masthead with the date, a front page in three columns like a business paper, and a desk of headlines for each category' },
  },
  {
    id: 'pop', name: 'Pop', forWho: 'Entertainment, culture, trends and pop picks',
    preview: { bg: '#ffffff', ink: '#111111', muted: '#555555', card: '#ffffff', line: '#111111', accent: '#2a4bd7', header: '#ffffff', headerInk: '#111111', headFont: 'Anton, Impact, sans-serif', bodyFont: '"Source Serif 4", Georgia, serif', radius: 0, sketch: 'pop' },
    layout: { from: '1.4.48', what: 'a huge masthead, a framed lead story with one either side, a Latest column, and a band of stories for each category' },
  },
  {
    id: 'guide', name: 'Guide', forWho: 'Buying guides, home, kitchen and gifts',
    preview: { bg: '#ffffff', ink: '#141414', muted: '#555555', card: '#ffffff', line: '#dadada', accent: '#0e7c86', header: '#ffffff', headerInk: '#141414', headFont: '"Barlow Condensed", "Arial Narrow", sans-serif', bodyFont: 'Barlow, system-ui, sans-serif', radius: 0, sketch: 'trio' },
    layout: { from: '1.4.48', what: 'a search box by the masthead, the newest reviews down the left, a big lead in the middle, picks on the right, and a grid of four for each category' },
  },
  {
    id: 'glow', name: 'Glow', forWho: 'Beauty, fashion, style and lifestyle',
    preview: { bg: '#ffffff', ink: '#141414', muted: '#5c5c5c', card: '#ffffff', line: '#e6e6e6', accent: '#d4146f', header: '#ffffff', headerInk: '#141414', headFont: '"DM Serif Display", Georgia, serif', bodyFont: 'Archivo, system-ui, sans-serif', radius: 0, sketch: 'tall' },
    layout: { from: '1.4.48', what: 'the latest down the left, a tall lead picture with its headline on it, picks on the right, and a row of tall pictures for each category' },
  },
  {
    id: 'luxe', name: 'Luxe', forWho: 'Watches, menswear, travel and premium gear',
    preview: { bg: '#ffffff', ink: '#0d0d0d', muted: '#5b5b5b', card: '#ffffff', line: '#e3ddd2', accent: '#8a6a37', header: '#ffffff', headerInk: '#0d0d0d', headFont: '"Cormorant Garamond", Georgia, serif', bodyFont: 'Montserrat, system-ui, sans-serif', radius: 0, sketch: 'wide' },
    layout: { from: '1.4.48', what: 'a spaced-out masthead, a wide lead story, a run of four picks, and a block for each category, every second one on black' },
  },
]

export const BLOG_LOOK_IDS: readonly BlogLook[] = BLOG_LOOKS.map((l) => l.id)

/** A saved or posted value read as a theme; anything else is the default. Pure. */
export function asBlogLook(v: unknown): BlogLook {
  return typeof v === 'string' && (BLOG_LOOK_IDS as readonly string[]).includes(v) ? (v as BlogLook) : BLOG_LOOK_DEFAULT
}

/** A saved or posted value read as the color choice; the theme's own colors unless 'brand'. Pure. */
export function asBlogLookColors(v: unknown): BlogLookColors {
  return v === 'brand' ? 'brand' : 'theme'
}

export function blogLookInfo(id: BlogLook): BlogLookInfo {
  return BLOG_LOOKS.find((l) => l.id === id) ?? BLOG_LOOKS[0]
}

/** Does this installed theme version understand blogLook? null when the
 *  version could not be read (said as not known, never as yes). Pure. */
export function themeShowsLooks(installed: string | null | undefined): boolean | null {
  return themeAtLeast(installed, BLOG_LOOKS_THEME_VERSION)
}

/** Whether the installed MVP theme is this version or newer; null when the version could not be read. */
export function themeAtLeast(installed: string | null | undefined, version: string): boolean | null {
  if (!installed || !/^\d+(\.\d+)*$/.test(String(installed).trim())) return null
  const a = String(installed).trim().split('.').map((n) => parseInt(n, 10) || 0)
  const b = version.split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0, y = b[i] ?? 0
    if (x !== y) return x > y
  }
  return true
}

/** The blog address with a one-page preview of a theme, without saving it.
 *  The theme reads ?mvp_look= for that page only. Null for an address that is
 *  not http(s). Pure. */
export function lookPreviewUrl(pageUrl: string | null | undefined, look: BlogLook): string | null {
  try {
    const u = new URL(String(pageUrl || ''))
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    u.searchParams.set('mvp_look', look)
    return u.toString()
  } catch {
    return null
  }
}
