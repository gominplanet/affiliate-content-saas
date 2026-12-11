'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE MEMBER'S REVIEW OF A VIDEO'S TITLES (editing with intent, step 7;
// intent-editing-prompt.md section 13). On a Video Builder video's card:
// how much shows (Clean, Story, Bold), the beat map over what is said, every
// moment MVP's editor chose with its words to change, a swap, or out; the
// read with the sound off as it will be, before anything is made; then save,
// or save and make it again from the plan already kept (no new AI call).
// Every change is logged, and changes made again and again become the
// director's rules for the creator's next videos (lib/intent-review).

import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, PenLine, RotateCcw, X } from 'lucide-react'
import { reviewRows, previewRead, unpackWords, BEAT_COLOURS, type PackedWords } from '@/lib/intent-review'
import { INTENSITIES, INTENSITY_WORDS, DEFAULT_INTENSITY, type IntentPlan, type IntentEdit, type Intensity } from '@/lib/intent-director'

const ACCENT = 'var(--accent)'
const AMBER = '#B45309'
const soft = { color: 'var(--text-3)' }
const LEVEL_WORDS: Record<Intensity, string> = { clean: 'Clean', story: 'Story', bold: 'Bold' }
/** The looks a call to action mid-video can take, and the reaction stickers, in a member's words. */
const STYLE_WORDS: Record<string, string> = { flash: 'Flashing words', pill: 'Pill with an arrow', chevrons: 'Pulsing chevrons', ring: 'Pulsing ring', arrow: 'Big arrow', fire: 'Fire', heart: 'Heart', wow: 'Wow', omg: 'OMG' }
type Change = Omit<IntentEdit, 'i' | 'at'>

export default function IntentReview({ editId, plan, packed, edits, intensity, busy, onDone }: {
  editId: string
  plan: IntentPlan
  packed: PackedWords | null
  edits: IntentEdit[] | null
  intensity: Intensity | null
  /** The video is being made right now: changes wait until it is done. */
  busy: boolean
  onDone: () => Promise<void>
}) {
  const words = useMemo(() => unpackWords(packed), [packed])
  const [open, setOpen] = useState(false)
  const [level, setLevel] = useState<Intensity>(intensity ?? DEFAULT_INTENSITY)
  const start = useMemo(() => { const m = new Map<number, Change>(); for (const e of edits ?? []) m.set(e.i, { ...(m.get(e.i) ?? {}), ...e }); return m }, [edits])
  const [changes, setChanges] = useState<Map<number, Change>>(start)
  const [saving, setSaving] = useState<'save' | 'make' | null>(null)
  const list: IntentEdit[] = [...changes.entries()].map(([i, c]) => ({ ...c, i, at: '' }))
  const rows = reviewRows(plan, words, level, list)
  const read = previewRead(plan, words, level, list)
  const dirty = level !== (intensity ?? DEFAULT_INTENSITY) || JSON.stringify([...changes.entries()]) !== JSON.stringify([...start.entries()])
  const change = (i: number, patch: Change) => setChanges((m) => { const n = new Map(m); n.set(i, { ...(n.get(i) ?? {}), ...patch }); return n })

  const save = async (make: boolean) => {
    setSaving(make ? 'make' : 'save')
    try {
      const r = await fetch('/api/review-edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'intent', id: editId, intensity: level, edits: list.map(({ at: _at, ...e }) => e), make }), signal: AbortSignal.timeout(30_000) })
      const d = await r.json().catch(() => ({})) as { error?: string; logged?: number }
      if (!r.ok) toast.error(d.error || `MVP answered ${r.status}.`)
      else toast.success(make ? 'Saved. It is being made again from the same plan, with no new AI call.' : 'Saved. It is used the next time this video is made.')
      if (r.ok) await onDone()
    } catch { toast.error('No answer from MVP. Check your connection.') }
    setSaving(null)
  }

  // The beat map: each word tinted by the beat it is in, each moment's word marked.
  const anchors = new Map<number, string[]>()
  for (const r of rows) { const w = plan.moments[r.i]?.word_i; if (w != null && !r.removed) anchors.set(w, [...(anchors.get(w) ?? []), r.name]) }
  const beatOf = (t: number) => plan.beats.find((b) => b.type && t >= b.start - 0.05 && t <= b.end + 0.05)

  if (!open) return (
    <button type="button" onClick={() => setOpen(true)} className="text-[12.5px] font-semibold inline-flex items-center gap-1" style={{ color: ACCENT }}>
      <PenLine size={12} /> Change its titles ({rows.filter((r) => r.shows && !r.removed).length} showing)
    </button>
  )
  return (
    <div className="rounded-xl p-3 space-y-2.5 text-[12.5px]" style={{ border: '1px solid var(--border)' }}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold mr-1">How much shows</span>
        {INTENSITIES.map((v) => (
          <button key={v} type="button" onClick={() => setLevel(v)} aria-pressed={level === v} title={INTENSITY_WORDS[v].says}
            className="rounded-full px-3 py-1 text-[12px] font-semibold"
            style={level === v ? { background: ACCENT, color: '#fff', border: `1px solid ${ACCENT}` } : { border: '1px solid var(--border)', color: 'var(--text-2)' }}>
            {INTENSITY_WORDS[v].name}
          </button>
        ))}
        <button type="button" onClick={() => setOpen(false)} className="ml-auto" aria-label="Close" style={soft}><X size={14} /></button>
      </div>
      <p style={soft}>{INTENSITY_WORDS[level].says}.</p>

      {words.length > 0 && (
        <details>
          <summary className="cursor-pointer font-semibold">The beat map: what is said, coloured by its shape</summary>
          <p className="mt-1.5 leading-relaxed max-h-40 overflow-y-auto rounded-lg p-2" style={{ background: 'var(--surface-2)' }}>
            {words.map((w, k) => {
              const b = beatOf(w.start)
              const colour = b?.type ? BEAT_COLOURS[b.type] : undefined
              const marks = anchors.get(k)
              return (
                <span key={k}>
                  {marks && <span className="text-[10px] font-bold rounded px-1 mr-0.5 align-top" style={{ background: ACCENT, color: '#fff' }}>{marks.join(', ')}</span>}
                  <span title={b?.type ? `${b.type.replace('_', ' ')}${b.why ? `: ${b.why}` : ''}` : undefined} style={colour ? { background: `${colour}22`, borderBottom: `2px solid ${colour}` } : undefined}>{w.text}</span>{' '}
                </span>
              )
            })}
          </p>
        </details>
      )}

      <ul className="space-y-1.5">
        {rows.map((r) => {
          const c = changes.get(r.i) ?? {}
          // A reaction sticker has no words: its kind is picked from the list beside it.
          const hasWords = !['punch', 'grade_split', 'confetti', 'react'].includes(r.device)
          return (
            <li key={r.i} className="rounded-lg px-2 py-1.5 flex flex-wrap items-center gap-x-2 gap-y-1" style={{ border: '1px solid var(--border)', opacity: r.removed ? 0.55 : r.shows ? 1 : 0.7 }}>
              <span className="tabular-nums w-11 shrink-0" style={soft}>{r.at.toFixed(1)}s</span>
              <span className="font-semibold">{r.name}</span>
              {r.cleaned && !r.removed
                ? <span className="text-[10.5px] font-bold rounded-full px-1.5 py-0.5" style={{ background: 'var(--surface-2)', color: AMBER }} title={`${r.cleaned === 'repeat' ? 'MVP left it out: it says what the voice says at that moment, so it would read as a second caption.' : 'MVP left it out to keep the video clean (3 to 5 titles per 30 seconds).'} Change its words to bring it back.`}>Left out</span>
                : <span className="text-[10.5px] font-bold rounded-full px-1.5 py-0.5" style={{ background: 'var(--surface-2)', color: r.shows ? 'var(--text-2)' : AMBER }} title={r.shows ? 'Shows at this level' : `Shows at ${LEVEL_WORDS[r.level]}`}>{r.shows ? LEVEL_WORDS[r.level] : `at ${LEVEL_WORDS[r.level]}`}</span>}
              {hasWords
                ? <input aria-label={`${r.name} words`} value={r.text} disabled={r.removed} maxLength={60} onChange={(e) => change(r.i, { text: e.target.value })}
                    className="flex-1 min-w-[9rem] rounded-lg border bg-transparent px-2 py-1 text-[12.5px]" style={{ borderColor: 'var(--border)', textDecoration: r.removed ? 'line-through' : undefined }} />
                : <span className="flex-1" style={soft}>{r.device === 'grade_split' ? 'until the turning word' : r.device === 'react' ? 'on its punchline' : `on "${r.text}"`}</span>}
              {hasWords && (r.sub != null || ['counter', 'tag', 'stamp'].includes(r.device) || (r.device === 'strike' && r.pairWith == null)) && (
                <input aria-label={`${r.name} second line`} value={r.sub ?? ''} disabled={r.removed} maxLength={60} placeholder="Second line" onChange={(e) => change(r.i, { sub: e.target.value })}
                  className="w-36 rounded-lg border bg-transparent px-2 py-1 text-[12.5px]" style={{ borderColor: 'var(--border)' }} />
              )}
              {r.swap.length > 0 && !r.removed && (
                <select aria-label="Swap" value={c.device ?? r.device} onChange={(e) => change(r.i, { device: e.target.value as 'title' | 'stamp' })} className="rounded-lg border bg-transparent px-1.5 py-1 text-[12px]" style={{ borderColor: 'var(--border)' }}>
                  <option value="title">Title</option><option value="stamp">Stamp</option>
                </select>
              )}
              {r.styles.length > 0 && !r.removed && (
                <select aria-label="Style" value={c.style ?? r.style ?? ''} onChange={(e) => change(r.i, { style: e.target.value })} className="rounded-lg border bg-transparent px-1.5 py-1 text-[12px]" style={{ borderColor: 'var(--border)' }}>
                  {!r.style && <option value="">{r.device === 'cta' ? 'Flashing words' : 'The look\u2019s style'}</option>}
                  {r.styles.map((s) => <option key={s} value={s}>{STYLE_WORDS[s] ?? s[0].toUpperCase() + s.slice(1)}</option>)}
                </select>
              )}
              <button type="button" onClick={() => change(r.i, { remove: !r.removed })} className="font-semibold underline" style={{ color: r.removed ? ACCENT : 'var(--text-2)' }}>
                {r.removed ? 'Put back' : r.pairWith != null ? 'Take out (with its pair)' : 'Take out'}
              </button>
            </li>
          )
        })}
      </ul>

      <p><span className="font-semibold">With the sound off it will read:</span> <span style={soft}>{read.length ? read.join(' › ') : 'nothing: no titles at this level'}</span></p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={!!saving || busy || !dirty} onClick={() => void save(true)} className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12.5px] font-semibold disabled:opacity-50" style={{ background: ACCENT, color: '#fff' }}>
          {saving === 'make' ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />} Save and make it again
        </button>
        <button type="button" disabled={!!saving || !dirty} onClick={() => void save(false)} className="rounded-xl px-3 py-1.5 text-[12.5px] font-semibold disabled:opacity-50" style={{ border: '1px solid var(--border)' }}>
          {saving === 'save' ? <Loader2 size={12} className="animate-spin" /> : null} Save only
        </button>
        {changes.size > 0 && <button type="button" onClick={() => setChanges(new Map())} className="underline" style={soft}>Undo all my changes</button>}
      </div>
      <p style={soft}>{busy ? 'It is being made right now: change its titles once it is done. ' : ''}Made again from the plan MVP&rsquo;s editor already made, so it costs no new AI call. Changes you make again and again on different videos become rules MVP follows on your next ones.</p>
    </div>
  )
}
