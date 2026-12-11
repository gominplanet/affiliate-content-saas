'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE LOOK PICKER (Seb, 2026-12-01: "how are the users able to select or
// pre-select things they want or the looks that they want for their videos?
// Have that as an option or user option"). Auto, the kit's three looks, the
// member's own, Classic, or None (just the captions), each playing live: the preview is drawn by the
// very file MVP's video server draws the videos with (public/look-kit/kit.js,
// a copy of ingest-service/kit/kit.js kept the same by a check), so what a
// member sees here is what their videos get. "Use for all my new sets" makes
// it the look every new set starts from (lib/look-kit, the saved look).

import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Palette, Check } from 'lucide-react'
import {
  LOOK_MODES, MODE_WORDS, TITLE_STYLES, TITLE_WORDS, CAPTION_STYLES, CAPTION_WORDS, CUE_VARIANTS, CUE_WORDS, KIT_GRADES, GRADE_WORDS, KIT_COLORS,
  CUE_MAX, cueRefused, mixFor, kitPlan, cueTextFor, cleanKit, pieceOn, extrasOn, PIECE_WORDS, type KitChoice, type KitMix, type LookMode, type KitPiece,
} from '@/lib/look-kit'
import { INTENSITIES, INTENSITY_WORDS, DEFAULT_INTENSITY } from '@/lib/intent-director'
import { SFX_LEVELS, SFX_WORDS } from '@/lib/sfx'
import { PACKS, PACK_GROUPS, packPlan, withPack, packsInSeason, todayUS, type PackChoice, type PackId, type SaleFacts } from '@/lib/event-packs'

const PURPLE = 'var(--accent)'
const soft = { color: 'var(--text-3)' }

// ── the kit in the browser, loaded once ──────────────────────────────────────
type Kit = { frame: (plan: unknown, t: number, cache?: object) => string; GRADES: Record<string, [string, string | null]> }
let kitLoad: Promise<Kit | null> | null = null
const KIT_FONTS = 'family=Anton&family=Bricolage+Grotesque:opsz,wght@12..96,800&family=Permanent+Marker&family=Space+Mono:wght@700&family=Shrikhand&family=Bebas+Neue&family=Montserrat:wght@800&family=DM+Sans:wght@700;800'
function loadKit(): Promise<Kit | null> {
  if (kitLoad) return kitLoad
  kitLoad = new Promise((resolve) => {
    const w = window as unknown as { MVPKit?: Kit }
    if (w.MVPKit) return resolve(w.MVPKit)
    if (!document.querySelector('link[data-look-kit]')) {
      const link = document.createElement('link')
      link.rel = 'stylesheet'
      link.href = `https://fonts.googleapis.com/css2?${KIT_FONTS}&display=swap`
      link.dataset.lookKit = '1'
      document.head.appendChild(link)
    }
    const s = document.createElement('script')
    s.src = '/look-kit/kit.js'
    s.async = true
    s.onload = () => resolve(w.MVPKit ?? null)
    s.onerror = () => { kitLoad = null; resolve(null) }
    document.head.appendChild(s)
  })
  return kitLoad
}

/** Sample words, so a member sees their captions move. */
const SAMPLE = 'This is how your captions look. Every word lands right as you say it.'.split(' ')
const DEMO_SECONDS = 7
function demoWords() { return SAMPLE.map((text, i) => ({ text, start: 0.4 + i * 0.36, end: 0.4 + i * 0.36 + 0.32 })) }

/** One phone playing a look on a loop. */
/** A pack as the preview shows it: a sample offer on the packs that are about a sale. */
const SAMPLE_SALE: SaleFacts = { percent: { n: '20', upTo: false }, code: 'SAVE20', price: null, ends: null, name: 'SALE', saidAt: 2.6, endOnly: false, source: 'words', left: [] }
/** The pack a preview wears: the one chosen, or for Auto the one in season today (none out of season). */
export function previewPack(choice: PackChoice | undefined): PackId | null {
  const c = choice ?? 'auto'
  if (c === 'off') return null
  return c === 'auto' ? packsInSeason(todayUS())[0] ?? null : c
}

export function LookPhone({ mix, brand, title, width = 150, label, pack = null }: { mix: KitMix; brand: string; title: string; width?: number; label?: string; pack?: PackId | null }) {
  const stage = useRef<HTMLDivElement>(null)
  const [kit, setKit] = useState<Kit | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => { let on = true; void loadKit().then((k) => { if (!on) return; if (k) setKit(k); else setFailed(true) }); return () => { on = false } }, [])
  const plan = useMemo(() => {
    const base = kitPlan({ mix, seconds: DEMO_SECONDS, words: demoWords(), title, hookEnd: 2.4, ctaFrom: 4.6, cueText: cueTextFor({ mode: 'own', own: mix, cueText: '', finePrint: '' }, brand) })
    if (!pack) return base
    const res = packPlan({ id: pack, why: 'preview' }, PACKS[pack].saleFirst ? SAMPLE_SALE : null, { seconds: DEMO_SECONDS, hookEnd: 2.4, ctaFrom: 4.6, level: 'story' })
    return withPack(base, res, mix.color)
  }, [mix, brand, title, pack])
  useEffect(() => {
    if (!kit || !stage.current) return
    const el = stage.current
    const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const cache = {}
    if (still) { el.innerHTML = kit.frame(plan, 1.8, cache); return }
    let raf = 0
    const t0 = performance.now()
    const tick = (now: number) => {
      el.innerHTML = kit.frame(plan, ((now - t0) / 1000) % DEMO_SECONDS, cache)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [kit, plan])
  const scale = width / 1080
  const grade = kit?.GRADES?.[mix.grade] ?? ['none', null]
  return (
    <figure className="m-0 flex flex-col items-center gap-1.5">
      <div className="relative overflow-hidden rounded-[14px] shrink-0" style={{ width, height: width * 16 / 9, background: '#111', boxShadow: '0 0 0 3px #111' }} aria-label={`A preview of ${label || 'this look'}`}>
        {/* A stand-in shot: soft light on a product, for the grade to act on. */}
        <div className="absolute inset-0" style={{ background: 'radial-gradient(circle at 28% 22%, #fbe6d3 0, #e9b89b 38%, #b07a63 62%, #2f5d57 100%)', filter: grade[0] }} />
        {grade[1] && <div className="absolute inset-0" style={{ background: grade[1], mixBlendMode: 'soft-light' }} />}
        <div ref={stage} style={{ position: 'absolute', left: 0, top: 0, width: 1080, height: 1920, transform: `scale(${scale})`, transformOrigin: '0 0', fontSynthesis: 'none' }} />
        {!kit && <div className="absolute inset-0 grid place-items-center text-[11px] text-white/80 px-2 text-center">{failed ? 'The preview could not load. Your choice still applies.' : <Loader2 size={16} className="animate-spin" />}</div>}
      </div>
      {label && <figcaption className="text-[11px] font-semibold text-center" style={soft}>{label}</figcaption>}
    </figure>
  )
}

function Chip({ on, onClick, children, title }: { on: boolean; onClick: () => void; children: React.ReactNode; title?: string }) {
  return (
    <button type="button" onClick={onClick} title={title} aria-pressed={on}
      className="rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition-colors"
      style={on ? { background: PURPLE, color: '#fff', border: `1px solid ${PURPLE}` } : { border: '1px solid var(--border)', color: 'var(--text-2)' }}>
      {children}
    </button>
  )
}

/** The look for a set: the picker, the live preview, and the saved default. */
export default function StudioLook({ kit, onChange, brand, title, savedKit, onSaveDefault, intent = false, packs = false, sfx = false, cutouts = false, captions = true }: {
  kit: KitChoice
  onChange: (k: KitChoice) => void
  brand: string
  /** The title words chosen for every video, or empty (MVP writes one for each). */
  title: string
  /** The member's saved look, to say when this one is it. */
  savedKit: KitChoice | null
  onSaveDefault: (k: KitChoice) => Promise<boolean>
  /** Editing with intent is on for this member (Labs): how much of it shows. */
  intent?: boolean
  /** Event packs are on for this member (Labs, lib/event-packs). */
  packs?: boolean
  /** Sound effects are on for this member (Labs, lib/sfx). */
  sfx?: boolean
  /** Product pop-outs are on for this member (Labs, lib/product-cutout). */
  cutouts?: boolean
  /** The Captions option above: off, the preview draws no captions either. */
  captions?: boolean
}) {
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<KitChoice>) => onChange(cleanKit({ ...kit, ...patch }))
  const setOwn = (patch: Partial<KitMix>) => onChange(cleanKit({ ...kit, own: { ...kit.own, ...patch } }))
  /** Turn one piece on or off (KIT_PIECES), whatever the look. */
  const setPiece = (piece: KitPiece, on: boolean) => set({ off: on ? (kit.off ?? []).filter((x) => x !== piece) : [...(kit.off ?? []), piece] })
  const onOff = (piece: KitPiece) => (
    <Row key={piece} name={PIECE_WORDS[piece].name}>
      <Chip on={pieceOn(kit, piece)} onClick={() => setPiece(piece, true)} title={PIECE_WORDS[piece].says}>On</Chip>
      <Chip on={!pieceOn(kit, piece)} onClick={() => setPiece(piece, false)} title={`No ${PIECE_WORDS[piece].name.toLowerCase()}`}>Off</Chip>
    </Row>
  )
  const mix0 = mixFor(kit, 0)
  const editorOn = intent && pieceOn(kit, 'editor')
  const [cueDraft, setCueDraft] = useState(kit.cueText)
  useEffect(() => { setCueDraft(kit.cueText) }, [kit.cueText])
  const cueBad = cueDraft.trim() !== '' && cueRefused(cueDraft)
  const isSaved = !!savedKit && JSON.stringify(cleanKit(savedKit)) === JSON.stringify(cleanKit(kit))
  const shown = title.trim() || 'the one thing I changed'
  const packChoice: PackChoice = kit.pack ?? 'auto'
  const inSeason = packs ? packsInSeason(todayUS()) : []
  // THE PREVIEW SHOWS WHAT THE VIDEO GETS (Seb, 2026-12-11, on None still wearing snow and lights: "we need that
  // sample demo to look like what they've selected"): an event look only where the video can get one (the server
  // asks extrasOn too), and no captions when Captions is off above.
  const shownPack = packs && extrasOn(kit) ? previewPack(packChoice) : null
  const shownMix = (m: KitMix): KitMix => captions ? m : { ...m, captions: 'none' }
  const phones: Array<{ mix: KitMix; label: string }> = kit.mode === 'classic' ? []
    : kit.mode === 'auto' ? [0, 1, 2].map((k) => ({ mix: shownMix(mixFor(kit, k)!), label: `Video ${k + 1}` }))
      : [{ mix: shownMix(mixFor(kit, 0)!), label: MODE_WORDS[kit.mode].name }]

  return (
    <div className="rounded-xl p-3 sm:p-4 space-y-3" style={{ border: '1px solid var(--border)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11.5px] font-bold uppercase inline-flex items-center gap-1.5" style={{ ...soft, letterSpacing: '0.07em' }}><Palette size={12} /> Look (Labs)</p>
        <button type="button" disabled={saving || isSaved} onClick={async () => { setSaving(true); await onSaveDefault(kit); setSaving(false) }}
          className="rounded-lg px-2.5 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-70"
          style={{ border: `1px solid ${isSaved ? 'var(--border)' : PURPLE}`, color: isSaved ? 'var(--text-3)' : PURPLE }}>
          {saving ? <Loader2 size={12} className="animate-spin" /> : isSaved ? <Check size={12} /> : null}
          {isSaved ? 'Your look for new sets' : 'Use for all my new sets'}
        </button>
      </div>
      <p className="text-[12.5px]" style={soft}>How every video in this set looks: the title on the hook, the captions, the end cue and the colour.</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Look">
        {LOOK_MODES.map((m: LookMode) => <Chip key={m} on={kit.mode === m} onClick={() => set({ mode: m })} title={MODE_WORDS[m].says}>{MODE_WORDS[m].name}</Chip>)}
      </div>
      <p className="text-[12.5px]">{MODE_WORDS[kit.mode].says}.</p>

      {phones.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {phones.map((p) => <LookPhone key={`${p.label}-${JSON.stringify(p.mix)}-${shownPack ?? ''}`} mix={p.mix} brand={brand} title={shown} label={p.label} width={phones.length > 1 ? 120 : 150} pack={shownPack} />)}
        </div>
      )}

      {kit.mode === 'own' && (
        <div className="space-y-2.5 text-[12.5px]">
          <Row name="Title">
            {TITLE_STYLES.map((s) => <Chip key={s} on={kit.own.title === s} onClick={() => setOwn({ title: s })} title={TITLE_WORDS[s].says}>{TITLE_WORDS[s].name}</Chip>)}
            <Chip on={kit.own.title === 'none'} onClick={() => setOwn({ title: 'none' })}>None</Chip>
          </Row>
          <Row name="Captions">
            {CAPTION_STYLES.map((s) => <Chip key={s} on={kit.own.captions === s} onClick={() => setOwn({ captions: s })} title={CAPTION_WORDS[s].says}>{CAPTION_WORDS[s].name}</Chip>)}
          </Row>
          <Row name="End cue">
            {CUE_VARIANTS.map((s) => <Chip key={s} on={kit.own.cue === s} onClick={() => setOwn({ cue: s })} title={CUE_WORDS[s].says}>{CUE_WORDS[s].name}</Chip>)}
            <Chip on={kit.own.cue === 'none'} onClick={() => setOwn({ cue: 'none' })}>None</Chip>
          </Row>
          <Row name="Colour">
            {KIT_COLORS.map((c) => (
              <button key={c} type="button" onClick={() => setOwn({ color: c })} aria-label={`Colour ${c}`} aria-pressed={kit.own.color === c}
                className="w-7 h-7 rounded-full" style={{ background: c, boxShadow: kit.own.color === c ? `0 0 0 2px var(--bg, #fff), 0 0 0 4px ${PURPLE}` : 'inset 0 0 0 1px rgba(0,0,0,.15)' }} />
            ))}
          </Row>
          <Row name="Grade">
            {KIT_GRADES.map((g) => <Chip key={g} on={kit.own.grade === g} onClick={() => setOwn({ grade: g })}>{GRADE_WORDS[g]}</Chip>)}
            <Chip on={kit.own.grade === 'none'} onClick={() => setOwn({ grade: 'none' })} title="The colour stays as filmed">None</Chip>
          </Row>
        </div>
      )}

      {/* NONE (Seb, 2026-12-11): the captions alone, in the style and colour picked here, when they are on above. */}
      {kit.mode === 'none' && (
        <div className="space-y-2.5 text-[12.5px]">
          <Row name="Captions">
            {CAPTION_STYLES.map((s) => <Chip key={s} on={kit.own.captions === s} onClick={() => setOwn({ captions: s })} title={CAPTION_WORDS[s].says}>{CAPTION_WORDS[s].name}</Chip>)}
          </Row>
          <Row name="Colour">
            {KIT_COLORS.map((c) => (
              <button key={c} type="button" onClick={() => setOwn({ color: c })} aria-label={`Caption colour ${c}`} aria-pressed={kit.own.color === c}
                className="w-7 h-7 rounded-full" style={{ background: c, boxShadow: kit.own.color === c ? `0 0 0 2px var(--bg, #fff), 0 0 0 4px ${PURPLE}` : 'inset 0 0 0 1px rgba(0,0,0,.15)' }} />
            ))}
          </Row>
          <p style={soft}>No title, end cue, colour grade, editor&rsquo;s titles, sound effects or pop-outs. Turn Captions off above for a video with nothing drawn on it at all. Music, B-roll, zooms and how clips meet follow the options above.</p>
        </div>
      )}

      {/* WHAT GOES ON IT (Seb, 2026-12-11: "give people optionality"): each piece of a ready-made look on or off. */}
      {kit.mode !== 'classic' && kit.mode !== 'none' && kit.mode !== 'own' && (
        <div className="space-y-1.5 text-[12.5px]">
          {onOff('title')}
          {onOff('cue')}
          {onOff('grade')}
        </div>
      )}

      {extrasOn(kit) && intent && (
        <div className="space-y-1.5 text-[12.5px]">
          <Row name="Titles">
            <Chip on={!editorOn} onClick={() => setPiece('editor', false)} title={`No ${PIECE_WORDS.editor.name.toLowerCase()}`}>Off</Chip>
            {INTENSITIES.map((v) => <Chip key={v} on={editorOn && (kit.intensity ?? DEFAULT_INTENSITY) === v} onClick={() => set({ intensity: v, off: (kit.off ?? []).filter((x) => x !== 'editor') })} title={INTENSITY_WORDS[v].says}>{INTENSITY_WORDS[v].name}</Chip>)}
          </Row>
          {editorOn && onOff('punches')}
          {editorOn && onOff('mono')}
          {editorOn ? <p style={soft}>MVP reads what is said in each video and shows its shape: a before and after, a count, a question and its answer, the number that matters. {INTENSITY_WORDS[kit.intensity ?? DEFAULT_INTENSITY].says}. You can change it on each video after it is made, at no cost.</p>
            : <p style={soft}>No editor&rsquo;s titles, punch-ins or black and white: MVP does not read your videos for them.</p>}
        </div>
      )}

      {extrasOn(kit) && sfx && (
        <div className="space-y-1.5 text-[12.5px]">
          <Row name="Sound">
            {SFX_LEVELS.map((v) => <Chip key={v} on={(kit.sfx ?? 'none') === v} onClick={() => set({ sfx: v === 'none' ? undefined : v })} title={SFX_WORDS[v].says}>{SFX_WORDS[v].name}</Chip>)}
          </Row>
          <p style={soft}>{SFX_WORDS[kit.sfx ?? 'none'].says}. Each sound sits under your voice, set from how loud your voice is in that video. Every finished video says how many it got, or that it got none and why.</p>
        </div>
      )}

      {extrasOn(kit) && cutouts && (
        <div className="space-y-1.5 text-[12.5px]">
          <Row name="Product">
            <Chip on={!kit.cutout} onClick={() => set({ cutout: undefined })} title="No product pop-out">Off</Chip>
            <Chip on={kit.cutout === true} onClick={() => set({ cutout: true })} title="The product cut out of your B-roll pops on screen">Pop out</Chip>
          </Row>
          <p style={soft}>{kit.cutout ? 'MVP cuts your product out of your own B-roll, checks the cut by eye, and pops it on screen with a white edge when you name it or point at it, and again by your call to action. Never over your face or while the product is already on screen.' : 'No product pop-out.'} Every finished video says when it popped out, or why it did not.</p>
        </div>
      )}

      {extrasOn(kit) && packs && (
        <div className="space-y-1.5 text-[12.5px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <label htmlFor="look-event-pack" className="w-20 shrink-0 font-semibold">Event look</label>
            <select id="look-event-pack" value={packChoice} onChange={(e) => set({ pack: e.target.value as PackChoice })}
              className="rounded-xl border px-2.5 py-1.5 text-[13px]" style={{ borderColor: 'var(--border)', background: 'var(--bg, #fff)', color: 'var(--text-1, inherit)' }}>
              <option value="auto">Auto (recommended)</option>
              <option value="off">Off</option>
              {PACK_GROUPS.map((g) => <optgroup key={g.name} label={g.name}>{g.ids.map((id) => <option key={id} value={id}>{PACKS[id].name}</option>)}</optgroup>)}
            </select>
          </div>
          <p style={soft}>
            {packChoice === 'auto'
              ? <>MVP adds an event look only to a video that talks about the event in its weeks, or about a sale. {inSeason.length ? <>In season now: {inSeason.map((id) => PACKS[id].name).join(', ')}. {PACKS[inSeason[0]].when}.</> : 'No event is in season today, so only a sale the video gives adds a look.'}</>
              : packChoice === 'off'
                ? 'No event or sale looks on this set.'
                : <>{PACKS[packChoice].says}. On every video in this set.{PACKS[packChoice].saleFirst ? ' The preview shows a sample offer: a video shows only the percent, code, price or end date its brand’s offer or its words give.' : ''}</>}
          </p>
        </div>
      )}

      {kit.mode !== 'classic' && (
        <div className="grid sm:grid-cols-2 gap-2 text-[12.5px]">
          {mix0 && mix0.cue !== 'none' && <label className="flex flex-col gap-1">
            <span className="font-semibold">End cue words <span className="font-normal" style={soft}>(empty: {cueTextFor({ ...kit, cueText: '' }, brand)})</span></span>
            <input id="look-cue-text" value={cueDraft} maxLength={CUE_MAX} onChange={(e) => setCueDraft(e.target.value)} onBlur={() => set({ cueText: cueDraft })}
              placeholder="SHOP THE SERUM" className="rounded-xl border bg-transparent px-3 py-1.5 text-[13px]" style={{ borderColor: cueBad ? '#e11d48' : 'var(--border)' }} />
            {cueBad && <span style={{ color: '#e11d48' }}>An end cue never says free, sale, off, deal, discount, a % or a $. These words are not used.</span>}
          </label>}
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Fine print <span className="font-normal" style={soft}>(optional, to the end)</span></span>
            <input id="look-fine-print" value={kit.finePrint} maxLength={140} onChange={(e) => set({ finePrint: e.target.value })}
              placeholder="Results vary." className="rounded-xl border bg-transparent px-3 py-1.5 text-[13px]" style={{ borderColor: 'var(--border)' }} />
          </label>
        </div>
      )}
      {kit.mode !== 'classic' && <p className="text-[12px]" style={soft}>Each finished video says what was drawn on it. If MVP&rsquo;s video server cannot draw the look, the video is made in the classic look and says so.</p>}
    </div>
  )
}

function Row({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="w-20 shrink-0 font-semibold">{name}</span>
      {children}
    </div>
  )
}
