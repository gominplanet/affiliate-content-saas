// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE SPLICE (2026-12-08): the six added lines, voiced once in Seb's voice
// (voice-adds.mp3), put into the first take (voice.mp3) without touching a
// word of it. Each line is cut from the new take at its own word boundaries
// (fading in over 10 ms and out over 30 ms, inside silence), brought to the first take's loudness (gain_db),
// and dropped into the middle of one of the first take's pauses with a pause
// either side, so the voice reads on as one take. Written as WAV (lossless), so the
// first take's words reach the mix exactly as voiced; render.cjs runs this before mixing.
//   node scripts/mvp-tour/splice.cjs scripts/mvp-tour/splice.json <out.wav>
// spec (splice.json): { voice, adds, gain_db, pause, inserts: [{ id, cut, pre, gap, post, segs: [[start, end], ...] }] },
// voice and adds named relative to the spec. A segment may come from another take of its own:
// [start, end, file, gain_db] (the overlays line, 2026-12-08, voiced after the others and
// following the Video Builder's line in the same pause). pause is the silence aimed for between speech
// either side of each line (pre and post are worked out from it and the silences measured
// at -50 dB around each cut and segment).
// cut is on the first take's clock; segs on the new take's; pre, gap and post are the
// silences added before, between and after the segments. Prints each insert's place
// and length on the new clock.
// removes (2026-12-16, Seb: "change all of the sales copy, the sales video and everything to take out the
// video editing portion of it"): spans of the first take left out, [start, end] on its clock, each cut
// inside a pause either side (fading out and in over 5 ms) so the words either side meet across one pause.
// The Review Editor's sentence went this way. A span may not hold an insert's cut, but may start or end on one:
// a span ending on a cut puts the insert in place of what it took out (the blog line, 2026-12-17), and a span
// starting on one does the same from the cut on (the price ending, 2026-12-17).

const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const dir = path.dirname(path.resolve(process.argv[2]))
const OUT = process.argv[3]
const R = 44100
const r3 = (x) => Math.round(x * 1e6) / 1e6

// Every take the segments come from: the adds, then any named by a segment.
const takes = [spec.adds, ...new Set(spec.inserts.flatMap((ins) => ins.segs.map((s) => s[2]).filter(Boolean)))]
const parts = [], chains = [], table = []
const removes = (spec.removes || []).map(([a, b]) => [Number(a), Number(b)]).sort((p, q) => p[0] - q[0])
for (const [a, b] of removes) {
  if (!(b > a)) { console.error(`splice: remove ${a} to ${b} is empty`); process.exit(1) }
  const hit = spec.inserts.find((ins) => ins.cut > a && ins.cut < b)
  if (hit) { console.error(`splice: remove ${a} to ${b} holds insert ${hit.id}'s cut`); process.exit(1) }
}
// seconds of the first take left out before x
const gone = (x) => removes.reduce((n, [a, b]) => n + Math.max(0, Math.min(x, b) - a), 0)
let prev = 0, added = 0, k = 0
const sil = (d) => { const n = `s${k++}`; chains.push(`anullsrc=r=${R}:cl=mono,atrim=0:${r3(d)}[${n}]`); return n }
// the first take from a to b, less every span removed
const take = (a, b) => {
  let from = a
  const pieces = []
  for (const [ra, rb] of removes) { if (rb <= from || ra >= b) continue; if (ra > from) pieces.push([from, ra, true]); from = Math.max(from, rb) }
  // a span removed right up to the next cut leaves nothing between them
  if (b === Infinity || b - from > 1e-6) pieces.push([from, b, false])
  pieces.forEach(([x, y, cutAfter], i) => {
    const cutBefore = i > 0
    const fades = [cutBefore ? 'afade=t=in:st=0:d=0.005' : '', cutAfter ? `afade=t=out:st=${r3(y - x - 0.005)}:d=0.005` : ''].filter(Boolean)
    const o = `o${k++}`
    chains.push(`[0:a]atrim=${r3(x)}${y === Infinity ? '' : `:${r3(y)}`},asetpts=PTS-STARTPTS${fades.length ? ',' + fades.join(',') : ''}[${o}]`)
    parts.push(o)
  })
}
for (const ins of spec.inserts) {
  take(prev, ins.cut)
  const start = ins.cut + added - gone(ins.cut)
  let len = 0
  parts.push(sil(ins.pre)); len += ins.pre
  const at = []
  ins.segs.forEach(([a, b, file, gain], i) => {
    if (i) { parts.push(sil(ins.gap)); len += ins.gap }
    const d = b - a, n = `g${k++}`, from = 1 + takes.indexOf(file || spec.adds)
    chains.push(`[${from}:a]atrim=${r3(a)}:${r3(b)},asetpts=PTS-STARTPTS,volume=${gain ?? spec.gain_db}dB,afade=t=in:st=0:d=0.01,afade=t=out:st=${r3(d - 0.03)}:d=0.03[${n}]`)
    parts.push(n); at.push(r3(len)); len += d
  })
  parts.push(sil(ins.post)); len += ins.post
  table.push({ id: ins.id, cut: ins.cut, newStart: r3(start), len: r3(len), segStarts: at })
  added += len; prev = ins.cut
}
take(prev, Infinity)
// split each input ([0:a] the first take, [1:a] the adds, [2:a]... any other take) as many times as it is used
const inputs = [spec.voice, ...takes]
const used = inputs.map((_, j) => chains.filter((c) => c.startsWith(`[${j}:a]`)).length)
const next = inputs.map(() => 0)
const graph = [...inputs.map((_, j) => used[j] ? `[${j}:a]aformat=sample_rates=${R}:channel_layouts=mono,asplit=${used[j]}${Array.from({ length: used[j] }, (_, i) => `[i${j}_${i}]`).join('')}` : null).filter(Boolean),
  ...chains.map((c) => { const m = /^\[(\d+):a\]/.exec(c); return m ? c.replace(m[0], `[i${m[1]}_${next[Number(m[1])]++}]`) : c }),
  `${parts.map((p) => `[${p}]`).join('')}concat=n=${parts.length}:v=0:a=1[out]`].join(';')
const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...inputs.flatMap((f) => ['-i', path.join(dir, f)]), '-filter_complex', graph, '-map', '[out]', '-c:a', 'pcm_s16le', OUT], { encoding: 'utf8' })
if (r.status !== 0) { console.error(r.stderr); process.exit(1) }
console.log(JSON.stringify({ added: r3(added), removed: r3(gone(Infinity)), removes: removes.map(([a, b]) => ({ from: a, to: b, newAt: r3(a + spec.inserts.filter((q) => q.cut <= a).reduce((n, q, i) => n + table[i].len, 0) - gone(a)) })), inserts: table }, null, 1))
