// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// POST /api/social-launch-kit/generate  { platform: 'facebook' | 'pinterest', niche? }
//
// niche (Facebook Group): a kit for ONE niche Group, like Kitchen, saved in
// its own slot so a creator can make one per niche. The brand still sets the
// voice; the niche sets what the Group is about.
//
// Generates ready-to-paste profile copy — names, @handles, short + long bio,
// category, search keywords, a first post, and (Pinterest) starter boards —
// personalized from the user's Brand Profile and LEARN voice. Text only; the
// banner + avatar come from /api/social-launch-kit/image.

import { NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createServerClient } from '@/lib/supabase/server'
import { spendGate } from '@/lib/ai-spend'
import { creatorVoiceBlock } from '@/lib/creator-voice'
import { scrubBanned, BANNED_RULE } from '@/lib/scrub'
import { recordAnthropicUsage } from '@/lib/ai-usage'
import { writerDeclined } from '@/lib/blog-writer'
import { toUserMessage } from '@/lib/friendly-error'
import { LAUNCH_PLATFORMS, kitSlot, cleanNiche, NICHE_KIT_PLATFORMS, type LaunchPlatform, type SocialKit } from '@/lib/social-launch-kit'
import { tierAllowsFinders, type Tier } from '@/lib/tier'
import { getDefaultSite } from '@/lib/wordpress-sites'
import { nicheKitUsage, nicheKitLimitMessage, recordNicheKit, NICHE_KITS_PER_MONTH } from '@/lib/niche-kit-limit'

export const maxDuration = 120

// Opus 5.5 since 2026-12-20 (Seb), moved from Opus 4.8 with the blog writer:
// $4/$20 against $5/$25. Opus 5 writes the kit when Opus 5.5 declines it (its
// biology safety check can trip on a supplement or skincare niche by mistake).
const KIT_MODEL = 'claude-opus-5-5'
const KIT_FALLBACK_MODEL = 'claude-opus-5'

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json().catch(() => ({})) as { platform?: string; niche?: string }
  const platform = body.platform as LaunchPlatform
  const spec = platform ? LAUNCH_PLATFORMS[platform] : undefined
  if (!spec) return NextResponse.json({ error: 'Unknown platform' }, { status: 400 })
  const niche = NICHE_KIT_PLATFORMS.includes(platform) ? cleanNiche(body.niche) : null
  // The saved slot: 'facebook_group:kitchen' for a niche Group, else the platform.
  const slot = kitSlot(platform, niche)

  const { data: intRow } = await supabase.from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
  const tier = (intRow?.tier as Tier) ?? 'trial'
  // Graduated out of Labs 2026-07-08 → available on any PAID plan (not Trial).
  if (!tierAllowsFinders(tier)) {
    return NextResponse.json({ error: 'The Social Launch Kit comes with MVP Affiliate Pro.' }, { status: 403 })
  }
  // Per-site (per-profile): a multi-site creator gets a separate kit for each
  // site. The kit already personalizes from the ACTIVE site's identity, so we key
  // storage + the one-shot lock on the active site too. Legacy (no sites) → null.
  const site = await getDefaultSite(supabase, user.id)
  const siteId = site && site.id !== 'legacy' ? (site.id as string) : null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const scope = (q: any) => (siteId ? q.eq('site_id', siteId) : q.is('site_id', null))

  // ONE generation per slot PER SITE for everyone except admins (each niche
  // Group is its own slot, so a new niche always gets its kit). Once a kit is
  // saved, regenerating is admin-only — the saved kit stays on the page to use anytime.
  const isAdmin = tier === 'admin'
  if (!isAdmin) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: existingKit } = await scope((supabase as any).from('social_launch_kits')
      .select('kit').eq('user_id', user.id).eq('platform', slot)).maybeSingle()
    if (existingKit?.kit) {
      return NextResponse.json({
        error: niche ? `You've already made the ${niche} Group kit. It's saved on the page to use anytime. Pick another niche for a new Group.` : 'You\'ve already generated this kit. It\'s saved on the page to use anytime — regenerating is available to admins only.',
        locked: true,
      }, { status: 403 })
    }
  }

  // Five new niche Group kits a month (lib/niche-kit-limit). Checked after
  // the already-made lock, so reopening a kit you have never counts.
  let nicheUsedBefore: number | null = null
  if (niche && !isAdmin) {
    const usage = await nicheKitUsage(user.id)
    nicheUsedBefore = usage.used
    if (usage.left <= 0) return NextResponse.json({ error: nicheKitLimitMessage(), nicheLimit: true, nicheKits: usage }, { status: 429 })
  }

  const gate = await spendGate(user.id, tier)
  if (gate) return gate

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: brand } = await (supabase as any).from('brand_profiles').select('*').eq('user_id', user.id).maybeSingle()
  if (!brand) {
    return NextResponse.json({ error: 'Set up your Brand Profile first (name + niche) so MVP can personalize the kit.' }, { status: 400 })
  }

  const b = brand as Record<string, unknown>
  const brandName = String(b.name || '').trim() || 'my brand'
  const niches = (Array.isArray(b.niches) ? b.niches : []).filter(Boolean).join(', ') || 'product reviews'
  const tagline = String(b.tagline || '').trim()
  const audience = String(b.target_audience || '').trim()
  const tone = (Array.isArray(b.tone) ? b.tone : []).filter(Boolean).join(', ')
  const website = String(b.website_url || '').trim()
  const learnBlock = creatorVoiceBlock(b as never)

  const boardsAsk = spec.boards
    ? `\n- "boards": exactly ${spec.boards} starter boards, each an object {"name","description"}. Board names are short and searchable; each description is 1-2 keyword-rich sentences (this is how Pinterest ranks them).`
    : ''

  const rulesAsk = spec.rules
    ? `\n- "rules": exactly ${spec.rules} short group rules, each an object {"title","description"}. Cover: deals and links are posted by the admins only, be kind, no spam or selling, and that links may be affiliate links.`
    : ''
  const questionsAsk = spec.questions
    ? `\n- "questions": exactly ${spec.questions} membership questions for people asking to join (what they shop for, how they found the group, and whether they agree to the rules).`
    : ''
  const firstPostLine = spec.firstPostAsk || 'a warm, on-voice first post introducing the page (2-4 sentences)'

  const system = `You set up a creator's ${spec.label} profile so it looks professional and gets discovered. You write in THEIR voice, grounded in their real brand — never generic, never invented. ${BANNED_RULE}
Return ONLY a single JSON object. No prose, no markdown fences.`

  const nicheBlock = niche
    ? `\nTHIS GROUP: one niche Group in a set. The creator runs one Facebook Page and a separate Group per niche, and this Group is ONLY about: ${niche}.\nEvery name idea, web address, bio, keyword, rule and the welcome post are about ${niche} products and the people who shop for them. Names should say the niche plainly (a member must know from the name alone that it is about ${niche}); the brand name may appear but is optional. Never mention the creator's other niches.\n`
    : ''
  const userMsg = `BRAND
- Name: ${brandName}
- Niche(s): ${niches}
${tagline ? `- Tagline: ${tagline}\n` : ''}${audience ? `- Audience: ${audience}\n` : ''}${tone ? `- Tone: ${tone}\n` : ''}${website ? `- Website: ${website}\n` : ''}${learnBlock ? `\n${learnBlock}\n` : ''}${nicheBlock}
TASK — produce a ${spec.label} launch kit as a JSON object with these keys:
- "names": 3 profile/Page name ideas (each <= ${spec.nameMax} characters). The first is the safe, obvious choice.
- "handles": 3 username ideas (letters, numbers, dots or underscores only — no spaces — each <= 30 characters).
- "bioShort": a punchy one-line bio/tagline, <= ${spec.bioShortMax} characters.
- "bioLong": a fuller about/description, <= ${spec.bioLongMax} characters, saying who they help and what they post. 1-2 relevant emoji are fine.
- "category": the single best ${spec.label} category for this creator.
- "keywords": 6-10 search keywords/interests to add so ${spec.label} surfaces them.
- "firstPost": ${firstPostLine}.${boardsAsk}${rulesAsk}${questionsAsk}
Everything must be specific to THIS brand and ${niche ? `the ${niche} niche` : 'niche'}.`

  let raw = ''
  try {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
    const write = (model: string) => client.messages.stream({
      model,
      // A ceiling, not a cost: thinking counts toward it, and at 6000 a long
      // think plus the Pinterest boards array could cut the JSON off mid-object.
      // Only the tokens actually used are paid for.
      max_tokens: 16000,
      // Adaptive is the only thinking mode Opus 5.5 accepts ('disabled' and a
      // fixed budget 400). Effort set on purpose: Opus 5.5 defaults to medium
      // where Opus 4.8 ran at high, and medium on 5.5 is the stronger of the two.
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium' },
      system,
      messages: [{ role: 'user', content: userMsg }],
    }).finalMessage()
    let model = KIT_MODEL
    let msg = await write(model)
    recordAnthropicUsage(msg, { userId: user.id, tier, feature: 'social-launch-kit', model })
    if (writerDeclined(msg).retry) {
      model = KIT_FALLBACK_MODEL
      msg = await write(model)
      recordAnthropicUsage(msg, { userId: user.id, tier, feature: 'social-launch-kit', model })
    }
    if (writerDeclined(msg).declined) {
      return NextResponse.json({ error: 'The AI writer turned this kit down because its safety check flagged the topic, so trying again will give the same answer. Try a different niche for this kit.' }, { status: 422 })
    }
    raw = msg.content.filter(c => c.type === 'text').map(c => (c as Anthropic.TextBlock).text).join('')
  } catch (e) {
    console.error('[social-launch-kit/generate]', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: toUserMessage(e, 'Couldn’t generate that just now. Please try again in a moment.') }, { status: 502 })
  }

  // Parse the JSON object — slice from the first { to the last } as a fallback.
  let parsed: Record<string, unknown>
  try {
    const s = raw.indexOf('{'); const e = raw.lastIndexOf('}')
    parsed = JSON.parse(s >= 0 && e > s ? raw.slice(s, e + 1) : raw)
  } catch {
    return NextResponse.json({ error: 'MVP could not read the kit it wrote. Try again.' }, { status: 502 })
  }

  const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(x => scrubBanned(String(x))).filter(Boolean) : [])
  const str = (v: unknown): string => scrubBanned(String(v ?? '')).trim()
  const clip = (v: string, n: number) => (v.length > n ? v.slice(0, n).trim() : v)

  const kit: SocialKit = {
    names: arr(parsed.names).slice(0, 3).map(n => clip(n, spec.nameMax)),
    // Handles are not prose — strip to a valid handle instead of scrubbing.
    handles: (Array.isArray(parsed.handles) ? parsed.handles : [])
      .map(h => String(h).replace(/[^a-zA-Z0-9._]/g, '').slice(0, 30))
      .filter(Boolean)
      .slice(0, 3),
    bioShort: clip(str(parsed.bioShort), spec.bioShortMax),
    bioLong: clip(str(parsed.bioLong), spec.bioLongMax),
    category: str(parsed.category),
    keywords: arr(parsed.keywords).slice(0, 10),
    firstPost: str(parsed.firstPost),
  }
  if (spec.boards && Array.isArray(parsed.boards)) {
    kit.boards = (parsed.boards as unknown[])
      .map(x => (x ?? {}) as Record<string, unknown>)
      .map(x => ({ name: str(x.name), description: str(x.description) }))
      .filter(bd => bd.name)
      .slice(0, spec.boards)
  }

  if (spec.rules && Array.isArray(parsed.rules)) {
    kit.rules = (parsed.rules as unknown[])
      .map(x => (x ?? {}) as Record<string, unknown>)
      .map(x => ({ title: str(x.title), description: str(x.description) }))
      .filter(r => r.title)
      .slice(0, spec.rules)
  }
  if (spec.questions) kit.questions = arr(parsed.questions).slice(0, spec.questions)
  if (niche) kit.niche = niche

  // Save this platform's copy for the ACTIVE site so it persists. Manual upsert
  // (uniqueness now spans site_id via a coalesce index that onConflict can't
  // target). Only touches `kit` — leaves any saved banner/avatar URLs intact.
  try {
    const now = new Date().toISOString()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: existing } = await scope((supabase as any).from('social_launch_kits').select('user_id').eq('user_id', user.id).eq('platform', slot)).maybeSingle()
    if (existing) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await scope((supabase as any).from('social_launch_kits').update({ kit, updated_at: now }).eq('user_id', user.id).eq('platform', slot))
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as any).from('social_launch_kits').insert({ user_id: user.id, site_id: siteId, platform: slot, kit, updated_at: now })
    }
  } catch { /* saving is best-effort — never block the response */ }

  // Counted once the kit exists. The answer carries the new count, worked out
  // from the one taken before, since the row just written may not be readable yet.
  let nicheKits: { used: number; limit: number; left: number } | undefined
  if (niche && nicheUsedBefore !== null) {
    recordNicheKit(user.id, tier)
    const used = nicheUsedBefore + 1
    nicheKits = { used, limit: NICHE_KITS_PER_MONTH, left: Math.max(0, NICHE_KITS_PER_MONTH - used) }
  }
  return NextResponse.json({ ok: true, platform, slot, kit, nicheKits })
}
