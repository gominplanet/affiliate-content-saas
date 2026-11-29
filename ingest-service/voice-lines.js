// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ONE RECORDING BECOMES A LINE TABLE, AND EACH VIDEO ITS OWN VOICE (Seb,
// 2026-11-28: "i want MVP to work like my claude local editor works"). The
// creator reads every line of the brand's sheet once into one file. MVP finds
// each line in the words (lib/voice-lines); this measures where each take
// really starts and stops on the waveform, never from the transcript alone:
// the first and last 10 ms windows more than 10 dB above the room's noise
// floor, with 60 ms kept before the first sound and 120 ms after the last so
// a soft ending is never clipped. It also lists the silences inside a take,
// the only places a line may be cut.
//
// Then each planned video's voice is joined from its takes: 0.4 s of silence
// after the hook, 0.3 s between body lines, 0.45 s before the CTA (MVP sends
// the gaps), an 8 ms fade in and a 30 ms fade out on each piece, never a cut
// inside a word, and the whole leveled to -19 LUFS (two passes), the level it
// came out at measured and reported.

const { execFile, spawn } = require('child_process')

const RATE = 16000
const WIN = 0.01
/** How far above the room's noise a window must be to be sound. */
const ABOVE_FLOOR_DB = 10
const KEEP_BEFORE = 0.06
const KEEP_AFTER = 0.12
const FADE_IN = 0.008
const FADE_OUT = 0.03
const VOICE_LUFS = -19
const VOICE_TP = -2

/** The recording as 16 kHz mono samples. */
function pcmOf(file, auth = null, timeoutMs = 180_000) {
  return new Promise((resolve, reject) => {
    const args = ['-hide_banner', '-loglevel', 'error', ...(auth ? ['-headers', `Authorization: ${auth}\r\n`] : []), '-i', file, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1']
    const p = spawn('ffmpeg', args)
    const chunks = []
    let err = ''
    const timer = setTimeout(() => { try { p.kill('SIGKILL') } catch { /* gone */ } }, timeoutMs)
    p.stdout.on('data', (d) => chunks.push(d))
    p.stderr.on('data', (d) => { err = (err + String(d)).slice(-1000) })
    p.on('error', (e) => { clearTimeout(timer); reject(e) })
    p.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0) return reject(new Error(`reading the sound: ${err.trim() || `exit ${code}`}`))
      const b = Buffer.concat(chunks)
      resolve(new Int16Array(b.buffer, b.byteOffset, Math.floor(b.byteLength / 2)))
    })
  })
}

/** Loudness of each 10 ms window, in dBFS. Pure. */
function windowDb(pcm, rate = RATE) {
  const n = Math.max(1, Math.round(rate * WIN))
  const out = new Float32Array(Math.ceil(pcm.length / n))
  for (let w = 0; w < out.length; w++) {
    let sum = 0
    const a = w * n, b = Math.min(pcm.length, a + n)
    for (let i = a; i < b; i++) { const x = pcm[i] / 32768; sum += x * x }
    const rms = Math.sqrt(sum / Math.max(1, b - a))
    out[w] = rms > 0 ? 20 * Math.log10(rms) : -120
  }
  return out
}

/** The room's noise: the quietest tenth of the windows. Pure. */
function noiseFloor(db) {
  if (!db.length) return -90
  const s = Array.from(db).sort((a, b) => a - b)
  return Math.max(-90, s[Math.floor(s.length * 0.1)])
}

const idx = (t) => Math.max(0, Math.round(t / WIN))
const sec = (i) => Math.round(i * WIN * 1000) / 1000

/** One take's real edges. `take` comes from the words (start, end), with the
 *  neighbours' times (prevEnd, nextStart) so an edge never reaches into the
 *  line before or after. Pure. */
function refineTake(db, floor, take, duration) {
  const loud = floor + ABOVE_FLOOR_DB
  const lo = Math.max(0, take.start - 0.35, Number.isFinite(take.prevEnd) ? take.prevEnd + 0.02 : 0)
  const hi = Math.min(duration, take.end + 0.5, Number.isFinite(take.nextStart) ? take.nextStart - 0.02 : Infinity)
  let first = -1
  for (let i = idx(lo); i <= Math.min(db.length - 1, idx(take.start + 0.3)); i++) if (db[i] > loud) { first = i; break }
  let last = -1
  for (let i = Math.min(db.length - 1, idx(hi) - 1); i >= idx(Math.max(lo, take.end - 0.3)); i--) if (db[i] > loud) { last = i; break }
  const soundStart = first >= 0 ? sec(first) : take.start
  const soundEnd = last >= 0 ? sec(last + 1) : take.end
  const start = Math.max(lo, soundStart - KEEP_BEFORE)
  const end = Math.min(hi, Math.max(soundEnd + KEEP_AFTER, start + 0.2))
  return { start: Math.round(start * 1000) / 1000, end: Math.round(end * 1000) / 1000, soundStart, soundEnd, edges: first >= 0 && last >= 0 ? 'waveform' : 'transcript' }
}

/** The silences inside a stretch, at least `min` seconds long. Pure. */
function silencesIn(db, floor, from, to, min = 0.12) {
  const loud = floor + ABOVE_FLOOR_DB
  const out = []
  let run = -1
  const a = idx(from), b = Math.min(db.length, idx(to))
  for (let i = a; i <= b; i++) {
    const quiet = i < b && db[i] <= loud
    if (quiet && run < 0) run = i
    if (!quiet && run >= 0) { if ((i - run) * WIN >= min) out.push([sec(run), sec(i)]); run = -1 }
  }
  return out
}

/** The filter that joins one video's pieces: each trimmed, faded in 8 ms and
 *  out 30 ms, followed by its silence, then all in a row. Pure. */
function joinFilter(pieces) {
  const parts = pieces.map((p, i) => {
    const len = Math.max(0.05, p.end - p.start)
    const gap = Math.max(0, Number(p.gap) || 0)
    return `[0:a]atrim=start=${p.start.toFixed(3)}:end=${p.end.toFixed(3)},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=mono,afade=t=in:st=0:d=${FADE_IN},afade=t=out:st=${Math.max(0, len - FADE_OUT).toFixed(3)}:d=${FADE_OUT}${gap > 0 ? `,apad=pad_dur=${gap.toFixed(3)}` : ''}[p${i}]`
  })
  return `${parts.join(';')};${pieces.map((_, i) => `[p${i}]`).join('')}concat=n=${pieces.length}:v=0:a=1[joined]`
}

/** Where each piece starts in the joined voice, and how long it runs. Pure. */
function joinOffsets(pieces) {
  let at = 0
  const out = []
  for (const p of pieces) {
    const len = Math.max(0.05, p.end - p.start)
    out.push(Math.round(at * 1000) / 1000)
    at += len + Math.max(0, Number(p.gap) || 0)
  }
  return { offsets: out, seconds: Math.round(at * 1000) / 1000 }
}

/** The JSON loudnorm prints, read from ffmpeg's log. Pure. */
function loudnormJson(text) {
  const m = String(text || '').match(/\{[^{}]*"input_i"[^{}]*\}/)
  if (!m) return null
  try { return JSON.parse(m[0]) } catch { return null }
}

function ffmpegLog(args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', ['-hide_banner', '-nostats', ...args], { maxBuffer: 1024 * 1024 * 16, timeout: timeoutMs, killSignal: 'SIGKILL' }, (err, _so, se) => {
      if (err) reject(new Error(String((se && se.trim()) || err.message).slice(-400)))
      else resolve(String(se || ''))
    })
  })
}

/** One video's voice: joined, leveled to -19 LUFS in two passes, written to
 *  `out` (AAC). Returns where each piece sits and the level measured on the
 *  finished file. */
async function joinVoice({ src, pieces, out, timeoutMs = 180_000 }) {
  const graph = joinFilter(pieces)
  const pass1 = await ffmpegLog(['-i', src, '-filter_complex', `${graph};[joined]loudnorm=I=${VOICE_LUFS}:TP=${VOICE_TP}:LRA=11:print_format=json[o]`, '-map', '[o]', '-f', 'null', '-'], timeoutMs)
  const m = loudnormJson(pass1)
  const second = m && Number.isFinite(Number(m.input_i)) && Number(m.input_i) > -70
    ? `loudnorm=I=${VOICE_LUFS}:TP=${VOICE_TP}:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`
    : `loudnorm=I=${VOICE_LUFS}:TP=${VOICE_TP}:LRA=11`
  await ffmpegLog(['-i', src, '-filter_complex', `${graph};[joined]${second},aresample=48000[o]`, '-map', '[o]', '-ac', '1', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-y', out], timeoutMs)
  const check = loudnormJson(await ffmpegLog(['-i', out, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], timeoutMs))
  const { offsets, seconds } = joinOffsets(pieces)
  return { offsets, seconds, lufs: check ? Math.round(Number(check.input_i) * 10) / 10 : null, truePeak: check ? Math.round(Number(check.input_tp) * 10) / 10 : null }
}

/** A TALKING TAKE JOINED LINE BY LINE (Seb, 2026-11-28: "If users want to do
 *  talking method, that should be also taken into consideration"): each
 *  piece of the one long take cut from its own first frame, upright
 *  1080x1920 at 30 fps, normal colour, its sound faded 8 ms in and 30 ms out;
 *  the pieces joined end to end (a talking cut is a jump cut, no silence
 *  between), and the sound leveled to -19 LUFS in two passes. */
async function joinTalking({ src, pieces, out, hdr = null, dir, timeoutMs = 240_000 }) {
  const path = require('path')
  const fs = require('fs')
  const files = []
  for (const [i, p] of pieces.entries()) {
    const len = Math.max(0.1, p.end - p.start)
    const f = path.join(dir, `talk${i}.mp4`)
    await ffmpegLog(['-ss', p.start.toFixed(3), '-i', src, '-t', len.toFixed(3), '-map', '0:v:0', '-map', '0:a:0',
      '-vf', `${hdr ? `${hdr},` : ''}scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,format=yuv420p,setsar=1`,
      '-af', `aformat=sample_rates=48000:channel_layouts=stereo,afade=t=in:st=0:d=${FADE_IN},afade=t=out:st=${Math.max(0, len - FADE_OUT).toFixed(3)}:d=${FADE_OUT}`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-g', '30', '-bf', '0', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-y', f], timeoutMs)
    files.push(f)
  }
  const list = path.join(dir, 'talk.txt')
  fs.writeFileSync(list, files.map((f) => `file '${f}'`).join('\n'))
  const joined = path.join(dir, 'talk-joined.mp4')
  await ffmpegLog(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-y', joined], timeoutMs)
  const m = loudnormJson(await ffmpegLog(['-i', joined, '-af', `loudnorm=I=${VOICE_LUFS}:TP=${VOICE_TP}:LRA=11:print_format=json`, '-f', 'null', '-'], timeoutMs))
  const second = m && Number(m.input_i) > -70
    ? `loudnorm=I=${VOICE_LUFS}:TP=${VOICE_TP}:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`
    : `loudnorm=I=${VOICE_LUFS}:TP=${VOICE_TP}:LRA=11`
  await ffmpegLog(['-i', joined, '-c:v', 'copy', '-af', `${second},aresample=48000`, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', '-y', out], timeoutMs)
  const check = loudnormJson(await ffmpegLog(['-i', out, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], timeoutMs))
  const { offsets, seconds } = joinOffsets(pieces.map((p) => ({ ...p, gap: 0 })))
  // WHERE EACH LINE STARTS, IN FRAMES, counted in the files as made (not
  // from the asked lengths), so the render's smooth cuts land on the joins.
  const counts = []
  for (const f of files) counts.push(await new Promise((resolve) => require('child_process').execFile('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_packets', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', f], { timeout: 60_000 }, (err, out) => { const n = Number(String(out || '').trim()); resolve(!err && Number.isFinite(n) ? n : null) })))
  const jumps = counts.every((n) => n != null) ? counts.slice(0, -1).reduce((acc, n) => [...acc, (acc.length ? acc[acc.length - 1] : 0) + n], []) : null
  for (const f of [...files, joined]) { try { fs.unlinkSync(f) } catch { /* ignore */ } }
  return { offsets, seconds, jumps, lufs: check ? Math.round(Number(check.input_i) * 10) / 10 : null, truePeak: check ? Math.round(Number(check.input_tp) * 10) / 10 : null }
}

module.exports = { joinTalking, pcmOf, windowDb, noiseFloor, refineTake, silencesIn, joinFilter, joinOffsets, loudnormJson, joinVoice, RATE, WIN, ABOVE_FLOOR_DB, KEEP_BEFORE, KEEP_AFTER, FADE_IN, FADE_OUT, VOICE_LUFS }
