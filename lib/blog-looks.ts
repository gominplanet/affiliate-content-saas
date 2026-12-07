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
  | 'trail' | 'playroom' | 'notebook' | 'board' | 'workshop' | 'pulse'
  | 'pantry' | 'greenhouse' | 'arcade' | 'paws' | 'grid'

/** How the picker card draws the homepage: the usual page, or a look's own layout. */
export type BlogLookSketch = 'standard' | 'tiles' | 'paper' | 'pop' | 'trio' | 'tall' | 'wide' | 'fullbleed' | 'bubbles' | 'column' | 'masonry' | 'log' | 'split'
  | 'plates' | 'arches' | 'neon' | 'stickers' | 'index'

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
  // Six more (theme 1.4.49, Seb 2026-12-07: "add more themes"), one for each
  // kind of blog the first eleven did not speak to.
  {
    id: 'trail', name: 'Trail', forWho: 'Outdoor, camping, travel and adventure gear',
    preview: { bg: '#f2f1ec', ink: '#1c2a22', muted: '#5f6a63', card: '#f2f1ec', line: '#d5d2c6', accent: '#b44a19', header: '#1c2a22', headerInk: '#f2f1ec', headFont: '"Zilla Slab", Rockwell, Georgia, serif', bodyFont: '"Work Sans", system-ui, sans-serif', radius: 4, sketch: 'fullbleed' },
    layout: { from: '1.4.49', what: 'the lead story across the whole screen with its headline on the picture, field notes that swap sides, and a row of three for each category' },
  },
  {
    id: 'playroom', name: 'Playroom', forWho: 'Kids, toys, family, pets and gifts',
    preview: { bg: '#fffaf2', ink: '#2b2340', muted: '#6a6380', card: '#ffe0e8', line: '#efe4d2', accent: '#c63f28', header: '#fffaf2', headerInk: '#2b2340', headFont: 'Fredoka, "Trebuchet MS", sans-serif', bodyFont: 'Nunito, system-ui, sans-serif', radius: 16, sketch: 'bubbles' },
    layout: { from: '1.4.49', what: 'the lead story in a big rounded panel, picks on soft colored cards, and every category as a big button with its post count' },
  },
  {
    id: 'notebook', name: 'Notebook', forWho: 'Writers and personal review blogs',
    preview: { bg: '#fdfdfb', ink: '#1d1d1b', muted: '#666661', card: '#fdfdfb', line: '#e4e2dc', accent: '#a82820', header: '#fdfdfb', headerInk: '#1d1d1b', headFont: 'Literata, Georgia, serif', bodyFont: '"IBM Plex Sans", system-ui, sans-serif', radius: 0, sketch: 'column' },
    layout: { from: '1.4.49', what: 'one narrow column in a reading serif, the newest posts as a list of headlines with a line of summary, and few pictures' },
  },
  {
    id: 'board', name: 'Board', forWho: 'Home decor, fashion finds and gift ideas',
    preview: { bg: '#f4f2ef', ink: '#1f1f1f', muted: '#666666', card: '#ffffff', line: '#e0dcd5', accent: '#b93c0c', header: '#ffffff', headerInk: '#1f1f1f', headFont: 'Outfit, "Avenir Next", sans-serif', bodyFont: 'Karla, system-ui, sans-serif', radius: 12, sketch: 'masonry' },
    layout: { from: '1.4.49', what: 'a wall of cards in columns of different heights, a smaller wall for each category, and a search box by the masthead' },
  },
  {
    id: 'workshop', name: 'Workshop', forWho: 'Tools, DIY, garage and car gear',
    preview: { bg: '#f1f1ef', ink: '#161616', muted: '#5c5c5c', card: '#ffffff', line: '#d3d3ce', accent: '#935700', header: '#1b1b1b', headerInk: '#f1f1ef', headFont: '"Chakra Petch", "Arial Narrow", sans-serif', bodyFont: '"IBM Plex Sans", system-ui, sans-serif', radius: 2, sketch: 'log' },
    layout: { from: '1.4.49', what: 'a dark masthead with a hazard stripe, the lead beside a log of the latest, and each category as a list in two columns' },
  },
  {
    id: 'pulse', name: 'Pulse', forWho: 'Fitness, sports and active gear',
    preview: { bg: '#ffffff', ink: '#0f0f0f', muted: '#5c5c5c', card: '#ffffff', line: '#e2e2e2', accent: '#d02a14', header: '#0f0f0f', headerInk: '#ffffff', headFont: 'Kanit, "Arial Black", sans-serif', bodyFont: 'Figtree, system-ui, sans-serif', radius: 6, sketch: 'split' },
    layout: { from: '1.4.49', what: 'slanted heavy capitals, the lead split between a dark panel and its picture, and a red bar on every pick' },
  },
  // Five more (theme 1.4.50, Seb 2026-12-07: "add more themes").
  {
    id: 'pantry', name: 'Pantry', forWho: 'Food, recipes, kitchen gear and cookware',
    preview: { bg: '#fbf6ee', ink: '#2a1d17', muted: '#6e5c52', card: '#fffaf3', line: '#e6d8c3', accent: '#b8301b', header: '#fbf6ee', headerInk: '#2a1d17', headFont: '"Young Serif", Georgia, serif', bodyFont: 'Mulish, system-ui, sans-serif', radius: 14, sketch: 'plates' },
    layout: { from: '1.4.50', what: 'a checked strip over the lead\u2019s recipe card, round pictures like plates, and a row of plates for each category' },
  },
  {
    id: 'greenhouse', name: 'Greenhouse', forWho: 'Garden, plants, patio and outdoor living',
    preview: { bg: '#f4f6ef', ink: '#1f2a1f', muted: '#5f6b5f', card: '#e7ecdd', line: '#d6decb', accent: '#3d6a37', header: '#f4f6ef', headerInk: '#1f2a1f', headFont: 'Lora, Georgia, serif', bodyFont: 'Jost, system-ui, sans-serif', radius: 18, sketch: 'arches' },
    layout: { from: '1.4.50', what: 'pictures with arched tops, the lead beside three picks and the categories as buttons, and three arched stories for each category' },
  },
  {
    id: 'arcade', name: 'Arcade', forWho: 'Gaming, consoles, PC and streaming gear',
    preview: { bg: '#0d0b1a', ink: '#ecebff', muted: '#9693bd', card: '#171430', line: '#2a2650', accent: '#ff4fae', header: '#0d0b1a', headerInk: '#ecebff', headFont: '"Russo One", "Arial Black", sans-serif', bodyFont: '"Exo 2", system-ui, sans-serif', radius: 10, sketch: 'neon' },
    layout: { from: '1.4.50', what: 'a dark page, the lead in a lit frame beside the latest, and tiles that glow when you point at them' },
  },
  {
    id: 'paws', name: 'Paws', forWho: 'Pets, pet food, toys and gear',
    preview: { bg: '#fdf7ec', ink: '#2c2418', muted: '#6c6150', card: '#ffffff', line: '#2c2418', accent: '#b45309', header: '#fdf7ec', headerInk: '#2c2418', headFont: '"Bricolage Grotesque", Arial, sans-serif', bodyFont: '"Nunito Sans", system-ui, sans-serif', radius: 18, sketch: 'stickers' },
    layout: { from: '1.4.50', what: 'the lead on a sticker card with a thick outline, picks as tilted snapshots, and every category as a big button' },
  },
  {
    id: 'grid', name: 'Grid', forWho: 'Design, minimal setups and tech',
    preview: { bg: '#ffffff', ink: '#111111', muted: '#5e5e5e', card: '#ffffff', line: '#111111', accent: '#d61f14', header: '#ffffff', headerInk: '#111111', headFont: '"Inter Tight", "Helvetica Neue", sans-serif', bodyFont: 'Inter, system-ui, sans-serif', radius: 0, sketch: 'index' },
    layout: { from: '1.4.50', what: 'a very large lead headline over its picture, an index of stories under thin rules, and each category as a row with its name on the left' },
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
