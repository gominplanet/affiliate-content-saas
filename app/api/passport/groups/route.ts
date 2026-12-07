// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// CRUD for Passport Links groups (migration 292) — the Geniuslink-style buckets
// creators organize their links into and read clicks by.
//   GET    → { ok, groups: [{ id, name, links }] }   (link counts per group)
//   POST   { name }            → create a group
//   PATCH  { id, name }        → rename a group
//   DELETE ?id=<id>            → delete a group (its links become ungrouped)
// Studio + Pro only, same gate as the rest of Passport.
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { canUsePassport } from '@/lib/feature-access'
import { normalizeTier } from '@/lib/tier'
import { cleanGroupName } from '@/lib/passport-links'

export const dynamic = 'force-dynamic'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function gate(supabase: any, userId: string): Promise<boolean> {
  const { data } = await supabase.from('integrations').select('tier').eq('user_id', userId).maybeSingle()
  return canUsePassport(normalizeTier(data?.tier))
}

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!(await gate(supabase, user.id))) return NextResponse.json({ error: 'Passport Links is available on the Pro plan.' }, { status: 403 })

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: groups } = await (supabase as any)
      .from('passport_groups').select('id, name, created_at').eq('user_id', user.id).order('name', { ascending: true })
    // LINK COUNTS ARE COUNTED BY THE DATABASE (review 2026-12-07). They were
    // tallied from one read of every link, and the database answers 1,000 rows
    // at most, so past 1,000 links every group's number came up short. One
    // head count per group (a creator has a handful), and one for ungrouped.
    const list = (groups ?? []) as { id: string; name: string; created_at: string }[]
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const countWhere = async (scope: (q: any) => any): Promise<number | null> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { count, error } = await scope((supabase as any).from('passport_links').select('code', { count: 'exact', head: true }).eq('user_id', user.id))
      return error ? null : (count ?? 0)
    }
    const [ungrouped, ...perGroup] = await Promise.all([
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      countWhere((q: any) => q.is('group_id', null)),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ...list.map((g) => countWhere((q: any) => q.eq('group_id', g.id))),
    ])
    // The page adds these up, so each is a number; a count that could not be
    // read is flagged (countsIncomplete) rather than passed off as complete.
    const countsIncomplete = ungrouped == null || perGroup.some((n) => n == null)
    const out = list.map((g, i) => ({ id: g.id, name: g.name, links: perGroup[i] ?? 0, createdAt: g.created_at }))
    return NextResponse.json({ ok: true, groups: out, ungrouped: ungrouped ?? 0, countsIncomplete })
  } catch {
    return NextResponse.json({ ok: true, groups: [], ungrouped: 0 })
  }
}

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!(await gate(supabase, user.id))) return NextResponse.json({ error: 'Passport Links is available on the Pro plan.' }, { status: 403 })

  const body = await request.json().catch(() => ({})) as { name?: string }
  const name = cleanGroupName(body.name)
  if (!name) return NextResponse.json({ error: 'Give the group a name.' }, { status: 400 })
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any)
      .from('passport_groups').insert({ user_id: user.id, name }).select('id, name').maybeSingle()
    if (error) {
      // Unique index (user_id, lower(name)) → duplicate name.
      if (error.code === '23505' || /duplicate|unique/i.test(error.message || '')) {
        return NextResponse.json({ error: 'You already have a group with that name.' }, { status: 409 })
      }
      return NextResponse.json({ error: 'Could not create the group.' }, { status: 500 })
    }
    return NextResponse.json({ ok: true, group: { id: data.id, name: data.name, links: 0 } })
  } catch {
    return NextResponse.json({ error: 'Could not create the group.' }, { status: 500 })
  }
}

export async function PATCH(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!(await gate(supabase, user.id))) return NextResponse.json({ error: 'Passport Links is available on the Pro plan.' }, { status: 403 })

  const body = await request.json().catch(() => ({})) as { id?: string; name?: string }
  const id = (body.id || '').trim()
  const name = cleanGroupName(body.name)
  if (!id || !name) return NextResponse.json({ error: 'A group id and a new name are required.' }, { status: 400 })
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any)
      .from('passport_groups').update({ name }).eq('user_id', user.id).eq('id', id)
    if (error) {
      if (error.code === '23505' || /duplicate|unique/i.test(error.message || '')) {
        return NextResponse.json({ error: 'You already have a group with that name.' }, { status: 409 })
      }
      return NextResponse.json({ error: 'Could not rename the group.' }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Could not rename the group.' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!(await gate(supabase, user.id))) return NextResponse.json({ error: 'Passport Links is available on the Pro plan.' }, { status: 403 })

  const id = (new URL(request.url).searchParams.get('id') || '').trim()
  if (!id) return NextResponse.json({ error: 'Which group?' }, { status: 400 })
  try {
    // Links keep existing; their group_id resets to null via the FK (ON DELETE SET NULL).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any).from('passport_groups').delete().eq('user_id', user.id).eq('id', id)
    if (error) return NextResponse.json({ error: 'Could not delete the group.' }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Could not delete the group.' }, { status: 500 })
  }
}
