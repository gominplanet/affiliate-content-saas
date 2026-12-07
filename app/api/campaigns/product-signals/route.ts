// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// POST /api/campaigns/product-signals  { signals: [{ asin, image?, price?, rating?, monthlySales?, hasVideo? }] }
//
// Caches the product signals SCOUT already resolves during a Smart Scan (image,
// price, rating, recent sales, carousel-video presence) onto the shared Creator
// Connections catalog, keyed by the campaign's representative product (rep_asin).
// The Browse view then shows those cards image-rich — sourced from SCOUT (the
// finder's native, per-user, no-operator-cost data source), NOT Keepa.
//
// Writes the shared catalog, so once a creator scans a product every viewer
// benefits. Service-role write (catalog is service-role only); best-effort.

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { tierAllowsFinders, type Tier } from '@/lib/tier'
import { ccAccessOk } from '@/lib/cc-access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface Sig { asin?: string; image?: string | null; price?: number | null; rating?: number | null; monthlySales?: number | null; hasVideo?: boolean | null }

/** An https product photo on Amazon's image servers (/images/I/ or /images/P/). */
function amazonProductImage(v: unknown): boolean {
  if (typeof v !== 'string' || !v.trim()) return false
  try {
    const u = new URL(v.trim())
    return u.protocol === 'https:'
      && /(^|\.)(media-amazon\.com|ssl-images-amazon\.com|images-amazon\.com)$/i.test(u.hostname)
      && /\/images\/[IP]\//.test(u.pathname)
  } catch { return false }
}

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: intRow } = await supabase.from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  if (!tierAllowsFinders((intRow?.tier as Tier) ?? 'trial')) return NextResponse.json({ ok: true, cached: 0 })
  // THE SHARED CATALOGUE IS WRITTEN ONLY BY SOMEONE WHO MAY READ IT (review
  // 2026-12-07), the rule ingest-live has followed since the 2026-10-06 audit.
  // Any paying account could repicture and reprice every campaign sharing a
  // product, for every member, with any address as the picture.
  if (!(await ccAccessOk(supabase, user.id, (intRow?.tier as string) ?? 'trial'))) {
    return NextResponse.json({ ok: false, cached: 0, needsCcVerify: true, error: 'Verify your Creator Connections access first.' }, { status: 403 })
  }

  const body = await request.json().catch(() => ({})) as { signals?: Sig[] }
  const seen = new Set<string>()
  const rows = (body.signals ?? [])
    .map(s => {
      const asin = String(s.asin || '').toUpperCase()
      if (!/^[A-Z0-9]{10}$/.test(asin) || seen.has(asin)) return null
      seen.add(asin)
      return { asin, s }
    })
    .filter((x): x is { asin: string; s: Sig } => x !== null)
    .slice(0, 60)
  if (!rows.length) return NextResponse.json({ ok: true, cached: 0 })

  const admin = createAdminClient()
  const nowIso = new Date().toISOString()
  let cached = 0
  // One UPDATE per rep_asin (updates every campaign sharing that product). Only
  // write columns SCOUT actually knows; leave the rest (review_count, price_was,
  // discount) null — this isn't a deals surface.
  for (const { asin, s } of rows) {
    const patch: Record<string, unknown> = { product_verified_at: nowIso }
    // Only a product photo from Amazon's own image servers, over https: every
    // member's browser loads this picture, so it may not point anywhere else.
    if (amazonProductImage(s.image)) patch.image_url = String(s.image).trim().slice(0, 1000)
    // Bounds a real listing never crosses.
    if (typeof s.price === 'number' && Number.isFinite(s.price) && s.price > 0 && s.price < 100_000) patch.price_now_cents = Math.round(s.price * 100)
    if (typeof s.rating === 'number' && Number.isFinite(s.rating) && s.rating > 0 && s.rating <= 5) patch.rating = s.rating
    if (typeof s.monthlySales === 'number' && Number.isFinite(s.monthlySales) && s.monthlySales >= 0 && s.monthlySales < 10_000_000) patch.monthly_sold = Math.round(s.monthlySales)
    if (typeof s.hasVideo === 'boolean') patch.video_count = s.hasVideo ? 1 : 0
    // Nothing usable: not stamped as verified either.
    if (Object.keys(patch).length === 1) continue
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (admin as any).from('cc_campaign_catalog').update(patch).eq('rep_asin', asin)
    if (!error) cached++
  }
  return NextResponse.json({ ok: true, cached })
}
