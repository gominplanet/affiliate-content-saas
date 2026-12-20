/**
 * Link in Bio — tile CRUD.
 *   POST   { title, url, image_url? }        → add a manual tile
 *   PATCH  { order: [id,...] }               → reorder
 *   PATCH  { id, hidden?/title?/url?/image_url? } → edit one tile
 *   DELETE { id }                            → remove a tile
 *
 * Owner-only via RLS. Manual tiles have asin = null.
 */
import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { resolveCloakedLinkDetailed, cloakFallbackNote } from '@/lib/link-cloak'
import { asinFromAmazonUrl } from '@/lib/product-link'

export const runtime = 'nodejs'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function ownPage(sb: any, userId: string) {
  const { data } = await sb.from('link_pages').select('id').eq('user_id', userId).maybeSingle()
  return data?.id as string | undefined
}

const cleanUrl = (u: string) => {
  const t = (u || '').trim()
  if (!t) return null
  return /^https?:\/\//i.test(t) ? t : `https://${t}`
}

/**
 * Turn ANY pasted product link into the creator's own tracked affiliate link,
 * using their ONE chosen Link style (Passport geo-routes, Geniuslink wraps, Bitly
 * shortens, Direct keeps it). Also returns the ASIN when derivable (stored for
 * tracking / CC matching), and what happened when the style could not be
 * applied, so the page can say it rather than show a plain link as done.
 *
 * THE CREATOR'S TAG GOES ON FIRST (review 2026-12-07). A pasted amazon.com
 * product link was handed to the cloaker as pasted, and Direct and Bitly keep
 * the destination as it is, so a raw link (or one carrying somebody else's tag)
 * went on the tile and its clicks earned nothing for the creator. It is now
 * rebuilt as amazon.com/dp/<ASIN>?tag=<their tag>, the link every other tile
 * path builds (lib/link-bio-import, the sync route). Other Amazon stores keep
 * their own address: rebuilding them on amazon.com would change the store.
 */
type Cloaked =
  | { ok: true; url: string; asin: string | null; note: string | null }
  | { ok: false; error: string }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function autoCloakLink(sb: any, userId: string, url: string, title: string): Promise<Cloaked> {
  const asin = asinFromAmazonUrl(url) || null
  if (/(^|\.)geni\.us\//i.test(url)) return { ok: true, url, asin, note: null } // already a Geniuslink — leave it
  let destination = url
  let tagNote: string | null = null
  if (asin && /^https?:\/\/(www\.|smile\.)?amazon\.com\//i.test(url)) {
    const { data: ig } = await sb.from('integrations').select('amazon_associates_tag').eq('user_id', userId).maybeSingle()
    const tag = ((ig?.amazon_associates_tag as string | null) || '').trim()
    if (tag) destination = `https://www.amazon.com/dp/${asin}?tag=${encodeURIComponent(tag)}`
    else tagNote = 'No Amazon Associates tag is saved on your account, so this Amazon link carries no tag of yours and its clicks will not earn. Add your tag under Your setup, then add the tile again.'
  }
  const r = await resolveCloakedLinkDetailed({
    supabase: sb, userId, destination, asin,
    channel: 'linkbio', source: 'linkbio', label: title,
  })
  if (r.reason === 'passport-unsafe-destination') {
    return { ok: false, error: 'That address cannot be used for a product tile: Passport only forwards to a normal public store or product page. Paste the store\'s own https page.' }
  }
  const styleNote = r.cloaked
    ? null
    : asin
      ? cloakFallbackNote(r)
      : 'Your link style could not be applied to this link, so the tile uses the link exactly as you pasted it.'
  return { ok: true, url: r.url || destination, asin, note: [tagNote, styleNote].filter(Boolean).join(' ') || null }
}

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any
  const pageId = await ownPage(sb, user.id)
  if (!pageId) return NextResponse.json({ error: 'Create your page first.' }, { status: 400 })

  const body = await request.json().catch(() => ({})) as { title?: string; url?: string; image_url?: string; kind?: string; icon?: string; subtitle?: string; badge?: string; code?: string }
  const title = (body.title || '').trim().slice(0, 120)
  const url = cleanUrl(body.url || '')
  if (!title || !url) return NextResponse.json({ error: 'A title and a link are required.' }, { status: 400 })
  const kind = body.kind === 'link' ? 'link' : body.kind === 'ad' ? 'ad' : 'product'

  // Product tiles: auto-wrap the pasted link in the creator's own Geniuslink so
  // they don't have to paste a geni.us link themselves — any Amazon/affiliate
  // URL becomes their tracked affiliate link. Social "link" + sponsor "ad" tiles
  // link out as-is (an ad points at the sponsor's own destination).
  let finalUrl = url
  let asin: string | null = null
  let linkNote: string | null = null
  if (kind === 'product') {
    // ONE TILE PER PRODUCT (UNIQUE (page_id, asin), migration 190). Said in
    // words before anything is minted, rather than the database's own
    // "duplicate key value violates unique constraint" after.
    const pastedAsin = asinFromAmazonUrl(url)
    if (pastedAsin) {
      const { data: dup } = await sb.from('link_page_items').select('title').eq('page_id', pageId).eq('asin', pastedAsin.toUpperCase()).limit(1).maybeSingle()
      if (dup) return NextResponse.json({ error: `That product is already on your page${dup.title ? ` as "${String(dup.title).slice(0, 60)}"` : ''}, so nothing was added.` }, { status: 409 })
    }
    const wrapped = await autoCloakLink(sb, user.id, url, title)
    if (!wrapped.ok) return NextResponse.json({ error: wrapped.error }, { status: 400 })
    finalUrl = wrapped.url
    asin = wrapped.asin
    linkNote = wrapped.note
  }

  const { data: last } = await sb.from('link_page_items').select('position').eq('page_id', pageId)
    .order('position', { ascending: false }).limit(1).maybeSingle()
  const position = (last?.position ?? -1) + 1

  const { data, error } = await sb.from('link_page_items').insert({
    page_id: pageId, user_id: user.id, kind, title, url: finalUrl,
    ...(asin ? { asin } : {}),
    image_url: (body.image_url || '').trim() || null,
    icon: kind === 'link' ? ((body.icon || '').trim() || 'link') : null,
    subtitle: (body.subtitle || '').trim() || null,
    ...(kind === 'ad' ? { badge: (body.badge || '').trim() || null, code: (body.code || '').trim() || null } : {}),
    source: 'manual', position,
  }).select('*').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // linkNote: set when the tile's link is not what the creator's link style
  // would make (no tag saved, or the style could not be applied).
  return NextResponse.json({ ok: true, item: data, linkNote })
}

export async function PATCH(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any

  const body = await request.json().catch(() => ({})) as {
    order?: string[]; id?: string; hidden?: boolean; in_story?: boolean; clearStory?: boolean; title?: string; url?: string; image_url?: string; subtitle?: string; badge?: string; code?: string
  }

  // Bulk: clear the whole "in my story" section (e.g. after 24h stories expire).
  if (body.clearStory) {
    await sb.from('link_page_items').update({ in_story: false }).eq('user_id', user.id).eq('in_story', true)
    return NextResponse.json({ ok: true })
  }

  // Reorder: write new positions in the given order.
  if (Array.isArray(body.order)) {
    const ids = body.order.filter((x) => typeof x === 'string').slice(0, 200) // clamp: no unbounded fan-out
    await Promise.all(ids.map((id, i) =>
      sb.from('link_page_items').update({ position: i }).eq('id', id).eq('user_id', user.id)))
    return NextResponse.json({ ok: true })
  }

  // Edit one tile.
  if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const patch: Record<string, unknown> = {}
  if (body.hidden !== undefined) patch.hidden = !!body.hidden
  if (body.in_story !== undefined) patch.in_story = !!body.in_story
  if (body.title !== undefined) patch.title = (body.title || '').trim().slice(0, 120)
  let linkNote: string | null = null
  if (body.url !== undefined) {
    const u = cleanUrl(body.url)
    if (u) {
      // A product tile's new link gets the creator's tag and link style, as
      // on add, and its ASIN follows the link (overnight audit, 2026-12-20):
      // the edit saved the raw link and kept the old ASIN, so a tile changed
      // to a short link still said "Buy now from Amazon".
      const { data: cur } = await sb.from('link_page_items').select('kind, title, url, page_id, asin').eq('id', body.id).eq('user_id', user.id).maybeSingle()
      if (!cur) return NextResponse.json({ error: 'That tile was not found.' }, { status: 404 })
      if (cur.kind === 'product' && u !== cur.url) {
        const newAsin = asinFromAmazonUrl(u)
        if (newAsin && newAsin.toUpperCase() !== String(cur.asin || '').toUpperCase()) {
          const { data: dup } = await sb.from('link_page_items').select('title').eq('page_id', cur.page_id).eq('asin', newAsin.toUpperCase()).neq('id', body.id).limit(1).maybeSingle()
          if (dup) return NextResponse.json({ error: `That product is already on your page${dup.title ? ` as "${String(dup.title).slice(0, 60)}"` : ''}, so the tile was not changed.` }, { status: 409 })
        }
        const wrapped = await autoCloakLink(sb, user.id, u, String(patch.title || cur.title || ''))
        if (!wrapped.ok) return NextResponse.json({ error: wrapped.error }, { status: 400 })
        patch.url = wrapped.url
        patch.asin = wrapped.asin
        linkNote = wrapped.note
      } else {
        patch.url = u
      }
    }
  }
  if (body.image_url !== undefined) patch.image_url = (body.image_url || '').trim() || null
  if (body.subtitle !== undefined) patch.subtitle = (body.subtitle || '').trim() || null
  if (body.badge !== undefined) patch.badge = (body.badge || '').trim() || null
  if (body.code !== undefined) patch.code = (body.code || '').trim() || null
  if (!Object.keys(patch).length) return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 })

  const { data, error } = await sb.from('link_page_items').update(patch).eq('id', body.id).eq('user_id', user.id).select('*').maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, item: data, linkNote })
}

export async function DELETE(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any
  const body = await request.json().catch(() => ({})) as { id?: string }
  if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const { error } = await sb.from('link_page_items').delete().eq('id', body.id).eq('user_id', user.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
