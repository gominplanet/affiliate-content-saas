// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// The sales page's Top 100 strip, read on the server (lib/trybe-strip): MVP's
// saved Top 100 days and its copy of each brand, kept twenty minutes. What
// leaves here carries no brand name, id or website. A read that fails gives
// no strip, and the page draws without it.

import { createAdminClient } from '@/lib/supabase/admin'
import { buildBoard, BOARD_DAYS, type SavedDay } from '@/lib/trybe-topboard'
import { topDayKey, type TopDay } from '@/lib/trybe-topdays'
import { stripItem, stripOf, type StripItem } from '@/lib/trybe-strip'

let cache: { at: number; out: { date: string | null; items: StripItem[] } } | null = null

export async function readTopStrip(): Promise<{ date: string | null; items: StripItem[] }> {
  if (cache && Date.now() - cache.at < 20 * 60_000) return cache.out
  try {
    const admin = createAdminClient() as any // eslint-disable-line @typescript-eslint/no-explicit-any
    const since = topDayKey(new Date(Date.now() - (BOARD_DAYS + 3) * 86_400_000).toISOString())
    const { data, error } = await admin.from('trybe_directory_meta').select('key, value').like('key', 'top:%').gte('key', since).order('key', { ascending: true }).limit(BOARD_DAYS + 6)
    if (error) return { date: null, items: [] }
    const saved: SavedDay[] = ((data || []) as Array<{ key: string; value: unknown }>)
      .map((r) => ({ date: r.key.replace(/^top:/, ''), day: r.value as TopDay }))
      .filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.date) && !!x.day && typeof x.day === 'object' && !!(x.day as { brands?: unknown }).brands)
    if (!saved.length) return { date: null, items: [] }
    const board = buildBoard(saved)
    const inToday = board.brands.filter((b) => b.today != null).sort((a, b) => (a.today as number) - (b.today as number)).slice(0, 40)
    const rows = new Map<string, Record<string, unknown>>()
    const ids = inToday.map((b) => b.id)
    for (let i = 0; i < ids.length; i += 100) {
      const { data: d } = await admin.from('trybe_directory').select('*').in('brand_id', ids.slice(i, i + 100))
      for (const r of (d || []) as Array<Record<string, unknown>>) rows.set(String(r.brand_id), r)
    }
    const out = { date: saved[saved.length - 1].date, items: stripOf(inToday.map((b) => (rows.has(b.id) ? stripItem(b, rows.get(b.id)!) : null))) }
    cache = { at: Date.now(), out }
    return out
  } catch {
    return { date: null, items: [] }
  }
}
