/**
 * POST /api/campaigns/outreach
 *
 * Bearer-token authed (the SCOUT extension calls this from amazon.com and has
 * no dashboard cookie — same auth as /api/campaigns/ingest). Given a Creator
 * Connections campaign's context (brand, product, brief), it drafts a warm,
 * personalized DIRECT MESSAGE the creator can review and send to the brand from
 * Amazon's own "Message Brand" chat. Chat-length (≤ ~900 chars for Amazon's 1000
 * cap), no email subject. Personalization is pulled from the creator's Brand
 * Profile (media kit, link hub, niche). EVERY PAID TIER, not Pro-only as this
 * line used to say: the gate is tierAllowsCampaigns, which is tierAllowsFinders,
 * which passes Creator, Amazon, Studio and Pro.
 *
 * DELIBERATELY UNCAPPED. There is no per-month check here and there should not
 * be: the bulk modal drafts ONE message and fills each brand's product into it,
 * saved templates re-send with no drafting at all, and the send happens on
 * Amazon. Counting drafts would cap something the creator can already do by
 * hand. The monthly figure on the pricing page belongs to
 * /api/collaborations/generate, the separate long-form Brand Deals EMAIL tool.
 * Two features, two writers, one cap.
 *
 * Human-in-the-loop by design: this only DRAFTS. SCOUT places the text in the
 * box; the creator reviews and clicks Amazon's Send.
 */
import { outreachNiche } from '@/lib/outreach-niche'
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createServerClient } from '@/lib/supabase/server'
import { createAnthropicClient } from '@/lib/anthropic'
import { scrubBanned, BANNED_RULE } from '@/lib/scrub'
import { recordUsage, usageFromAnthropic } from '@/lib/ai-usage'
import { tierAllowsCampaigns, normalizeTier, type Tier } from '@/lib/tier'
import { spendGate } from '@/lib/ai-spend'
import { retainerAsk, retainerCommit, amountIn, mentionsRetainer } from '@/lib/retainer-ask'

export const maxDuration = 60

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS })
}

interface OutreachOptions {
  includeAsin?: boolean
  includeLinks?: boolean
  requestSample?: boolean
  shareAddress?: boolean
  address?: string
  offerBannerAds?: boolean
  offerLivestream?: boolean
  /** Ask whether the brand offers monthly retainers (Seb, 2026-12-17), no amounts. */
  askRetainer?: boolean
  /** The videos a month the creator could commit to, said in that question. */
  retainerCommit?: number | string
}

interface OutreachBody {
  brand?: string
  product?: string
  asin?: string
  commissionPct?: number
  brief?: string
  options?: OutreachOptions
  extraNotes?: string
  /** 'cc' (default) = Amazon Creator Connections message group. 'direct' = one
   *  cohesive message to send a brand directly (Levanta / PartnerBoost). */
  channel?: 'cc' | 'direct'
  /** For 'direct' — the network the creator found the brand on (flavor only). */
  network?: string
  /** Bulk reusable template: draft ONE message group with literal [[PRODUCT]] /
   *  [[ASIN]] tokens the bulk sender swaps per brand. Neutral greeting, no brand,
   *  no commission. cc channel only. */
  template?: boolean
}

export async function POST(request: Request) {
  try {
    // Session-authed: the MVP dashboard's Message Brand flow calls this with its
    // cookie, gets the draft, and the SCOUT bridge places the text in Amazon's
    // chat box. (The old token-authed path — the extension drafting directly
    // from amazon.com — was retired with the ingest token in 2026-08.)
    const admin = createAdminClient()
    let userId: string | null = null
    let tier: Tier = 'trial'
    {
      const supabase = await createServerClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401, headers: CORS })
      userId = user.id
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: intRow } = await admin.from('integrations').select('tier').eq('user_id', user.id).single()
      tier = normalizeTier((intRow as { tier?: string } | null)?.tier) as Tier
    }
    if (!tierAllowsCampaigns(tier)) {
      return NextResponse.json({ error: 'Brand messaging is a Pro feature.' }, { status: 403, headers: CORS })
    }

    const gate = await spendGate(userId, tier)
    if (gate) return gate

    const body = await request.json().catch(() => ({})) as OutreachBody
    const brandRaw = (body.brand || '').toString().trim()
    // Guard against greeting the PRODUCT as the brand. A product-title-looking
    // value (long, or full of specs / model numbers) is NOT a brand — drop it so
    // the greeting stays neutral ("Hi there,") instead of "Hey <product> team".
    const looksLikeProduct = (s: string) =>
      s.length > 40 || /\d{3,}/.test(s) || /\b(up to|for (home|large|small|the)|pack of|\d+\s?(ft|sq ?ft|oz|ml|l|w|watt|inch|"|cm|mm|pcs|count|pack))\b/i.test(s)
    // Bulk reusable template: one draft, sent to many brands. Force neutral,
    // brand-agnostic content with literal tokens the sender fills per brand.
    const template = body.template === true
    const brand = template ? '' : (brandRaw && !looksLikeProduct(brandRaw) ? brandRaw : '')
    const product = template ? '[[PRODUCT]]' : (body.product || '').toString().trim()
    const asin = template ? '[[ASIN]]' : (body.asin || '').toString().trim().toUpperCase()
    const brief = template ? '' : (body.brief || '').toString().trim().slice(0, 3000)
    const commissionPct = template ? null : (typeof body.commissionPct === 'number' && isFinite(body.commissionPct) ? body.commissionPct : null)
    const channel: 'cc' | 'direct' = body.channel === 'direct' ? 'direct' : 'cc'
    const network = (body.network || '').toString().trim().slice(0, 40)
    if (!brand && !product) {
      return NextResponse.json({ error: 'Need a brand or product to draft a message' }, { status: 400, headers: CORS })
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: brand_ } = await admin.from('brand_profiles').select('*').eq('user_id', userId).single()
    const bp = (brand_ || {}) as Record<string, unknown>
    const s = (k: string) => { const v = bp[k]; return typeof v === 'string' && v.trim() ? v.trim() : '' }
    const creatorName = s('brand_name') || s('creator_name') || s('display_name')
    const mediaKit = s('media_kit_url')
    const linkHub = s('linktree_url') || s('website_url')
    const youtube = s('youtube_url') || s('youtube_channel')
    // Which niche, if any, the message names (lib/outreach-niche): the ticked
    // categories, the Brand page niche when none are ticked, or nothing at all
    // when the creator chose "Don't mention a niche or category".
    const nicheLine = outreachNiche(bp)

    // Saved Outreach Profile (migration 155) — the creator's reusable template
    // pieces. These are USER-PROVIDED real facts (they typed them), so the draft
    // may use them verbatim; they are NOT "invented". They take priority over the
    // generic brand fields and drive the OINK-style multi-message structure.
    const op = (bp['outreach_profile'] && typeof bp['outreach_profile'] === 'object') ? (bp['outreach_profile'] as Record<string, unknown>) : {}
    const ops = (k: string) => { const v = op[k]; return typeof v === 'string' && v.trim() ? v.trim() : '' }
    const opStorefront = ops('storefrontUrl')
    const opShipName = ops('shipName')
    const opShipAddress = ops('shipAddress')
    const opPhone = ops('phone')
    const opEmail = ops('email')
    const opSignoff = ops('signoff')

    const facts: string[] = []
    if (ops('greetingStyle')) facts.push(`Preferred greeting style (open with this): ${ops('greetingStyle')}`)
    if (ops('intro')) facts.push(`Who I am / credibility (TRUE — use it): ${ops('intro')}`)
    else if (creatorName) facts.push(`Creator/brand name: ${creatorName}`)
    if (ops('offer')) facts.push(`What I offer brands: ${ops('offer')}`)
    if (nicheLine.fact) facts.push(nicheLine.fact)
    if (mediaKit) facts.push(`Media kit: ${mediaKit}`)
    if (ops('linktree') || linkHub) facts.push(`Portfolio / work samples: ${ops('linktree') || linkHub}`)
    if (ops('youtube') || youtube) facts.push(`YouTube: ${ops('youtube') || youtube}`)
    if (ops('blog')) facts.push(`Blog: ${ops('blog')}`)
    if (opStorefront) facts.push(`My Amazon storefront: ${opStorefront}`)
    if (opEmail) facts.push(`My email: ${opEmail}`)
    if (opSignoff) facts.push(`Sign off as: ${opSignoff}`)

    const campaign: string[] = []
    if (brand) campaign.push(`Brand: ${brand}`)
    if (product) campaign.push(`Product / campaign: ${product}`)
    if (asin) campaign.push(`ASIN: ${asin}`)
    if (commissionPct != null) campaign.push(`Commission offered: ${commissionPct}%`)
    if (brief) campaign.push(`Campaign brief:\n${brief}`)

    // What the creator ticked in the compose modal — the specific asks/offers to
    // weave in (their proven levers for getting brand replies).
    const o = (body.options || {}) as OutreachOptions
    const asks: string[] = []
    // Msg 2 — the base offer is always present (this IS an outreach); the ASIN +
    // any extra offers ride the SAME product message.
    asks.push(channel === 'direct'
      ? 'Offer authentic video/content that promotes their product to my audience through my affiliate links.'
      : 'Offer authentic video/content that drives their Creator Connections sales.')
    if (o.includeAsin !== false && asin) asks.push(`In the PRODUCT message, name the product and quote its ASIN (${asin}) once.`)
    if (o.offerLivestream) asks.push('In the offer, also mention we can feature the product in a livestream.')
    if (o.offerBannerAds) asks.push('In the offer, also mention bonus homepage / banner-ad placement on our site.')
    // Msg 3 — the "see our work" links message (toggle it off to skip it).
    if (o.includeLinks === false) asks.push('Do NOT include the "see our work" / links message (skip that message entirely).')
    else asks.push('Include the "see our work" message with my portfolio / YouTube / blog / media-kit / storefront links.')
    // Msg 4 — sample request + exact NAME/ADDRESS on their own lines. Prefer the
    // per-message address, else the saved profile's. Skip the whole message when
    // neither a sample nor an address is wanted.
    const shipAddr = (o.address || '').trim() || opShipAddress
    const wantSample = o.requestSample || o.shareAddress
    if (o.requestSample) asks.push('Politely request a free product sample to review firsthand.')
    if (wantSample && shipAddr) {
      asks.push(`In the SHIPPING message, give the EXACT name + address (+ phone) on their OWN lines: ${opShipName ? `NAME: ${opShipName}. ` : ''}ADDRESS: ${shipAddr}.${opPhone ? ` TELEPHONE: ${opPhone}.` : ''}`)
    } else if (o.shareAddress) {
      asks.push('Say you are happy to share a shipping address for a sample.')
    }
    if (!wantSample) asks.push('Do NOT include a sample-request / shipping message (skip that message entirely).')
    // Msg 5: THE RETAINER QUESTION (Seb, 2026-12-17: "retainers is what creators that have been making videos for
    // brands after a while will want to be able to ask about to different brands"). Ask, no amounts: the brand says
    // its terms (lib/retainer-ask), checked on the draft below.
    const askRetainer = channel !== 'direct' && o.askRetainer === true
    if (askRetainer) asks.push(`In the CLOSE message, before the sign-off, ${retainerAsk(retainerCommit(o.retainerCommit))}. Ask it as a question, once, and nowhere else; it never claims past work together.`)
    const extraNotes = (body.extraNotes || '').toString().trim().slice(0, 500)
    if (extraNotes) asks.push(`Also weave in: ${extraNotes}`)
    if (nicheLine.rule) asks.push(nicheLine.rule)
    if (template) {
      asks.push('THIS IS A REUSABLE TEMPLATE sent to MANY different brands. In the PRODUCT message, write the product name as the literal token [[PRODUCT]] and its ASIN as the literal token [[ASIN]] — copy those tokens EXACTLY, character for character. Do NOT invent, name, or describe a specific product, and do NOT name any brand. Greet neutrally ("Hi there,").')
    }

    // DIRECT channel (Levanta / PartnerBoost) — ONE cohesive message the creator
    // pastes into the brand's contact/message form. No Amazon Creator Connections.
    const systemDirect = `You draft a warm, professional brand-outreach message a creator sends DIRECTLY to a brand${network ? ` (found via ${network})` : ''} — pasted into the brand's contact form / message box / email. It is ONE cohesive message, NOT a message group.

Write ONE message that:
- Opens with the given greeting style (or "Hi <Brand> team," when a brand name is given; if none, a neutral "Hi there,"). NEVER greet with the product name.
- Says who the creator is + real credibility, ONLY from the creator facts.
- Names the specific product and says clearly what the creator will create for them: authentic video/content that drives sales through the creator's affiliate links (mention the commission only if given).
- Points the brand to where they can see the creator's work (the portfolio / YouTube / blog / media-kit / storefront links given), in a short line.
- If a sample is requested or an address is given: politely request a free sample and give the EXACT name + address (+ phone) on their own lines.
- Closes warmly hoping for a long-term collaboration; sign off with my name and email if given.

Rules:
- ONE message, ≤ 1800 characters, plain text, first person. No subject line, no "Dear", no message-group markers.
- NEVER mention "Amazon Creator Connections" or "Creator Connections" — this is a DIRECT brand partnership.
- NEVER invent credibility, follower counts, sales, or any claim beyond the facts given.
- No markdown, no bullet lists, no emojis unless natural.
${BANNED_RULE}
Output ONLY the message text — nothing else.`

    const system = `You draft a warm, professional brand-outreach a creator sends inside Amazon Creator Connections' "Message Brand" chat. Not an email: no subject line, no "Dear", no signature block.

CRITICAL — Amazon's chat sends a MESSAGE GROUP: several short messages in a row, NOT one block. Separate each message with a line containing EXACTLY:
---- Add to Message Group ----
Put that marker line ONLY between messages, never inside one.

NO REPEATED INFO — this is the most important rule. Each fact belongs to EXACTLY ONE message. Do NOT repeat the product name, the ASIN, the credibility, the links, or the shipping address in more than one message. If it's in message 2, it must NOT reappear in message 1, 3, 4 or 5.

Produce up to 5 messages in THIS exact order (skip a message AND its marker if you genuinely have nothing real for it):

Message 1 — WHO WE ARE: greeting + who we are + our credibility, ONLY from the creator facts. Use "Hi <Brand> team," / the given greeting style ONLY when a brand name is provided (replace any {brand} placeholder with it). If NO brand name is given, greet NEUTRALLY ("Hi there," / "Hey there,") — NEVER greet with the product name. NO product, NO ASIN, NO links, NO address here.
---- Add to Message Group ----
Message 2 — THE PRODUCT + OFFER: name the specific product and quote its ASIN ONCE, and say clearly what we'll create for them (authentic video/content that drives their Creator Connections sales; mention the commission if given). NO credibility, NO links, NO address here.
---- Add to Message Group ----
Message 3 — OUR WORK: where the brand can see samples of our work — the portfolio / YouTube / blog / media-kit / storefront links given, with a short line. Links ONLY here. NO product, NO address here.
---- Add to Message Group ----
Message 4 — THE ASK + SHIPPING (only if a sample is requested or an address is given): politely request a sample, and give the EXACT name + address (+ phone) to ship to, clearly labelled on their own lines ("NAME: …" / "ADDRESS: …"). Do NOT restate the product or ASIN here.
---- Add to Message Group ----
Message 5 — CLOSE: a warm thank-you + hope for a long-term collaboration + sign off with my name and email if given.

Rules:
- Each message ≤ 900 characters, plain text, first person.
- NEVER invent credibility, follower counts, sales, or any claim beyond the facts given.
- No markdown, no bullet lists, no emojis unless natural.
${BANNED_RULE}
Output ONLY the message text (with the marker lines) — nothing else.`

    const userMsg = `Write the message group.\n\n--- CREATOR (who is sending) ---\n${facts.join('\n') || '(minimal profile — keep credibility generic and honest)'}\n\n--- CAMPAIGN (who they're messaging) ---\n${campaign.join('\n')}\n\n--- INCLUDE THESE (place each into the RIGHT message per the 5-message structure; never repeat a fact across messages) ---\n${asks.length ? asks.map(a => `- ${a}`).join('\n') : '- A simple, warm offer to collaborate.'}`

    const client = createAnthropicClient()
    const msg = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 1100, // a few short messages + the group markers
      system: channel === 'direct' ? systemDirect : system,
      messages: [{ role: 'user', content: userMsg }],
    })
    try {
      const u = usageFromAnthropic(msg)
      recordUsage({ userId, tier, feature: 'campaign_outreach', model: 'claude-sonnet-4-6', input: u.input, output: u.output })
    } catch { /* usage tracking is best-effort */ }

    let text = (msg.content as Array<{ type: string; text?: string }>)
      .map(b => (b.type === 'text' && typeof b.text === 'string') ? b.text : '')
      .join('')
      .trim()
    text = scrubBanned(text)
    // DIRECT channel → one message, no group markers. Cap generously and return.
    if (channel === 'direct') {
      const single = (text.length > 2500 ? text.slice(0, 2500) : text).trim()
      if (!single) return NextResponse.json({ error: 'Draft came back empty — try again' }, { status: 502, headers: CORS })
      return NextResponse.json({ ok: true, message: single }, { headers: CORS })
    }
    // The draft is a MESSAGE GROUP separated by "---- Add to Message Group ----".
    // Amazon caps EACH message at 1000 chars, so enforce the cap PER SEGMENT
    // (word-boundary), not on the whole thing — a whole-text chop would truncate
    // mid-group and drop the address/close. Then rejoin with the marker.
    const MARK = '---- Add to Message Group ----'
    const capSeg = (seg: string): string => {
      const s = seg.trim()
      if (s.length <= 950) return s
      let cut = s.slice(0, 950)
      const lastSpace = cut.lastIndexOf(' ')
      if (lastSpace > 500) cut = cut.slice(0, lastSpace)
      return cut
    }
    text = text
      .split(/\s*-{2,}\s*add to message group\s*-{2,}\s*/i)
      .map(capSeg)
      .filter(Boolean)
      .join(`\n\n${MARK}\n\n`)
    if (!text) return NextResponse.json({ error: 'Draft came back empty — try again' }, { status: 502, headers: CORS })
    // The retainer question names no amount; a draft whose question does is not used, and a draft that left the
    // question out says so, so it never looks like one that asked.
    if (askRetainer) {
      const asking = text.split(MARK).filter(mentionsRetainer)
      const money = asking.map(amountIn).find(Boolean)
      if (money) return NextResponse.json({ error: `The draft named an amount (${money}) in the retainer question, so MVP did not use it. Press Regenerate.` }, { status: 502, headers: CORS })
      if (!asking.length) return NextResponse.json({ ok: true, message: text, warn: 'This draft left out the retainer question. Press Regenerate, or add it to the last message yourself.' }, { headers: CORS })
    }

    return NextResponse.json({ ok: true, message: text }, { headers: CORS })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    return NextResponse.json({ error: msg }, { status: 500, headers: CORS })
  }
}
