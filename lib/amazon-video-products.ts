// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Which products each of a creator's Amazon videos sells: amazon_video_products,
// which Brand recap, Earnings and the storefront reports read.
//
// SCOUT READS THE VIDEO PAGES, NEVER MVP'S SERVER (owner's decision
// 2026-12-07; lib/amazon-page-guard). readVideoProducts used to fetch each
// video's public amazon.com/vdp page from MVP's server. It now reads no Amazon
// page at all: it reports how many videos are still unread and says, with
// stoppedFor 'scout-only', that SCOUT reads them from the creator's own
// connection (lib/amazon-video-products-client readVideoProductsViaScout),
// whose answers recordVideoReads below saves. A video is marked read only when
// its page answered; blocked and failed reads are left for the next try.

export interface ProductReadRun {
  read: number          // pages that answered
  withProducts: number  // of those, videos with at least one product
  links: number         // video-to-product rows written
  noProducts: number    // page names no product
  notFound: number      // Amazon has no page for the video
  blocked: number       // robot checks met
  errors: number        // network or HTTP failures, left for the next run
  remaining: number | null
  /** 'scout-only': MVP's server reads no Amazon page; SCOUT reads the rest. */
  stoppedFor: 'done' | 'time' | 'blocked' | 'scout-only' | null
  error?: string
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = any

/** What is left to read, and who reads it. Never fetches an Amazon page. */
export async function readVideoProducts(sb: Sb, userId: string, _opts: { budgetMs: number; concurrency?: number; batch?: number }): Promise<ProductReadRun> {
  const out: ProductReadRun = { read: 0, withProducts: 0, links: 0, noProducts: 0, notFound: 0, blocked: 0, errors: 0, remaining: null, stoppedFor: null }
  const { count, error } = await sb.from('amazon_videos').select('aci', { count: 'exact', head: true })
    .eq('user_id', userId).is('products_synced_at', null)
  if (error) { out.error = error.message; return out }
  out.remaining = typeof count === 'number' ? count : null
  out.stoppedFor = out.remaining === 0 ? 'done' : 'scout-only'
  return out
}

/**
 * Save reads that SCOUT made from the creator's own connection (the fallback
 * when Amazon robot-checks MVP's server). Same rules as above: a video is
 * marked read only when its page answered; blocked and failed reads are left
 * for the next try. Only this creator's own unread videos are touched.
 */
export async function recordVideoReads(sb: Sb, userId: string, reads: Array<{ id: string; state: string; asins?: string[] }>):
  Promise<{ saved: number; withProducts: number; links: number; noProducts: number; notFound: number; blocked: number; errors: number; error?: string }> {
  const out = { saved: 0, withProducts: 0, links: 0, noProducts: 0, notFound: 0, blocked: 0, errors: 0 } as { saved: number; withProducts: number; links: number; noProducts: number; notFound: number; blocked: number; errors: number; error?: string }
  const clean = reads.filter((r) => r && /^[0-9a-f]{32}$/.test(String(r.id))).slice(0, 100)
  if (!clean.length) return out
  const acis = clean.map((r) => `amzn1.vse.video.${r.id}`)
  const { data: mine, error } = await sb.from('amazon_videos').select('aci').eq('user_id', userId).in('aci', acis)
  if (error) return { ...out, error: error.message }
  const own = new Set(((mine ?? []) as Array<{ aci: string }>).map((r) => r.aci))
  const rows: Array<{ user_id: string; aci: string; asin: string; title: null }> = []
  const byCount = new Map<number, string[]>()
  for (const r of clean) {
    const aci = `amzn1.vse.video.${r.id}`
    if (!own.has(aci)) continue
    if (r.state === 'blocked') { out.blocked++; continue }
    if (r.state !== 'ok' && r.state !== 'no-products' && r.state !== 'not-found') { out.errors++; continue }
    const asins = r.state === 'ok' ? (r.asins ?? []).map((a) => String(a).toUpperCase()).filter((a) => /^[A-Z0-9]{10}$/.test(a)) : []
    if (r.state === 'ok' && asins.length) { out.withProducts++; for (const asin of asins) rows.push({ user_id: userId, aci, asin, title: null }) }
    else if (r.state === 'not-found') out.notFound++
    else out.noProducts++
    byCount.set(asins.length, [...(byCount.get(asins.length) ?? []), aci])
    out.saved++
  }
  if (rows.length) {
    const { error: e } = await sb.from('amazon_video_products').upsert(rows, { onConflict: 'user_id,aci,asin', ignoreDuplicates: true })
    if (e) return { ...out, saved: 0, error: `could not save products: ${e.message}` }
    out.links = rows.length
  }
  const at = new Date().toISOString()
  for (const [n, group] of byCount) {
    const { error: e } = await sb.from('amazon_videos').update({ products_synced_at: at, product_count: n }).eq('user_id', userId).in('aci', group)
    if (e) return { ...out, error: `could not mark videos read: ${e.message}` }
  }
  return out
}
