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
// voice and adds named relative to the spec. pause is the silence aimed for between speech
// either side of each line (pre and post are worked out from it and the silences measured
// at -50 dB around each cut and segment).
// cut is on the first take's clock; segs on the new take's; pre, gap and post are the
// silences added before, between and after the segments. Prints each insert's place
// and length on the new clock.

const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const dir = path.dirname(path.resolve(process.argv[2]))
const OUT = process.argv[3]
const R = 44100
const r3 = (x) => Math.round(x * 1e6) / 1e6

const parts = [], chains = [], table = []
let prev = 0, added = 0, k = 0
const sil = (d) => { const n = `s${k++}`; chains.push(`anullsrc=r=${R}:cl=mono,atrim=0:${r3(d)}[${n}]`); return n }
for (const ins of spec.inserts) {
  const o = `o${k++}`; chains.push(`[0:a]atrim=${r3(prev)}:${r3(ins.cut)},asetpts=PTS-STARTPTS[${o}]`); parts.push(o)
  const start = ins.cut + added
  let len = 0
  parts.push(sil(ins.pre)); len += ins.pre
  const at = []
  ins.segs.forEach(([a, b], i) => {
    if (i) { parts.push(sil(ins.gap)); len += ins.gap }
    const d = b - a, n = `g${k++}`
    chains.push(`[1:a]atrim=${r3(a)}:${r3(b)},asetpts=PTS-STARTPTS,volume=${spec.gain_db}dB,afade=t=in:st=0:d=0.01,afade=t=out:st=${r3(d - 0.03)}:d=0.03[${n}]`)
    parts.push(n); at.push(r3(len)); len += d
  })
  parts.push(sil(ins.post)); len += ins.post
  table.push({ id: ins.id, cut: ins.cut, newStart: r3(start), len: r3(len), segStarts: at })
  added += len; prev = ins.cut
}
const last = `o${k++}`; chains.push(`[0:a]atrim=start=${r3(prev)},asetpts=PTS-STARTPTS[${last}]`); parts.push(last)
// split [0:a] and [1:a] as many times as they are used
const uses0 = chains.filter((c) => c.startsWith('[0:a]')).length, uses1 = chains.filter((c) => c.startsWith('[1:a]')).length
let i0 = 0, i1 = 0
const graph = [`[0:a]aformat=sample_rates=${R}:channel_layouts=mono,asplit=${uses0}${Array.from({ length: uses0 }, (_, i) => `[v${i}]`).join('')}`,
  `[1:a]aformat=sample_rates=${R}:channel_layouts=mono,asplit=${uses1}${Array.from({ length: uses1 }, (_, i) => `[n${i}]`).join('')}`,
  ...chains.map((c) => c.startsWith('[0:a]') ? c.replace('[0:a]', `[v${i0++}]`) : c.startsWith('[1:a]') ? c.replace('[1:a]', `[n${i1++}]`) : c),
  `${parts.map((p) => `[${p}]`).join('')}concat=n=${parts.length}:v=0:a=1[out]`].join(';')
const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', path.join(dir, spec.voice), '-i', path.join(dir, spec.adds), '-filter_complex', graph, '-map', '[out]', '-c:a', 'pcm_s16le', OUT], { encoding: 'utf8' })
if (r.status !== 0) { console.error(r.stderr); process.exit(1) }
console.log(JSON.stringify({ added: r3(added), inserts: table }, null, 1))
