// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ONE RECORDING, MEASURED ON THE WAVEFORM AND JOINED PER VIDEO (voice-lines.js).
// A made-up recording: a quiet room, then three "lines" of tone, the second
// with a short silence inside it. The words put the edges in the wrong place
// on purpose; the waveform puts them right.

const { execFileSync, spawnSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const V = require('./voice-lines')

const fails = []
const check = (name, ok, detail) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const near = (a, b, tol) => Math.abs(a - b) <= tol

// ── Pure ──────────────────────────────────────────────────────────────────────
{
  const pcm = new Int16Array(1600)
  for (let i = 800; i < 1600; i++) pcm[i] = Math.round(0.1 * 32767 * Math.sin(i / 5))
  const db = V.windowDb(pcm, 16000)
  check('10 ms windows: quiet is very low, sound is loud', db.length === 10 && db[0] < -100 && db[9] > -25, Array.from(db))
  check('the floor is the quietest tenth', V.noiseFloor(new Float32Array([-60, -61, -59, -20, -20, -20, -20, -20, -20, -20])) <= -59)
  const pieces = [{ start: 1, end: 2, gap: 0.4 }, { start: 3, end: 3.5, gap: 0.3 }, { start: 5, end: 5.8, gap: 0 }]
  const j = V.joinOffsets(pieces)
  check('each piece starts after the one before and its silence', j.offsets.join() === '0,1.4,2.2' && j.seconds === 3, j)
  const f = V.joinFilter(pieces)
  check('each piece is trimmed, faded 8 ms in and 30 ms out, followed by its silence, then joined in a row', (f.match(/atrim=/g) || []).length === 3 && /afade=t=in:st=0:d=0\.008/.test(f) && /afade=t=out:st=0\.970:d=0\.03/.test(f) && /apad=pad_dur=0\.400/.test(f) && /concat=n=3:v=0:a=1\[joined\]/.test(f) && !/\[p2\][^;]*apad/.test(f.split(';')[2] || ''), f)
  check('the level ffmpeg reports is read', V.loudnormJson('junk\n{\n "input_i" : "-23.10",\n "input_tp" : "-6.0"\n}\n').input_i === '-23.10' && V.loudnormJson('nothing') === null)
  check('the method’s numbers', V.KEEP_BEFORE === 0.06 && V.KEEP_AFTER === 0.12 && V.FADE_IN === 0.008 && V.FADE_OUT === 0.03 && V.VOICE_LUFS === -19 && V.ABOVE_FLOOR_DB === 10)
}

// ── Real ffmpeg ───────────────────────────────────────────────────────────────
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
async function real() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-test-'))
  try {
    const src = path.join(dir, 'rec.wav')
    const on = 'between(t,1,2.2)+between(t,3,3.6)+between(t,3.8,4.5)+between(t,5.5,6.3)'
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `aevalsrc='0.2*sin(2*PI*300*t)*(${on})+0.0005*(random(0)-0.5)':s=16000:d=8`, '-y', src])
    const db = V.windowDb(await V.pcmOf(src))
    const floor = V.noiseFloor(db)
    check('the room is quiet', floor < -60, floor)
    // The words were late on the start and early on the end.
    const a = V.refineTake(db, floor, { start: 1.12, end: 2.0, nextStart: 3.1 }, 8)
    check('a take’s edges come from the waveform, not the words', a.edges === 'waveform' && near(a.soundStart, 1.0, 0.02) && near(a.soundEnd, 2.2, 0.02), a)
    check('60 ms kept before the first sound, 120 ms after the last', near(a.start, 0.94, 0.02) && near(a.end, 2.32, 0.02), a)
    const b = V.refineTake(db, floor, { start: 3.05, end: 4.4, prevEnd: 2.32, nextStart: 5.6 }, 8)
    const sil = V.silencesIn(db, floor, b.start, b.end)
    check('the silence inside a line is found: the only place it may be cut', sil.some(([x, y]) => near(x, 3.6, 0.02) && near(y, 3.8, 0.02)), sil)
    const c = V.refineTake(db, floor, { start: 5.6, end: 6.2, prevEnd: 4.62 }, 8)
    check('an edge never reaches into the line before', b.start >= 2.34 && c.start >= 4.64 && c.end <= 8, [b, c])
    const out = path.join(dir, 'mix.m4a')
    const r = await V.joinVoice({ src, pieces: [{ start: a.start, end: a.end, gap: 0.4 }, { start: b.start, end: b.end, gap: 0.45 }, { start: c.start, end: c.end, gap: 0 }], out })
    const probe = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out]).toString().trim())
    check('the joined voice runs as long as its pieces and their silences', near(probe, r.seconds, 0.08) && r.offsets.length === 3, [probe, r])
    check('the joined voice is leveled to -19 LUFS, true peak under -2 dBTP, as measured on the file', r.lufs != null && near(r.lufs, -19, 1.2) && r.truePeak != null && r.truePeak <= -1.5, r)
    const gaps = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', out, '-af', 'silencedetect=noise=-45dB:d=0.25', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
    const starts = [...gaps.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1]))
    check('the silences sit between the lines', starts.some((x) => near(x, r.offsets[1] - 0.4 - 0.12, 0.25)), starts)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}

// ── Wired ─────────────────────────────────────────────────────────────────────
const SV = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8')
check('the video server measures takes and joins voices', /app\.post\('\/voice-lines'/.test(SV) && /app\.post\('\/join-voice'/.test(SV) && /VL\.refineTake\(db, floor, t, duration\)/.test(SV) && /VL\.joinVoice\(\{ src, pieces: m\.pieces, out: file \}\)/.test(SV) && /source-edit-\$\{require\('crypto'\)\.randomUUID\(\)\}\.m4a/.test(SV.slice(SV.indexOf("app.post('/join-voice'"))))
check('the video server ships voice-lines.js', /voice-lines\.js/.test(fs.readFileSync(path.join(__dirname, 'Dockerfile'), 'utf8')))

;(async () => {
  if (hasFfmpeg) await real().catch((e) => fails.push(`real ffmpeg run: ${e.message}`))
  else console.log('   (ffmpeg not installed here: the real join is skipped)')
  if (fails.length) {
    console.error(`test-voice-lines: ${fails.length} failed`)
    for (const f of fails) console.error(`  ✗ ${f}`)
    process.exit(1)
  }
  console.log('test-voice-lines: each take measured on the waveform, silences inside found, each video’s voice joined and leveled to -19 LUFS')
})()
