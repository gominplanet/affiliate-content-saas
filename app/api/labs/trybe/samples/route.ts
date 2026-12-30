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
//      { action: 'not_here', id }  the member says a sample TRYBE calls delivered has not come
//      { action: 'never', id, on } the member says it never came: forgotten (on), or brought back
//      { action: 'word', items }   TRYBE's delivered date, status and video-sent flag, ticking nothing
// Without migration 427 every answer says so, never an empty list.
//
// WHO SAID IT CAME (migration 509; Seb, 2026-12-27: "trybe saying delivered
// means nothing to some.. make sure to ask the user to double check that the
// sample is in their hand in reality"). Every tick made here is the member's
// own, kept as received_by 'member'. MVP no longer ticks a sample from
// TRYBE's word; ticks it once made that way are 'trybe' until checked.
// Before migration 509 the list and the ticks work as before, without it.

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { canUsePreview, trybeAccess } from '@/lib/labs-preview'
import { NEVER, splitNever } from '@/lib/trybe-sample-never'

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
const BY_SQL = 'Saving this answer needs migration 509 in Supabase first.'
const byMissing = (m: string) => /received_by/.test(m) && /does not exist|schema cache|could not find/i.test(m)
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

/** Update one row with `patch`; when the received_by column is not there
 *  yet (migration 509), again without it. The row comes back with the
 *  received_by that was kept. */
async function writeRow(admin: Db, ownerId: string, id: string, patch: Record<string, unknown>) {
  const run = (p: Record<string, unknown>) => admin.from('trybe_samples').update(p).eq('user_id', ownerId).eq('id', id).select(COLS).single()
  let r = await run(patch)
  let kept = 'received_by' in patch
  if (r.error && kept && byMissing(r.error.message)) {
    const rest = { ...patch }
    delete rest.received_by
    r = await run(rest)
    kept = false
  }
  return { data: r.data && kept ? { ...r.data, received_by: patch.received_by } : r.data, error: r.error, kept }
}

export async function GET() {
  const g = await gate()
  if ('error' in g) return g.error
  const read = (cols: string) => g.admin.from('trybe_samples').select(cols).eq('user_id', g.ownerId).order('created_at', { ascending: false }).limit(500)
  let first = await read(`${DUE_COLS}, received_by`)
  // Before migration 509 the list still shows, without who said it came.
  if (first.error && byMissing(first.error.message)) first = await read(DUE_COLS)
  // Before migration 481 the list still shows, without the deadlines.
  if (first.error && dueMissing(first.error.message)) {
    const { data, error } = await read(COLS)
    if (error) return fail(error.message, g.tier)
    return NextResponse.json({ ok: true, samples: data || [], dueNeedsSql: true })
  }
  if (first.error) return fail(first.error.message, g.tier)
  // Samples the member said never came and asked MVP to forget are kept apart,
  // so no page that reads this list shows or counts them (lib/trybe-sample-never).
  const split = splitNever((first.data || []) as unknown as Array<{ received_by?: string | null }>)
  return NextResponse.json({ ok: true, samples: split.samples, never: split.never })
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

  // TRYBE'S WORD (Samples page): its delivered date, status and video-sent
  // flag on each sample, shown on the row and never ticking a box (Seb,
  // 2026-12-27). Unlike 'due' it leaves the deadlines This week works out.
  if (action === 'word') {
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
      const patch = { delivered_at: date(it.deliveredAt), trybe_status: text(it.status, 40) || null, trybe_fulfilled: typeof it.fulfilled === 'boolean' ? it.fulfilled : null, updated_at: now }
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
      ...(body.received === true ? { received_at: now, received_by: 'member' } : {}),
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
        // FORGOTTEN (lib/trybe-sample-never): TRYBE's list, read again, does
        // not bring it back. Added by hand, it is listed again.
        const was = await admin.from('trybe_samples').select('received_by').eq('user_id', ownerId).eq('id', hit.id).maybeSingle()
        if (!was.error && was.data?.received_by === NEVER) {
          if (typeof body.requestedAt === 'string' && body.received !== true) return NextResponse.json({ ok: true, sample: null, existing: true, never: true })
          if (body.received !== true) {
            const back = await writeRow(admin, ownerId, hit.id, { received_by: null, updated_at: now })
            if (back.error) return fail(back.error.message, g.tier)
            return NextResponse.json({ ok: true, sample: back.data, existing: true })
          }
        }
        // "It came" from the member: their own word, also over a tick MVP once made from TRYBE's.
        if (body.received === true) {
          const { data, error } = await writeRow(admin, ownerId, hit.id, { received_at: hit.received_at || now, received_by: 'member', updated_at: now })
          if (error) return fail(error.message, g.tier)
          return NextResponse.json({ ok: true, sample: data, existing: true })
        }
        return NextResponse.json({ ok: true, sample: hit, existing: true })
      }
    }
    let ins = await admin.from('trybe_samples').insert(row).select(COLS).single()
    if (ins.error && 'received_by' in row && byMissing(ins.error.message)) {
      const rest: Record<string, unknown> = { ...row }
      delete rest.received_by
      ins = await admin.from('trybe_samples').insert(rest).select(COLS).single()
    } else if (ins.data && 'received_by' in row) ins = { ...ins, data: { ...ins.data, received_by: 'member' } }
    if (ins.error) return fail(ins.error.message, g.tier)
    return NextResponse.json({ ok: true, sample: ins.data })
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
    // The member's own word: here (any box ticked), or back to on the way.
    if (on) patch.received_by = 'member'
    else if (at === 0) patch.received_by = null
    const { data, error } = await writeRow(admin, ownerId, id, patch)
    if (error) return fail(error.message, g.tier)
    return NextResponse.json({ ok: true, sample: data })
  }

  // NOT HERE YET: TRYBE says delivered, the member says it has not come. A
  // tick MVP once made from TRYBE's word comes off; one filmed or sent stays.
  if (action === 'not_here') {
    if (!id) return NextResponse.json({ error: 'Bad request' }, { status: 400 })
    const { data: cur, error: readErr } = await admin.from('trybe_samples').select(COLS).eq('user_id', ownerId).eq('id', id).maybeSingle()
    if (readErr) return fail(readErr.message, g.tier)
    if (!cur) return NextResponse.json({ error: 'That sample is not on your list.' }, { status: 404 })
    if (cur.filmed_at || cur.submitted_at) return NextResponse.json({ error: 'This one is ticked as filmed. Untick that first.' }, { status: 409 })
    const { data, error, kept } = await writeRow(admin, ownerId, id, { received_at: null, received_by: 'not_here', updated_at: now })
    if (error) return fail(error.message, g.tier)
    // Without migration 509 the tick still comes off, but the answer is not kept.
    return NextResponse.json({ ok: true, sample: data, ...(kept ? {} : { notKept: g.tier === 'admin' ? BY_SQL : 'MVP could not keep this answer yet. Try again in a few minutes.' }) })
  }

  // NEVER CAME: forgotten on MVP (off every list and alert), or brought back.
  // One filmed or sent is never forgotten: it plainly came.
  if (action === 'never') {
    if (!id) return NextResponse.json({ error: 'Bad request' }, { status: 400 })
    const on = body.on !== false
    const { data: cur, error: readErr } = await admin.from('trybe_samples').select(COLS).eq('user_id', ownerId).eq('id', id).maybeSingle()
    if (readErr) return fail(readErr.message, g.tier)
    if (!cur) return NextResponse.json({ error: 'That sample is not on your list.' }, { status: 404 })
    if (on && (cur.filmed_at || cur.submitted_at)) return NextResponse.json({ error: 'This one is ticked as filmed or sent, so it came. Untick that first.' }, { status: 409 })
    const { data, error, kept } = await writeRow(admin, ownerId, id, on ? { received_at: null, received_by: NEVER, updated_at: now } : { received_by: null, updated_at: now })
    if (error) return fail(error.message, g.tier)
    // Without migration 509 there is nowhere to keep it, so nothing is forgotten, and that is said.
    if (!kept) return NextResponse.json({ error: g.tier === 'admin' ? BY_SQL : 'MVP could not save this yet. Try again in a few minutes.' }, { status: 503 })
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
