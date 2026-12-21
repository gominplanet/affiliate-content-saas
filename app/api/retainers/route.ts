// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// POST /api/retainers: the member's retainers (lib/retainers; migration 497)
// and how many retainer or ad set asks MVP may still send on Trybe for them
// today. Open where Sales tracking is (labs-preview attribution_check): the
// asks are recorded by /api/attribution, in the same lane.
//
//   { action: 'list' }               -> { retainers, ready }
//   { action: 'save', retainer }     -> { retainer }   (new, or by id)
//   { action: 'delete', id }         -> { ok }
//   { action: 'room' }               -> { sentToday, max, room }
//
// A retainer is the member's own: never shared, never read by anyone else.

import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAuthAndOwner } from '@/lib/agency-auth'
import { canUseTrybePreview } from '@/lib/labs-preview'
import { brandKeyOf } from '@/lib/ad-watch'
import { cleanRetainer, RETAINER_SEND_DAY_MAX, RETAINER_STATUSES, PAY_PERS, type Retainer, type RetainerStatus, type PayPer } from '@/lib/retainers'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

type Db = ReturnType<typeof createAdminClient>
const anyDb = (db: Db) => db as any
type DbErr = { message?: string; code?: string } | null | undefined

const NOT_SET_UP = 'Retainers needs a database update first: run migration 497 (retainers) in Supabase.'
const missing = (e: DbErr) => !!e && (e.code === '42P01' || (/retainers/.test(String(e.message || '')) && /does not exist|schema cache/i.test(String(e.message || ''))))
const dbError = (e: DbErr) => NextResponse.json({ error: missing(e) ? NOT_SET_UP : (e?.message || 'database error'), needsSql: missing(e) }, { status: missing(e) ? 503 : 500 })
const COLS = 'id, brand_key, brand_name, trybe_brand_id, status, videos_per_month, pay_amount, pay_currency, pay_per, starts_on, ends_on, due_day, deliverables, usage_rights, payment_terms, contact, notes, created_at, updated_at'
/** The trigger the Retainers page records its sends with (lib/brand-deals; /api/attribution 'sent'). */
const PAGE_TRIGGER = 'retainers-page'

type Row = { id: string; brand_key: string; brand_name: string; trybe_brand_id: string | null; status: string; videos_per_month: number | null; pay_amount: number | string | null; pay_currency: string; pay_per: string; starts_on: string | null; ends_on: string | null; due_day: number | null; deliverables: string | null; usage_rights: string | null; payment_terms: string | null; contact: string | null; notes: string | null; created_at: string; updated_at: string }
const toRetainer = (r: Row): Retainer => ({
  id: r.id, brandKey: r.brand_key, brandName: r.brand_name, trybeBrandId: r.trybe_brand_id,
  status: RETAINER_STATUSES.includes(r.status as RetainerStatus) ? r.status as RetainerStatus : 'active',
  videosPerMonth: r.videos_per_month, payAmount: r.pay_amount == null ? null : Number(r.pay_amount), payCurrency: r.pay_currency || 'USD',
  payPer: PAY_PERS.includes(r.pay_per as PayPer) ? r.pay_per as PayPer : 'month',
  startsOn: r.starts_on ? String(r.starts_on).slice(0, 10) : null, endsOn: r.ends_on ? String(r.ends_on).slice(0, 10) : null, dueDay: r.due_day,
  deliverables: r.deliverables, usageRights: r.usage_rights, paymentTerms: r.payment_terms, contact: r.contact, notes: r.notes,
  createdAt: r.created_at, updatedAt: r.updated_at,
})

async function who() {
  const supabase = await createServerClient()
  const auth = await getAuthAndOwner(supabase)
  if ('error' in auth) return { error: auth.error }
  const db = createAdminClient()
  const { data } = await (createAdminClient() as any).from('integrations').select('tier').eq('user_id', auth.ownerId).maybeSingle()
  const tier = String(data?.tier || 'free')
  if (!canUseTrybePreview('attribution_check', tier)) return { error: NextResponse.json({ error: 'Retainers is not open on your plan yet.' }, { status: 403 }) }
  return { ownerId: auth.ownerId as string, db }
}

export async function POST(request: Request) {
  const w = await who()
  if ('error' in w) return w.error
  const { db, ownerId } = w
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const action = String(body.action || '')

  if (action === 'list') {
    const { data, error } = await anyDb(db).from('retainers').select(COLS).eq('user_id', ownerId).order('created_at', { ascending: true }).limit(500)
    if (missing(error)) return NextResponse.json({ retainers: [], ready: false })
    if (error) return dbError(error)
    return NextResponse.json({ retainers: ((data ?? []) as Row[]).map(toRetainer), ready: true })
  }

  if (action === 'save') {
    const c = cleanRetainer(body.retainer)
    if (!c.ok) return NextResponse.json({ error: c.error }, { status: 400 })
    const v = c.value
    const row = {
      brand_key: v.brandKey || brandKeyOf({ brandId: v.trybeBrandId, name: v.brandName }), brand_name: v.brandName, trybe_brand_id: v.trybeBrandId,
      status: v.status, videos_per_month: v.videosPerMonth, pay_amount: v.payAmount, pay_currency: v.payCurrency, pay_per: v.payPer,
      starts_on: v.startsOn, ends_on: v.endsOn, due_day: v.dueDay, deliverables: v.deliverables, usage_rights: v.usageRights,
      payment_terms: v.paymentTerms, contact: v.contact, notes: v.notes, updated_at: new Date().toISOString(),
    }
    const q = v.id
      ? anyDb(db).from('retainers').update(row).eq('id', v.id).eq('user_id', ownerId).select(COLS).maybeSingle()
      : anyDb(db).from('retainers').insert({ ...row, user_id: ownerId }).select(COLS).maybeSingle()
    const { data, error } = await q
    if (error) return dbError(error)
    if (!data) return NextResponse.json({ error: 'That retainer is not known.' }, { status: 404 })
    return NextResponse.json({ retainer: toRetainer(data as Row) })
  }

  if (action === 'delete') {
    const id = typeof body.id === 'string' && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : ''
    if (!id) return NextResponse.json({ error: 'That retainer is not known.' }, { status: 404 })
    const { error } = await anyDb(db).from('retainers').delete().eq('id', id).eq('user_id', ownerId)
    return error ? dbError(error) : NextResponse.json({ ok: true })
  }

  // How many more asks MVP may send on Trybe today (RETAINER_SEND_DAY_MAX in any 24 hours, counted from the
  // asks this page recorded), asked before each send so the cap holds before a message goes, not after.
  if (action === 'room') {
    const since = new Date(Date.now() - 24 * 3600_000).toISOString()
    const { count, error } = await anyDb(db).from('attribution_requests').select('id', { count: 'exact', head: true })
      .eq('user_id', ownerId).eq('trigger', PAGE_TRIGGER).gte('created_at', since)
    if (error) return NextResponse.json({ error: error.message || 'database error' }, { status: 500 })
    const sentToday = count ?? 0
    return NextResponse.json({ sentToday, max: RETAINER_SEND_DAY_MAX, room: Math.max(0, RETAINER_SEND_DAY_MAX - sentToday) })
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
