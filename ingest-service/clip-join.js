// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// CLIP FIRST (Seb, 2026-11-27: "start the faster clip first method. So we can
// render faster"). A Video Builder set's hooks, bodies and CTAs are each
// edited once, as a clip (server.js /render-edit with clip: true), and every
// video is its clips joined one after another here (server.js
// /assemble-edit), instead of being made again from the start.
//
// The join, measured (test-edit-filters.js): joining the files as they are,
// sound included, put the audio encoder's padding at every join, a 40 ms
// silence each time and the voice later after each one. So the pictures are
// joined as they are (when every clip was written the same way), each exactly
// its frames long, and the sound is read from each clip and made exactly as
// long as its picture. Picture and sound then join at the same moments.

const { execFile } = require('child_process')
const fs = require('fs')
const path = require('path')
const { clipsAudioGraph, clipList, musicChain, musicMix, smoothJoins, smoothChain, FPS, SFX_LIB_LUFS, SFX_MAX_CUES, sfxDb, sfxGraph, LEVEL_LUFS, levelGain } = require('./edit-filters')
const { loudnormJson } = require('./voice-lines')

/** THE SOUND EFFECTS LIBRARY (lib/sfx), in the image next to this file. */
const SFX_DIR = path.join(__dirname, 'sfx')
let sfxLib = null
function sfxLibrary() {
  if (!sfxLib) { try { sfxLib = JSON.parse(fs.readFileSync(path.join(SFX_DIR, 'library.json'), 'utf8')) } catch { sfxLib = { level: SFX_LIB_LUFS, takes: {} } } }
  return sfxLib
}

/** The sounds MVP asked for, as files found in the library: each named and
 *  numbered as the library is, inside the video; the rest counted as missing. */
function sfxFiles(raw, seconds) {
  const lib = sfxLibrary()
  const asked = raw && Array.isArray(raw.cues) ? raw.cues.slice(0, SFX_MAX_CUES) : []
  const found = []
  let missing = 0
  for (const c of asked) {
    const name = String((c && c.name) || ''), take = Math.floor(Number(c && c.take)), at = Number(c && c.at)
    const key = `${name}-${take}`
    const file = path.join(SFX_DIR, `${key}.mp3`)
    if (!/^[a-z]+(-[a-z]+)*$/.test(name) || !(take >= 1 && take <= 9) || !(at >= 0 && at < seconds) || !fs.existsSync(file)) { missing++; continue }
    const t = lib.takes && lib.takes[key]
    found.push({ file, at, gain: Math.max(-20, Math.min(6, Number(c.gain) || 0)), loudest: t && Number.isFinite(Number(t.loudest)) ? Number(t.loudest) : Number(lib.level) || SFX_LIB_LUFS })
  }
  return { found, missing }
}

/** The joined voice's loudness (LUFS), measured; null when it cannot be. */
function voiceLufs(clips, frames, timeoutMs, gains = null) {
  const graph = `${clipsAudioGraph(frames.map((f) => f / FPS), 0, gains)};[aj]loudnorm=print_format=json[o]`
  return new Promise((resolve) => {
    execFile('ffmpeg', ['-hide_banner', '-nostats', ...clips.flatMap((c) => ['-i', c.file]), '-filter_complex', graph, '-map', '[o]', '-f', 'null', '-'], { maxBuffer: 1024 * 1024 * 16, timeout: timeoutMs, killSignal: 'SIGKILL' }, (err, _so, se) => {
      const m = err ? null : loudnormJson(se)
      const v = m ? Number(m.input_i) : NaN
      resolve(Number.isFinite(v) && v > -60 ? Math.round(v * 10) / 10 : null)
    })
  })
}

/** One clip's own loudness (LUFS), or null when it cannot be measured. */
function clipLufs(file, timeoutMs) {
  return new Promise((resolve) => {
    execFile('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { maxBuffer: 1024 * 1024 * 16, timeout: timeoutMs, killSignal: 'SIGKILL' }, (err, _so, se) => {
      const m = err ? null : loudnormJson(se)
      const v = m ? Number(m.input_i) : NaN
      resolve(Number.isFinite(v) && v > -70 ? Math.round(v * 10) / 10 : null)
    })
  })
}

/** Each clip measured (two at a time) and its gain to LEVEL_LUFS. */
async function levelClips(clips, timeoutMs = 60_000) {
  const before = new Array(clips.length).fill(null)
  for (let i = 0; i < clips.length; i += 2) await Promise.all(clips.slice(i, i + 2).map(async (c, j) => { before[i + j] = await clipLufs(c.file, timeoutMs) }))
  return { target: LEVEL_LUFS, before, gains: before.map(levelGain) }
}

/** Every Video Builder clip's picture is written the same way, so clips join
 *  as they are (join-takes ffprobeInfo `sig` compares how each file was
 *  written, colour tags included: an HDR clip brought to normal colour is
 *  tagged as normal colour, like the rest). */
const CLIP_VIDEO_ARGS = ['-profile:v', 'high', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv']

function run(args, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { maxBuffer: 1024 * 1024 * 64, timeout: timeoutMs, killSignal: 'SIGKILL' }, (err, _so, se) => {
      if (err) reject(new Error(`${label}: ` + (((se && se.trim()) || err.message || 'failed') + (err.signal ? ` [signal ${err.signal}]` : '')).slice(-400)))
      else resolve()
    })
  })
}

/** A clip's picture length in frames, from its header (counted when the
 *  header does not say). 0 when it cannot be read. */
function clipFrames(file) {
  const ask = (args) => new Promise((resolve) => {
    execFile('ffprobe', ['-v', 'error', '-select_streams', 'v:0', ...args, '-of', 'csv=p=0', file], { timeout: 60_000, killSignal: 'SIGKILL' }, (err, out) => {
      const n = Number(String(out || '').trim().split(/[\s,]+/)[0])
      resolve(!err && Number.isFinite(n) && n > 0 ? Math.round(n) : 0)
    })
  })
  return ask(['-show_entries', 'stream=nb_frames']).then((n) => n || ask(['-count_packets', '-show_entries', 'stream=nb_read_packets']))
}

/** What is wrong with a clip downloaded to be joined, in words, or null when
 *  it is a finished clip with picture and sound (Seb, 2026-12-02: "Clip 3 of
 *  this video could not be used: it is not a finished clip with picture and
 *  sound", one message for four different problems, so nobody could tell
 *  which). Pure. */
function clipProblem(info, frames, bytes) {
  const n = Number(bytes) || 0
  if (n <= 0) return 'its file came back empty'
  const size = n >= 1024 * 1024 ? `${Math.round((n / 1024 / 1024) * 10) / 10} MB` : `${Math.max(1, Math.round(n / 1024))} KB`
  if (!info) return `its file (${size}) could not be opened as a video`
  if (!info.w) return `its file (${size}) has no picture in it`
  if (!info.hasAudio) return `its file (${size}) has no sound track`
  if (!frames) return `its file (${size}) has a picture with no frames that could be counted`
  return null
}

/**
 * Clips joined into one video at `${work}/out.mp4`.
 *   clips: [{ file, frames, info: { sig } }] in order (each a finished clip)
 *   music: { file, volume } | null, looped under the whole video
 *   sfx: { under, cues: [{ name, take, at, gain }] } | null, the sound
 *        effects (lib/sfx), each `under` dB under the voice's measured level
 * Answers { file, seconds, remade (the pictures had to be made again to
 * join), mixed (the music is in), sfx (what was done with the sound effects:
 * { mixed, missing, voice } or { left: why }; null when none were asked) }.
 * Sound effects that cannot be mixed leave the video without them, said.
 */
async function joinClips({ clips, music = null, sfx = null, level = false, work, threads = '2', smooth = false, onPct = () => {} }) {
  if (!Array.isArray(clips) || !clips.length) throw new Error('no clips to join')
  const frames = clips.map((c) => c.frames)
  const total = frames.reduce((a, b) => a + b, 0)
  const seconds = Math.round((total / FPS) * 1000) / 1000
  const picture = path.join(work, 'picture.mp4')
  const sameWay = clips.every((c) => c.info && c.info.sig && c.info.sig === clips[0].info.sig)
  // SMOOTH CUTS where one clip meets the next (edit-filters smoothChain): the
  // pictures are made once more to blend them, so they are not joined as they are.
  const at = []
  frames.reduce((n, f, i) => { if (i > 0) at.push(n); return n + f }, 0)
  const blends = smooth ? smoothJoins(at, total) : []
  let remade = !sameWay || blends.length > 0
  if (sameWay && !blends.length) {
    fs.writeFileSync(path.join(work, 'list.txt'), clipList(clips.map((c) => c.file), frames))
    try {
      await run(['-f', 'concat', '-safe', '0', '-i', path.join(work, 'list.txt'), '-map', '0:v:0', '-c', 'copy', '-y', picture], 5 * 60_000, 'joining the clips')
      // Checked: as many frames as the clips have together, else made again.
      if (await clipFrames(picture) !== total) remade = true
    } catch { remade = true }
  }
  if (remade) {
    const each = clips.map((c, i) => `[${i}:v:0]setpts=PTS-STARTPTS,fps=${FPS},scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,trim=end_frame=${c.frames}[v${i}]`)
    const blend = smoothChain('vc', blends, 'v')
    await run([...clips.flatMap((c) => ['-i', c.file]), '-filter_complex', `${each.join(';')};${clips.map((_, i) => `[v${i}]`).join('')}concat=n=${clips.length}:v=1:a=0${blend ? `[vc];${blend}` : '[v]'}`,
      '-map', '[v]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-threads', String(threads), ...CLIP_VIDEO_ARGS, '-y', picture], 10 * 60_000, 'making the clips the same')
  }
  onPct(60)
  const out = path.join(work, 'out.mp4')
  // THE VOICE LEVELLED (Labs): each clip to the same loudness before the music and the sounds go on; said either way.
  let levelSaid = null
  if (level) {
    try { levelSaid = await levelClips(clips) } catch (e) { levelSaid = { left: String((e && e.message) || e).slice(0, 160) } }
  }
  const gains = levelSaid && Array.isArray(levelSaid.gains) ? levelSaid.gains : null
  const sound = clipsAudioGraph(frames.map((f) => f / FPS), 1, gains)
  const inputs = ['-i', picture, ...clips.flatMap((c) => ['-i', c.file])]
  // THE SOUND EFFECTS, over the voice and the music; on any failure the video is made without them, said.
  let sfxSaid = null
  const fx = sfx ? sfxFiles(sfx, seconds) : null
  if (fx && fx.found.length) {
    try {
      const voice = await voiceLufs(clips, frames, 2 * 60_000, gains)
      const under = Math.max(4, Math.min(20, Number(sfx.under) || 10))
      const cues = fx.found.map((c) => ({ at: c.at, db: sfxDb(voice, under, c.loudest, c.gain) }))
      const withMusic = !!(music && music.file)
      const base = withMusic ? `${sound};${musicChain(clips.length + 1, seconds, music.volume)};${musicMix('aj', 2)}` : sound
      const graph = `${base};${sfxGraph(clips.length + 1 + (withMusic ? 1 : 0), cues, withMusic ? 'amx' : 'aj')}`
      await run([...inputs, ...(withMusic ? ['-stream_loop', '-1', '-i', music.file] : []), ...fx.found.flatMap((c) => ['-i', c.file]), '-filter_complex', graph, '-map', '0:v:0', '-map', '[afx]',
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-t', String(seconds), '-movflags', '+faststart', '-y', out], 5 * 60_000, 'the sound effects')
      sfxSaid = { mixed: cues.length, missing: fx.missing, voice }
    } catch (e) { sfxSaid = { left: String((e && e.message) || e).slice(0, 160) } }
  } else if (fx) sfxSaid = { mixed: 0, missing: fx.missing }
  if (sfxSaid && sfxSaid.mixed) { onPct(95); return { file: out, seconds, remade, mixed: !!(music && music.file), smoothed: blends.length, sfx: sfxSaid, level: levelSaid } }
  if (music && music.file) {
    const graph = `${sound};${musicChain(clips.length + 1, seconds, music.volume)};${musicMix('aj', 2)}`
    await run([...inputs, '-stream_loop', '-1', '-i', music.file, '-filter_complex', graph, '-map', '0:v:0', '-map', '[amx]',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-t', String(seconds), '-movflags', '+faststart', '-y', out], 5 * 60_000, 'the music')
  } else {
    await run([...inputs, '-filter_complex', sound, '-map', '0:v:0', '-map', '[aj]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-y', out], 5 * 60_000, 'the sound')
  }
  onPct(95)
  return { file: out, seconds, remade, mixed: !!(music && music.file), smoothed: blends.length, sfx: sfxSaid, level: levelSaid }
}

module.exports = { CLIP_VIDEO_ARGS, clipFrames, clipProblem, joinClips, sfxFiles, SFX_DIR, clipLufs, levelClips }
