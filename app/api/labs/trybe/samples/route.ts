// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE samples: the ones a creator asked brands for, and the boxes they tick
// as each arrives, is filmed and is submitted (lib/trybe-week.ts plans the
// week from them). Kept per creator; a VA works on the owner's list.
//
// GET  → { samples }
// POST { action: 'add', brandName, brandId?, product, videosPlanned?, received? }
//      { action: 'tick', id, field: 'received' | 'filmed' | 'submitted', on }
//      { action: 'remove', id }
// Without migration 427 every answer says so, never an empty list.

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { canUsePreview, trybeAccess } from '@/lib/labs-preview'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

// Only an admin sees the migration; a creator is told it is coming.
const missingWords = (tier: string | null | undefined) => tier === 'admin' ? 'Samples need migration 427 in Supabase first.' : 'Samples are finishing an update on MVP. Try again in a few minutes.'
const missing = (m: string) => /relation .*trybe_samples.* does not exist|schema cache|could not find the table/i.test(m)
const FIELDS = { received: 'received_at', filmed: 'filmed_at', submitted: 'submitted_at' } as const
const COLS = 'id, brand_id, brand_name, product, videos_planned, requested_at, received_at, filmed_at, submitted_at, ideas, ideas_at, created_at'
/** With TRYBE's dates (migration 481), read when they are there. */
const DUE_COLS = `${COLS}, due_at, due_estimated, delivered_at, trybe_status, trybe_fulfilled`
const DUE_SQL = 'Sample deadlines need migration 481 in Supabase first.'
const dueMissing = (m: string) => /due_at|due_estimated|delivered_at|trybe_status|trybe_fulfilled/.test(m) && /does not exist|schema cache|could not find/i.test(m)
const sampleKey = (b: string, p: string) => `${b.trim().toLowerCase()}|${p.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`

async function gate() {
  const supabase = await createServerClient()
  const auth = await getAuthAndOwner(supabase)
  if ('error' in auth && auth.error) return { error: auth.error }
  const { user, ownerId } = auth as { user: { id: string }; ownerId: string }
  const admin = createAdminClient() as Db
  const { data: intg } = await admin.from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  // TRYBE MVP Free has these too (lib/trybe-free).
  if (!canUsePreview('trybe_outreach', intg?.tier) && trybeAccess(intg?.tier) !== 'free') return { error: NextResponse.json({ error: 'TRYBE is part of the Pro plan.' }, { status: 403 }) }
  return { admin, ownerId, tier: intg?.tier as string | null | undefined }
}

const fail = (m: string, tier?: string | null) => NextResponse.json({ error: missing(m) ? missingWords(tier) : m, needsMigration: missing(m) }, { status: 500 })

export async function GET() {
  const g = await gate()
  if ('error' in g) return g.error
  const read = (cols: string) => g.admin.from('trybe_samples').select(cols).eq('user_id', g.ownerId).order('created_at', { ascending: false }).limit(500)
  const first = await read(DUE_COLS)
  // Before migration 481 the list still shows, without the deadlines.
  if (first.error && dueMissing(first.error.message)) {
    const { data, error } = await read(COLS)
    if (error) return fail(error.message, g.tier)
    return NextResponse.json({ ok: true, samples: data || [], dueNeedsSql: true })
  }
  if (first.error) return fail(first.error.message, g.tier)
  return NextResponse.json({ ok: true, samples: first.data || [] })
}

export async function POST(request: Request) {
  const g = await gate()
  if ('error' in g) return g.error
  const { admin, ownerId } = g
  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  const action = String(body.action || '')
  const now = new Date().toISOString()
  const text = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '')
  const id = text(body.id, 60)

  // SAMPLE DEADLINES (lib/trybe-sample-deadlines; Seb, 2026-12-01): TRYBE's
  // delivered and due dates on each sample, from the creator's own sample
  // requests read through SCOUT, matched to the list by brand and product.
  if (action === 'due') {
    const items = (Array.isArray(body.items) ? body.items : []).slice(0, 200) as Array<Record<string, unknown>>
    const { data: rows, error } = await admin.from('trybe_samples').select('id, brand_name, product').eq('user_id', ownerId).limit(500)
    if (error) return fail(error.message, g.tier)
    const byKey = new Map(((rows || []) as Array<{ id: string; brand_name: string; product: string }>).map((r) => [sampleKey(r.brand_name, r.product), r.id]))
    const date = (v: unknown) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(Date.parse(v)).toISOString() : null)
    let updated = 0
    for (const it of items) {
      if (!it || typeof it !== 'object') continue
      const rowId = byKey.get(sampleKey(text(it.brandName, 120), text(it.product, 160)))
      if (!rowId) continue
      const patch = { due_at: date(it.dueAt), due_estimated: it.dueEstimated === true, delivered_at: date(it.deliveredAt), trybe_status: text(it.status, 40) || null, trybe_fulfilled: typeof it.fulfilled === 'boolean' ? it.fulfilled : null, updated_at: now }
      const { error: upErr } = await admin.from('trybe_samples').update(patch).eq('user_id', ownerId).eq('id', rowId)
      if (upErr) return NextResponse.json({ error: dueMissing(upErr.message) ? DUE_SQL : upErr.message, needsSql: dueMissing(upErr.message) }, { status: dueMissing(upErr.message) ? 503 : 500 })
      updated++
    }
    return NextResponse.json({ ok: true, updated, of: items.length })
  }

  if (action === 'add') {
    const brandName = text(body.brandName, 120)
    const product = text(body.product, 160)
    if (!brandName || !product) return NextResponse.json({ error: 'Name the brand and the product.' }, { status: 400 })
    const n = Number(body.videosPlanned)
    const row = {
      user_id: ownerId, brand_name: brandName, product,
      // A TRYBE brand id is letters, digits, _ and -: anything else is
      // dropped, never put into a filter (overnight audit, 2026-12-20).
      brand_id: /^[A-Za-z0-9_-]{4,80}$/.test(text(body.brandId, 80)) ? text(body.brandId, 80) : null,
      videos_planned: Number.isFinite(n) && n > 0 ? Math.max(1, Math.min(10, Math.round(n))) : 3,
      // Already here when added: the box starts ticked.
      ...(body.received === true ? { received_at: now } : {}),
      // Brought in from TRYBE's own sample requests: when it was asked for.
      ...(typeof body.requestedAt === 'string' && Number.isFinite(Date.parse(body.requestedAt)) ? { requested_at: new Date(Date.parse(body.requestedAt)).toISOString() } : {}),
    }
    // ONE ROW PER BRAND AND PRODUCT. "I have this product" in Make videos,
    // pressed twice or after a revisit, added a second row, and a sample
    // already brought in from TRYBE as on the way stayed on the way beside it
    // and kept asking when it ships. The existing row is used, and ticked
    // Received when that is what was said.
    const same = (a: string) => a.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    {
      // Two plain reads, by id and by the exact name (its % and _ escaped):
      // a name with a comma or brackets, "Brand (US)", was blanked into
      // spaces and never matched its own row, so a second row was added.
      const exactName = brandName.replace(/[\\%_]/g, (c) => `\\${c}`)
      const [byName, byId] = await Promise.all([
        admin.from('trybe_samples').select(COLS).eq('user_id', ownerId).ilike('brand_name', exactName).limit(200),
        row.brand_id ? admin.from('trybe_samples').select(COLS).eq('user_id', ownerId).eq('brand_id', row.brand_id).limit(200) : Promise.resolve({ data: [], error: null }),
      ])
      const hadErr = byName.error || byId.error
      if (hadErr) return fail(hadErr.message, g.tier)
      const had = [...(byName.data || []), ...(byId.data || [])]
      const hit = ((had || []) as Array<Record<string, any>>).find((r) => same(String(r.product || '')) === same(product)) // eslint-disable-line @typescript-eslint/no-explicit-any
      if (hit) {
        if (body.received === true && !hit.received_at) {
          const { data, error } = await admin.from('trybe_samples').update({ received_at: now, updated_at: now }).eq('user_id', ownerId).eq('id', hit.id).select(COLS).single()
          if (error) return fail(error.message, g.tier)
          return NextResponse.json({ ok: true, sample: data, existing: true })
        }
        return NextResponse.json({ ok: true, sample: hit, existing: true })
      }
    }
    const { data, error } = await admin.from('trybe_samples').insert(row).select(COLS).single()
    if (error) return fail(error.message, g.tier)
    return NextResponse.json({ ok: true, sample: data })
  }

  if (action === 'tick') {
    const field = FIELDS[String(body.field) as keyof typeof FIELDS]
    if (!id || !field) return NextResponse.json({ error: 'Bad request' }, { status: 400 })
    const on = body.on !== false
    // Ticking a later box ticks the earlier ones; unticking an earlier box
    // unticks the later ones. A submitted sample was received and filmed.
    const order = ['received_at', 'filmed_at', 'submitted_at'] as const
    const at = order.indexOf(field)
    const { data: cur, error: readErr } = await admin.from('trybe_samples').select(COLS).eq('user_id', ownerId).eq('id', id).maybeSingle()
    if (readErr) return fail(readErr.message, g.tier)
    if (!cur) return NextResponse.json({ error: 'That sample is not on your list.' }, { status: 404 })
    const patch: Record<string, string | null> = { updated_at: now }
    if (on) order.slice(0, at + 1).forEach((f) => { if (!cur[f]) patch[f] = now })
    else order.slice(at).forEach((f) => { patch[f] = null })
    const { data, error } = await admin.from('trybe_samples').update(patch).eq('user_id', ownerId).eq('id', id).select(COLS).single()
    if (error) return fail(error.message, g.tier)
    return NextResponse.json({ ok: true, sample: data })
  }

  if (action === 'remove') {
    if (!id) return NextResponse.json({ error: 'Bad request' }, { status: 400 })
    const { error } = await admin.from('trybe_samples').delete().eq('user_id', ownerId).eq('id', id)
    if (error) return fail(error.message, g.tier)
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}
