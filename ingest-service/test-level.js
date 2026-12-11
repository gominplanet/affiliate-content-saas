// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE VOICE LEVELLED ON THE VIDEO SERVER (lib/set-eyes step 1; Seb,
// 2026-12-10). Each clip of a Video Builder video is measured and brought to
// the same loudness as the clips are joined, so a hook recorded close to the
// phone and a body recorded across the room sound as loud. The gain, the
// graph, and a real join made with ffmpeg: the two clips come out level, a
// clip that cannot be brought all the way is moved as far as allowed, and a
// join that did not ask is left as it was.

const { execFileSync, spawnSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const E = require('./edit-filters')
const { joinClips, levelClips } = require('./clip-join')

const fails = []
const check = (name, ok, detail) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8')

// ── The gain ─────────────────────────────────────────────────────────────────
check('the target is the usual phone video level', E.LEVEL_LUFS === -16 && E.LEVEL_MAX === 12 && E.LEVEL_CEILING > 0.7 && E.LEVEL_CEILING < 1)
check('a quiet clip is raised, a loud one lowered', E.levelGain(-22) === 6 && E.levelGain(-10.5) === -5.5)
check('never more than 12 dB either way', E.levelGain(-40) === 12 && E.levelGain(5) === -12)
check('a clip not measured, or silent, is left as it is', E.levelGain(null) === 0 && E.levelGain(undefined) === 0 && E.levelGain(-60) === 0 && E.levelGain(NaN) === 0)
check('to a tenth of a dB', E.levelGain(-19.04) === 3)

// ── The graph ────────────────────────────────────────────────────────────────
const plain = E.clipsAudioGraph([1.5, 1.5], 1)
const levelled = E.clipsAudioGraph([1.5, 1.5], 1, [3.2, -1])
check('no gains: the sound graph as before (no volume, no limiter)', !/volume=/.test(plain) && !/alimiter/.test(plain))
check('each clip set to its own gain', /volume=3\.2dB/.test(levelled) && /volume=-1(\.0)?dB/.test(levelled))
check('a limiter after, so a raised clip never clips', /alimiter=limit=0\.84:level=false\[aj\]/.test(levelled))
check('gains of zero: nothing added', E.clipsAudioGraph([1.5, 1.5], 1, [0, 0]) === plain)

// ── Wired ────────────────────────────────────────────────────────────────────
const SV = read('server.js'), CJ = read('clip-join.js')
check('the join levels only when asked', /level: it\.level === true/.test(SV) && /if \(level\) \{/.test(CJ))
check('the result says what it did, or why not', /\.\.\.\(it\.level === true \? \{ level: levelSaid \|\| \{ left: 'the video server did not level it' \} \} : \{\}\)/.test(SV))
{
  // Until 2026-12-11 /assemble-edit's own list of each video's asks left these out, so assembleOne never
  // saw them: no video was levelled, blended or given its sound effects.
  const batch = SV.slice(SV.indexOf("app.post('/assemble-edit'"), SV.indexOf('res.status(202).json({ accepted: true, items: items.length'))
  check('the batch keeps each video\u2019s asks: levelled, blended, its sound effects', batch.length > 0 && /level: !!\(it && it\.level === true\)/.test(batch) && /smooth: !!\(it && it\.smooth === true\)/.test(batch) && /sfx: it && it\.sfx && typeof it\.sfx === 'object'/.test(batch))
}
check('a measure that fails leaves the voice as it was, said', /catch \(e\) \{ levelSaid = \{ left: /.test(CJ))
check('the sound effects are set against the levelled voice', /voiceLufs\(clips, frames, 2 \* 60_000, gains\)/.test(CJ))

// ── Made with ffmpeg ─────────────────────────────────────────────────────────
async function live() {
  if (spawnSync('ffmpeg', ['-hide_banner', '-version']).status !== 0) return
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'level-test-'))
  try {
    const clip = (name, colour, volume) => {
      const f = path.join(dir, name)
      execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=${colour}:s=108x192:r=30:d=3`, '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=3',
        '-af', `volume=${volume},aformat=channel_layouts=stereo`, '-t', '3', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-y', f])
      return { file: f, frames: 90, info: { sig: 'same' } }
    }
    const lufs = (f, from, len) => {
      const se = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-ss', String(from), '-t', String(len), '-i', f, '-vn', '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
      const m = se.match(/"input_i"\s*:\s*"(-?[\d.]+|-inf)"/)
      return m && m[1] !== '-inf' ? Number(m[1]) : null
    }
    // A loud hook and a quiet body, both within reach of the target (the test tone is 1/8 full scale, so about -19 and -27 LUFS).
    const clips = [clip('loud.mp4', 'blue', 1.4), clip('quiet.mp4', 'red', 0.55)]
    const before = [lufs(clips[0].file, 0, 3), lufs(clips[1].file, 0, 3)]
    const m = await levelClips(clips)
    check('each clip measured', m.target === -16 && m.before.every((b, i) => b != null && Math.abs(b - before[i]) < 0.6), { m, before })
    check('the quiet one raised more than the loud one', m.gains[1] > m.gains[0] + 6, m.gains)
    const work = fs.mkdtempSync(path.join(dir, 'w-'))
    const r = await joinClips({ clips, work, level: true })
    check('the join says how it levelled', r.level && Array.isArray(r.level.gains) && r.level.gains.length === 2, r.level)
    const a = lufs(r.file, 0.3, 2.4), b = lufs(r.file, 3.3, 2.4)
    check('after: the two clips as loud as each other', a != null && b != null && Math.abs(a - b) < 1.5, { a, b, before })
    check('after: both near the target', Math.abs(a + 16) < 1.5 && Math.abs(b + 16) < 1.5, { a, b })
    // A clip too quiet to bring all the way: moved the most allowed, never clipped.
    const far = [clip('far-a.mp4', 'green', 1.4), clip('far-b.mp4', 'yellow', 0.2)]
    const work2 = fs.mkdtempSync(path.join(dir, 'w-'))
    const f = await joinClips({ clips: far, work: work2, level: true })
    check('a whisper raised by the most allowed, and said', f.level && f.level.gains[1] === 12, f.level)
    const peak = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', f.file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr.match(/max_volume:\s*(-?[\d.]+) dB/)
    check('nothing louder than the limiter allows', peak && Number(peak[1]) <= -1.0, peak && peak[1])
    // Not asked: nothing said, the join as before.
    const work3 = fs.mkdtempSync(path.join(dir, 'w-'))
    const none = await joinClips({ clips, work: work3 })
    const c = lufs(none.file, 0.3, 2.4), d = lufs(none.file, 3.3, 2.4)
    check('not asked: nothing said, the clips left as they were', none.level === null && c != null && d != null && Math.abs(c - d) > 6, { level: none.level, c, d })
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}

live().catch((e) => fails.push(`the live join threw: ${e && e.message}`)).finally(() => {
  if (fails.length) { console.error(`test-level: ${fails.length} failed`); for (const f of fails) console.error(`  ✗ ${f}`); process.exit(1) }
  console.log('test-level: each clip measured and brought to -16 LUFS as the video is joined, never past 12 dB or the limiter, said back')
})
