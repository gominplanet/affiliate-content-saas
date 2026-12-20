/**
 * AI cost telemetry. Every billable model call records a row in
 * `ai_usage` (service-role, fire-and-forget — logging must never slow
 * or break a generation). The admin cost dashboard reads it back.
 *
 * Pricing is approximate public list pricing (USD per 1M tokens unless
 * noted). Update PRICING if vendor pricing changes — historical rows
 * keep their token counts, so re-pricing is just recomputation.
 */
import { createAdminClient } from '@/lib/supabase/admin'
import { usageUserFor, knownAllowanceOwner } from '@/lib/billing-owner'
import { countsOnOwnPlan } from '@/lib/team-allowance'

interface Pricing {
  /** USD per 1M input tokens (text/chat models). */
  in: number
  /** USD per 1M output tokens (text/chat models). */
  out: number
  /** USD per generated image (image models). Falls back to
   *  IMAGE_COST_FALLBACK if a model with images > 0 isn't in PRICING. */
  imageCost?: number
}

// All pricing is approximate list price. Update here when a vendor
// changes prices; historical rows keep their raw token counts so
// re-pricing is just recomputation against the new map.
export const PRICING: Record<string, Pricing> = {
  // ── Anthropic ──────────────────────────────────────────────────────────
  'claude-sonnet-4-6':         { in: 3,  out: 15 },
  // Sonnet 5 — Storefront Sync's localize + dub-script model. It is NOT the
  // same price as Sonnet 4.6: Anthropic list is $2/$10 per 1M, against 4.6's
  // $3/$15. This entry said $3/$15 (corrected 2026-09-14), which over-counted
  // every Sonnet 5 call by 50% against the user's monthly spend ceiling.
  'claude-sonnet-5':           { in: 2,  out: 10 },
  'claude-haiku-4-5-20251001': { in: 1,  out: 5  },
  // Opus 4.x list price is $5/$25 per 1M. The blog + campaign WRITER runs on
  // 4.8 (upgraded from Sonnet 4.6 on 2026-06-09). 4.7 was previously mapped at
  // $15/$75 — stale Opus-3-era pricing — so any historical 4.7 rows were
  // over-priced 3×; corrected here so recomputation reflects the true rate.
  'claude-opus-4-8':           { in: 5,  out: 25 },
  'claude-opus-4-7':           { in: 5,  out: 25 },
  // Opus 5 — the current Opus generation, at the SAME list price as 4.8. Not
  // used by anything yet, and listed here before it is, because an unknown
  // TEXT model is worse than an unknown image model: costOf falls back to
  // { in: 0, out: 0 }, so it would have recorded as FREE rather than as the
  // $0.04 an unpriced image gets. A writer that costs nothing is a writer
  // nobody's spend ceiling can ever stop.
  'claude-opus-5':             { in: 5,  out: 25 },
  // Opus 5.5 — the Review Editor's on-screen product titles (2026-11-04), and
  // the blog writer since 2026-12-20 (lib/blog-writer). $4/$20 per 1M.
  'claude-opus-5-5':           { in: 4,  out: 20 },

  // ── OpenAI — image generation (per-image flat rates) ──────────────────
  // dall-e-3 standard 1024x1024 = $0.04, 1024x1792 / 1792x1024 = $0.08
  'dall-e-3':      { in: 0, out: 0, imageCost: 0.04 },
  'dall-e-3-1792': { in: 0, out: 0, imageCost: 0.08 },
  // gpt-image-1 (multimodal, reference-based). Token-priced in reality; these
  // are approximate flat per-image costs for a 1536x1024 landscape image incl.
  // typical reference-image input tokens. high ≈ $0.19, medium ≈ $0.06.
  'gpt-image-1':        { in: 0, out: 0, imageCost: 0.19 },
  'gpt-image-1-medium': { in: 0, out: 0, imageCost: 0.06 },
  'gpt-image-1-low':    { in: 0, out: 0, imageCost: 0.02 },
  // gpt-image-2 — newer/most-capable image model. Approximate; update when
  // OpenAI publishes exact token rates. Falls back to IMAGE_COST_FALLBACK if
  // an unmapped variant is recorded.
  'gpt-image-2':        { in: 0, out: 0, imageCost: 0.19 },

  // ── OpenAI — text/chat (for fallbacks / future swaps) ─────────────────
  'gpt-4o':       { in: 2.5, out: 10  },
  'gpt-4o-mini':  { in: 0.15, out: 0.6 },
  'gpt-4.1':      { in: 2,   out: 8   },
  'gpt-4.1-mini': { in: 0.4, out: 1.6 },

  // ── Fal.ai — image generation (per-image flat rates) ──────────────────
  'fal-flux-pro-v1.1': { in: 0, out: 0, imageCost: 0.04 },
  'fal-flux-pro-kontext': { in: 0, out: 0, imageCost: 0.04 },
  // flux-lora is flux-dev + LoRA support. Slightly cheaper than Pro on
  // Fal's listed pricing; used when a user-trained face LoRA is loaded.
  'fal-flux-lora': { in: 0, out: 0, imageCost: 0.05 },
  // One-time LoRA training run — billed by Fal at a fixed per-job rate
  // regardless of how many images the job ingests.
  'fal-flux-lora-fast-training': { in: 0, out: 0, imageCost: 1.5 },
  // AuraSR 4x super-resolution — billed per compute-second ($0.001/s); a
  // single hero upscale runs ~10-15s, so ~$0.012/image (approximate).
  'fal-aura-sr': { in: 0, out: 0, imageCost: 0.012 },
  // Background removal (rembg) for the thumbnail creator cut-out. Cheap.
  'fal-rembg': { in: 0, out: 0, imageCost: 0.01 },
  // Nano Banana (Google Gemini 2.5 Flash Image) via fal — single-pass
  // person+product+scene composition. fal lists $0.039/image.
  'fal-nano-banana': { in: 0, out: 0, imageCost: 0.039 },
  // Nano Banana Pro (Google Gemini 3 Pro Image) via fal — used for the
  // baked-text path (reliable spelling, higher fidelity). fal lists ~$0.13/img.
  'fal-nano-banana-pro': { in: 0, out: 0, imageCost: 0.13 },
  // Aliases: some call sites record the bare model name (no `fal-` prefix).
  // Without these they fell through to IMAGE_COST_FALLBACK ($0.04), under-
  // pricing Nano-Banana-Pro ~3.25x and weakening the spend circuit breaker.
  'nano-banana':     { in: 0, out: 0, imageCost: 0.039 },
  'nano-banana-pro': { in: 0, out: 0, imageCost: 0.13 },
  // Ideogram v3 via fal — text-forward thumbnails (legible typography).
  // BALANCED tier ≈ $0.06/image (TURBO 0.03 / QUALITY 0.09).
  'fal-ideogram-v3': { in: 0, out: 0, imageCost: 0.06 },

  // ── Google Gemini ──────────────────────────────────────────────────────
  'gemini-2.5-flash-image': { in: 0,     out: 0,    imageCost: 0.039 },
  'gemini-2.5-flash':       { in: 0.3,   out: 2.5  },
  'gemini-2.5-pro':         { in: 1.25,  out: 10   },
  'gemini-1.5-flash':       { in: 0.075, out: 0.3  },
  'gemini-1.5-pro':         { in: 1.25,  out: 5    },

  // ── Clip Factory (shorts) — flat per-op approximations so the spend gate
  //    reflects real cost, not the $0.04 image fallback. Each is logged once
  //    per run (images:1). fal-Whisper on a ≤10-min source ≈ $0.06-0.10;
  //    youtube-ingest pulls a full video through the metered proxy; the render
  //    engines are self-hosted ffmpeg (near-free) or a Cloudinary transform.
  'fal-whisper':    { in: 0, out: 0, imageCost: 0.10 },
  // A voice check of one music bed (lib/music-bed): a track of two minutes or
  // less, so far under a whole video's Whisper. An estimate.
  'fal-whisper-clip': { in: 0, out: 0, imageCost: 0.01 },
  // Music beds on fal, per track as fal lists them (2026-11-26).
  'stable-audio-3-small':  { in: 0, out: 0, imageCost: 0.0217 },
  'stable-audio-3-medium': { in: 0, out: 0, imageCost: 0.0376 },
  'stable-audio-3-medium-base': { in: 0, out: 0, imageCost: 0.0479 },
  'stable-audio-25':       { in: 0, out: 0, imageCost: 0.20 },
  'youtube-ingest': { in: 0, out: 0, imageCost: 0.06 },
  'ffmpeg-ass':     { in: 0, out: 0, imageCost: 0.01 },
  'cloudinary':     { in: 0, out: 0, imageCost: 0.02 },

  // ── X (Twitter) — the only social with a real cost. $0.20 per REQUEST, not
  //    per successful post: the developer console shows 227 requests over 30
  //    days against $45.41, which is $0.2000 each. (Its "Billable events" tile
  //    reads 0 over the same window, so that tile is not the meter that bills.)
  //    A failed createTweet is a charged request, which is why refundXPost
  //    re-labels the row to 'x_post_failed' instead of deleting it — both
  //    features price through this same entry. Without it the row fell to the
  //    $0.04 image fallback and the cost dashboard under-counted X spend ~5x.
  'twitter-api':    { in: 0, out: 0, imageCost: 0.20 },

  // ── Text-to-speech (Storefront Sync dubs). Priced per CHARACTER via `out`,
  //    with the synthesized character count recorded as output_tokens. $/1M
  //    chars: ElevenLabs multilingual v2 = $100 ($0.10/1k), Flash v2.5 = $50,
  //    OpenAI tts-1 = $15. Without these a dub fell to the $0.04 image fallback
  //    and the spend circuit breaker under-counted ElevenLabs cost ~10x.
  'elevenlabs-multilingual-v2': { in: 0, out: 100 },
  'elevenlabs-flash-v2.5':      { in: 0, out: 50  },
  'openai-tts-1':               { in: 0, out: 15  },

  // ── Things that produce an image or a publish but cost NOTHING ─────────
  //
  // These are logged with images:1 so the row is countable (caps and the
  // activity views count rows, and a publish that leaves no row is a publish
  // nobody can see). But images:1 with no entry here means IMAGE_COST_FALLBACK,
  // so each one was charging the user $0.04 of money that was never spent —
  // and the monthly spend ceiling is what cuts a creator off. A storefront
  // creator publishing 100 videos and 100 pins was losing $8 of their ceiling
  // to three free APIs, plus up to $0.12 per thumbnail run to a text bake that
  // happens on our own CPU.
  //
  // Priced at zero on purpose rather than dropped to images:0: the count is
  // real, the cost is not.
  'simple-bake-resvg': { in: 0, out: 0, imageCost: 0 }, // local resvg text bake
  'pinterest-api':     { in: 0, out: 0, imageCost: 0 }, // Pinterest publish, free
  'youtube-data-api':  { in: 0, out: 0, imageCost: 0 }, // YouTube upload, quota not dollars
  'counter':           { in: 0, out: 0, imageCost: 0 }, // a row that only counts a daily limit (partner posts, Find moments)

  // Keepa. Zero DOLLARS per call on purpose, not an oversight: Keepa is a flat
  // subscription and what a lookup actually consumes is the shared Keepa token
  // budget, which refills at a fixed rate and is metered on its own gauge in
  // the admin dashboard. Putting a dollar figure here would charge one user's
  // monthly ceiling for a resource that is neither theirs nor denominated in
  // dollars. If Keepa ever moves to per-call billing, this is where it goes.
  'keepa-finder':      { in: 0, out: 0 },
  'keepa-card':        { in: 0, out: 0 },
}
export const WEB_SEARCH_COST = 0.01 // $ per search (Anthropic server tool)
/** Fallback per-image cost when an image model isn't in PRICING. */
export const IMAGE_COST_FALLBACK = 0.04

export interface UsageRow {
  model: string
  input_tokens: number
  output_tokens: number
  web_searches: number
  images: number
}

export function costOf(r: UsageRow): number {
  const p = PRICING[r.model] ?? { in: 0, out: 0 }
  const perImage = p.imageCost ?? (r.images > 0 ? IMAGE_COST_FALLBACK : 0)
  return (
    (r.input_tokens / 1e6) * p.in +
    (r.output_tokens / 1e6) * p.out +
    r.web_searches * WEB_SEARCH_COST +
    r.images * perImage
  )
}

/** Pull token + server-tool counts off an Anthropic message/finalMessage.
 *
 *  Cache tokens are folded into a BILLING-EQUIVALENT `input` count using
 *  Anthropic's real cache multipliers — cache WRITE bills at 1.25× the base
 *  input rate, cache READ at 0.1×. The old version summed all three at full
 *  1×, which massively over-stated cost: the blog writer runs a large cached
 *  system prompt, so most of a post's "input" is cache-READ tokens that were
 *  being priced at 10× their true cost. That inflated the spend meter + tripped
 *  the ceiling early. We weight here (rather than add cache columns) so costOf
 *  stays a single input×rate multiply — the stored input_tokens is thus a
 *  billing-equivalent count, not the raw sum, which is what we actually want to
 *  cost against. 2026-07-13. */
/** What a cache READ costs against the model's input price. 0.1x on most
 *  models; 0.05x on Opus 5.5 and Sonnet 5.5 ($0.20 on $4, $0.10 on $2). At a
 *  flat 0.1x the blog writer's cached prompt counted at twice its real price
 *  once it moved to Opus 5.5 (2026-12-20). The model comes from the answer
 *  itself, so it is the model that really ran. */
export function cacheReadRatio(model: unknown): number {
  return typeof model === 'string' && /^claude-(opus|sonnet)-5-5\b/.test(model) ? 0.05 : 0.1
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function usageFromAnthropic(msg: any): { input: number; output: number; webSearches: number } {
  const u = msg?.usage ?? {}
  const regular = u.input_tokens ?? 0
  const cacheWrite = u.cache_creation_input_tokens ?? 0
  const cacheRead = u.cache_read_input_tokens ?? 0
  const input = regular + Math.round(cacheWrite * 1.25 + cacheRead * cacheReadRatio(msg?.model))
  const output = u.output_tokens ?? 0
  const webSearches = u.server_tool_use?.web_search_requests ?? 0
  return { input, output, webSearches }
}

export interface RecordOpts {
  userId?: string | null
  tier?: string | null
  feature: string
  model: string
  input?: number
  output?: number
  webSearches?: number
  images?: number
}

/** Convenience wrapper for the common Anthropic case — pulls token /
 *  web-search counts off a message and records them in one call. */
export function recordAnthropicUsage(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  msg: any,
  opts: { userId?: string | null; tier?: string | null; feature: string; model: string },
): void {
  const u = usageFromAnthropic(msg)
  recordUsage({
    userId: opts.userId,
    tier: opts.tier,
    feature: opts.feature,
    model: opts.model,
    input: u.input,
    output: u.output,
    webSearches: u.webSearches,
  })
}

/** The row, for the user the use counts on. */
function insertRow(o: RecordOpts, userId: string | null) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (createAdminClient() as any).from('ai_usage').insert({
    user_id: userId,
    tier: o.tier ?? null,
    feature: o.feature,
    model: o.model,
    input_tokens: Math.max(0, Math.round(o.input ?? 0)),
    output_tokens: Math.max(0, Math.round(o.output ?? 0)),
    web_searches: Math.max(0, Math.round(o.webSearches ?? 0)),
    images: Math.max(0, Math.round(o.images ?? 0)),
  })
}

/** THE SAME ROW, WAITED FOR (overnight audit, 2026-12-20). For a use that a
 *  monthly allowance counts (a set of brand scripts, a suggested reply, a
 *  brief read): a serverless function can be frozen once it has answered, and
 *  a row still in flight then is never written, so the use is never counted.
 *  Waits at most 5 seconds and never throws.
 *
 *  A TEAM MEMBER'S USE COUNTS ON THE OWNER (Seb, 2026-12-20; lib/team-allowance):
 *  the row is written under the account they work in, except TRYBE's, which
 *  they use on their own plan. */
export async function recordUsageNow(o: RecordOpts): Promise<void> {
  try {
    const write = (async () => {
      const userId = await usageUserFor(o.userId, o.feature)
      await insertRow(o, userId)
    })().then(undefined, () => {})
    await Promise.race([write, new Promise((r) => setTimeout(r, 5_000))])
  } catch {
    /* no-op: telemetry must never break generation */
  }
}

/** Fire-and-forget. Never throws — a logging failure must not affect
 *  the user's generation. A team member's use counts on the owner, as in
 *  recordUsageNow: sent at once when who that is is already known, after one
 *  read of agency_members otherwise. */
export function recordUsage(o: RecordOpts): void {
  try {
    const now = !o.userId || countsOnOwnPlan(o.feature) ? (o.userId ?? null) : knownAllowanceOwner(o.userId)
    if (now !== undefined) {
      void insertRow(o, now).then(undefined, () => {})
      return
    }
    void usageUserFor(o.userId, o.feature)
      .then((userId) => insertRow(o, userId))
      .then(undefined, () => {})
  } catch {
    /* no-op: telemetry must never break generation */
  }
}
