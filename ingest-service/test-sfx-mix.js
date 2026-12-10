// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SOUND EFFECTS ON THE VIDEO SERVER (lib/sfx; Seb, 2026-12-10). The library
// in the image, the gain each sound gets against the voice, the graph, and a
// real join made with ffmpeg: the sound lands where it was asked, a sound the
// library does not have is counted and left out, and the music still plays.

const { execFileSync, spawnSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const E = require('./edit-filters')
const { joinClips, sfxFiles, SFX_DIR } = require('./clip-join')

const fails = []
const check = (name, ok, detail) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8')

// ── The library in the image ─────────────────────────────────────────────────
const lib = JSON.parse(read('sfx/library.json'))
const keys = Object.keys(lib.takes)
check('the library: every take it lists is a file next to it', keys.length >= 80 && keys.every((k) => fs.existsSync(path.join(SFX_DIR, `${k}.mp3`))), keys.length)
check('every take levelled: its loudest moment at or under the library level', keys.every((k) => lib.takes[k].loudest <= lib.level + 0.2), lib.level)
check('takes numbered 1, 2, 3 with no gaps', Object.entries(lib.sounds).every(([s, n]) => Array.from({ length: n }, (_, i) => `${s}-${i + 1}`).every((k) => keys.includes(k))))
check('small: the whole library under 4 MB', fs.readdirSync(SFX_DIR).reduce((t, f) => t + fs.statSync(path.join(SFX_DIR, f)).size, 0) < 4 * 1024 * 1024)
check('in the image', /COPY sfx \.\/sfx/.test(read('Dockerfile')))

// ── The gain and the graph ───────────────────────────────────────────────────
check('set under the voice, from the take’s own level', E.sfxDb(-16, 8, -16, 0) === -8 && E.sfxDb(-24, 8, -16, 0) === -16 && E.sfxDb(-16, 8, -28, 0) === 4 && E.sfxDb(-16, 8, -16, -3) === -11)
check('a voice that could not be measured: the usual phone level', E.sfxDb(null, 8, -16, 0) === E.sfxDb(E.SFX_VOICE_GUESS, 8, -16, 0) && E.sfxDb(-Infinity, 8, -16, 0) === E.sfxDb(E.SFX_VOICE_GUESS, 8, -16, 0))
check('never wild', E.sfxDb(-5, 0, -60, 20) === 12 && E.sfxDb(-60, 20, 0, -20) === -40)
const g = E.sfxGraph(3, [{ at: 0.5, db: -8 }, { at: 2.25, db: -12.5 }], 'amx')
check('each sound from its own input, set to its gain, delayed to its moment', /\[3:a\]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=-8\.00dB,adelay=500\|500\[fx0\]/.test(g) && /\[4:a\][^;]*volume=-12\.50dB,adelay=2250\|2250\[fx1\]/.test(g), g)
check('added as they are, the video as long as before', /\[amx\]\[fx0\]\[fx1\]amix=inputs=3:duration=first:dropout_transition=0:normalize=0\[afx\]/.test(g))
const asked = sfxFiles({ cues: [{ name: 'pop', take: 1, at: 1 }, { name: 'pop', take: 9, at: 1 }, { name: '../x', take: 1, at: 1 }, { name: 'ding', take: 1, at: 50 }, { name: 'ding', take: 1, at: 2, gain: 99 }] }, 10)
check('only the library’s own files, inside the video; the rest counted', asked.found.length === 2 && asked.missing === 3 && asked.found[1].gain === 6 && asked.found.every((f) => f.file.startsWith(SFX_DIR)), asked)

// ── Wired ────────────────────────────────────────────────────────────────────
const SV = read('server.js'), CJ = read('clip-join.js')
check('the join mixes them and says what it did', /sfx: it\.sfx && typeof it\.sfx === 'object' \? it\.sfx : null/.test(SV) && /\.\.\.\(it\.sfx \? \{ sfx: sfxSaid \|\| \{ left: 'the video server did not mix them' \} \} : \{\}\)/.test(SV))
check('a mix that fails leaves the video without them, said', /catch \(e\) \{ sfxSaid = \{ left: /.test(CJ) && /if \(sfxSaid && sfxSaid\.mixed\) \{/.test(CJ))
check('the look pass keeps the sound as mixed', /'-c:a', 'copy', '-movflags', '\+faststart', '-y', looked\]/.test(SV))

// ── Made with ffmpeg ─────────────────────────────────────────────────────────
async function live() {
  if (spawnSync('ffmpeg', ['-hide_banner', '-version']).status !== 0) return
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sfx-test-'))
  try {
    const clip = (name, colour) => {
      const f = path.join(dir, name)
      execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=${colour}:s=108x192:r=30:d=1.5`, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '1.5',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-y', f])
      return { file: f, frames: 45, info: { sig: 'same' } }
    }
    const clips = [clip('a.mp4', 'blue'), clip('b.mp4', 'red')]
    const work = fs.mkdtempSync(path.join(dir, 'w-'))
    const r = await joinClips({ clips, work, sfx: { under: 8, cues: [{ name: 'pop', take: 1, at: 0.5, gain: 0 }, { name: 'nope', take: 1, at: 1, gain: 0 }, { name: 'ding', take: 1, at: 9, gain: 0 }] } })
    check('mixed: the one sound the library has, the others counted', r.sfx && r.sfx.mixed === 1 && r.sfx.missing === 2 && r.sfx.voice === null, r.sfx)
    const level = (from, len) => {
      const out = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-ss', String(from), '-t', String(len), '-i', r.file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
      const m = out.match(/max_volume:\s*(-?[\d.]+|-inf) dB/)
      return m ? (m[1] === '-inf' ? -200 : Number(m[1])) : -200
    }
    const at = level(0.45, 0.3), quiet = level(1.6, 0.8)
    check('the pop is heard where it was asked, and nowhere else', at > -40 && quiet < -80, { at, quiet })
    const secs = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', r.file], { encoding: 'utf8' }).trim())
    check('the video as long as its clips', Math.abs(secs - 3) < 0.1, secs)
    // With music: still mixed, the music still in.
    const music = path.join(dir, 'm.mp3')
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=4', '-c:a', 'libmp3lame', '-y', music])
    const work2 = fs.mkdtempSync(path.join(dir, 'w-'))
    const m = await joinClips({ clips, work: work2, music: { file: music, volume: 0.2 }, sfx: { under: 8, cues: [{ name: 'ding', take: 1, at: 2, gain: 0 }] } })
    check('with music: the music and the sound both in', m.mixed === true && m.sfx && m.sfx.mixed === 1, m)
    const work3 = fs.mkdtempSync(path.join(dir, 'w-'))
    const none = await joinClips({ clips, work: work3 })
    check('no sound effects asked: nothing said, the join as before', none.sfx === null && fs.existsSync(none.file))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}

live().catch((e) => fails.push(`the live mix threw: ${e && e.message}`)).finally(() => {
  if (fails.length) { console.error(`test-sfx-mix: ${fails.length} failed`); for (const f of fails) console.error(`  ✗ ${f}`); process.exit(1) }
  console.log('test-sfx-mix: the sound effects library in the image, each sound set under the voice, laid where it was asked, said back')
})
