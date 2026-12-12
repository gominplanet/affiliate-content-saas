// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE REVIEW EDITOR'S ONE PASS (Seb, 2026-10-30: "shoot in one go your video
// review, and then the next file, shoot all of the B-roll ... MVP can use
// those two files to make a proper video review"). Everything an edit asks
// for is one ffmpeg run, so a video is decoded once and encoded once per
// format, which is what keeps it fast and cheap at 200 videos a month:
//   the kept parts of the take, back to back (cuts);
//   B-roll laid over the talk at its moments, the talk's sound underneath;
//   slow push-in zooms; a colour boost;
//   then per format (wide for Amazon and YouTube, vertical for TRYBE and
//   TikTok): the logo, the title, and on vertical the captions.
// Pure: builds the filter graph and its timings; server.js runs it. Tested in
// ingest-service/test-edit-filters.js, including a real render of made-up
// clips when ffmpeg is installed.

const FPS = 30
/** Audio is cut in 1ms steps (asetnsamples), so the sound stays on the
 *  picture over hundreds of cuts. */
const AUDIO_STEP = 48

const r3 = (n) => Math.round(n * 1000) / 1000

/** The parts of the take to keep, on the frame grid: [a, b) in seconds and
 *  as frame numbers, ordered, not overlapping, each at least two frames.
 *  Null when nothing usable is left. */
function snapSegments(raw, maxSec) {
  const out = []
  for (const seg of Array.isArray(raw) ? raw.slice(0, 400) : []) {
    let ka = Math.round(Number(seg && seg[0]) * FPS)
    let kb = Math.round(Math.min(Number(seg && seg[1]), Number.isFinite(maxSec) ? maxSec : Infinity) * FPS)
    if (!Number.isFinite(ka) || !Number.isFinite(kb)) continue
    ka = Math.max(0, ka)
    const prev = out[out.length - 1]
    if (prev && ka < prev.kb) ka = prev.kb // overlap: start where the last one ended
    if (kb - ka < 2) continue
    if (prev && ka === prev.kb) { prev.kb = kb; prev.b = r3(kb / FPS); continue } // touching: one part
    out.push({ ka, kb, a: r3(ka / FPS), b: r3(kb / FPS) })
  }
  return out.length ? out : null
}

/** Seconds of video after the cuts. */
function editSeconds(snapped) {
  return r3(snapped.reduce((n, s) => n + (s.kb - s.ka), 0) / FPS)
}

/** Where each kept part lands in the finished video: [start, end) seconds. */
function outputWindows(snapped) {
  let k = 0
  return snapped.map((s) => { const w = { start: r3(k / FPS), end: r3((k + s.kb - s.ka) / FPS) }; k += s.kb - s.ka; return w })
}

const videoKeep = (snapped) => snapped.map((s) => `between(n,${s.ka},${s.kb - 1})`).join('+')
const audioKeep = (snapped) => snapped.map((s) => `gte(t,${s.a})*lt(t,${s.b})`).join('+')

/** A join's fade, each side, in seconds: so a cut never clicks. */
const JOIN_FADE = 0.012
/** The sound dipped for JOIN_FADE either side of every join in the finished
 *  video (a volume expression on its time, evaluated each millisecond), or
 *  null when nothing was cut. Pure. */
function joinFade(snapped) {
  const joins = outputWindows(snapped).slice(1).map((w) => w.start)
  if (!joins.length) return null
  return joins.map((j) => `min(1,abs(t-${j})/${JOIN_FADE})`).join('*')
}

/** B-roll moments, cleaned: inside the video, not overlapping, at most 24,
 *  each 1 to 8 seconds. at = seconds into the finished video, from = seconds
 *  into the B-roll take. */
function cleanInserts(raw, totalSec, brollSec) {
  const list = (Array.isArray(raw) ? raw : [])
    .map((x) => ({ at: Number(x && x.at), len: Number(x && x.len), from: Number(x && x.from) }))
    .filter((x) => Number.isFinite(x.at) && Number.isFinite(x.len) && Number.isFinite(x.from) && x.at >= 0 && x.from >= 0)
    .sort((p, q) => p.at - q.at)
  const out = []
  for (const x of list) {
    if (out.length >= 24) break
    const prev = out[out.length - 1]
    const at = r3(Math.max(x.at, prev ? prev.at + prev.len : 0))
    let len = Math.min(8, x.len, totalSec - at, Number.isFinite(brollSec) ? brollSec - x.from : Infinity)
    // Whole frames, and the same answer when an already cleaned list is cleaned again.
    len = Math.floor(len * FPS + 0.01) / FPS
    if (len < 1) continue
    out.push({ at, len: r3(len), from: r3(x.from) })
  }
  return out
}

/** The B-roll track holds the pieces back to back; this moves each piece to
 *  its moment in the finished video. T is seconds into the track. */
function trackSetpts(inserts) {
  let start = 0
  const parts = inserts.map((x) => { const p = { s: start, shift: r3(x.at - start) }; start = r3(start + x.len); return p })
  let expr = `${parts[parts.length - 1].shift}`
  for (let i = parts.length - 2; i >= 0; i--) expr = `if(lt(T,${parts[i + 1].s}),${parts[i].shift},${expr})`
  return `T+${expr}`
}
const insertEnable = (inserts) => inserts.map((x) => `between(t,${x.at},${r3(x.at + x.len - 0.001)})`).join('+')

/** Slow push-in on each window (seconds into the finished video): eases to
 *  ZOOM_IN over the first 1.5 seconds, holds, and eases back over the last
 *  0.35 (Seb, 2026-10-30: the 7% ones were too slight to see). */
const ZOOM_IN = 0.12
/** The time of a frame for smoothZoom: perspective numbers frames from 1. */
const FRAME_T = `((in-1)/${FPS})`
function zoomExpr(zooms) {
  const T = FRAME_T
  const terms = zooms.map(([a, b]) => `between(${T},${a},${b})*min(1,(${T}-${a})/1.5)*min(1,(${b}-${T})/0.35)`)
  return `1+${ZOOM_IN}*(${terms.join('+')})`
}
/** SMOOTH ZOOM (Seb, 2026-12-11: "some shots for some reason are jittery ... can we make sure that the image
 *  stays smooth?"). zoompan cut its window on whole pixels, so a push-in or a punch drifted up to 3 px off its
 *  path from one frame to the next, which reads as jitter on a face. perspective draws the same zoom at
 *  sub-pixel positions (cubic; worst 0.04 px off its path, measured). Its frame number `in` counts every
 *  frame, also those `enable` passes through untouched, so it draws only inside the windows (and a frame
 *  either side, where the zoom is 1 and drawing changes nothing) and its clock stays the video's.
 *  zExpr is in FRAME_T; fx, fy is the point the zoom pushes toward (0.5, 0.5 the centre). Pure. */
function smoothZoom(zExpr, fx, fy, windows) {
  const z = `(${zExpr})`
  const x0 = `(W-W/${z})*${fx}`, y0 = `(H-H/${z})*${fy}`
  const x1 = `W*${fx}+W/${z}*${r3(1 - fx)}`, y2 = `H*${fy}+H/${z}*${r3(1 - fy)}`
  const on = windows.map(([a, b]) => `between(n,${Math.max(0, Math.floor(a * FPS) - 1)},${Math.ceil(b * FPS) + 1})`).join('+')
  return `perspective=x0='${x0}':y0='${y0}':x1='${x1}':y1='${y0}':x2='${x0}':y2='${y2}':x3='${x1}':y3='${y2}':interpolation=cubic:eval=frame:enable='${on}'`
}

function cleanZooms(raw, totalSec) {
  const out = []
  for (const z of Array.isArray(raw) ? raw.slice(0, 40) : []) {
    const a = r3(Number(z && z[0])), b = r3(Math.min(Number(z && z[1]), totalSec))
    if (!Number.isFinite(a) || !Number.isFinite(b) || b - a < 1.5) continue // too short to see
    if (out.length && a < out[out.length - 1][1]) continue
    out.push([a, b])
  }
  return out
}

/** THE PUNCH-INS (Seb, 2026-12-12: a long take edited as one video): every
 *  other face shot held pushed in by HOLD_IN, a hard step at its cut, never
 *  eased. Windows in finished seconds, at least a tenth of a second, never
 *  overlapping, at most 80. Pure. */
const HOLD_IN = 0.1
function cleanHolds(raw, totalSec) {
  const out = []
  for (const z of Array.isArray(raw) ? raw.slice(0, 80) : []) {
    const a = r3(Number(z && z[0])), b = r3(Math.min(Number(z && z[1]), totalSec))
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b - a < 0.1) continue
    if (out.length && a < out[out.length - 1][1]) continue
    out.push([a, b])
  }
  return out
}
/** The zoom of the punch-ins at each frame: 1, or 1 + HOLD_IN inside a window
 *  (its last frame before the window's end). Pure. */
function holdExpr(holds) {
  const T = FRAME_T
  const half = r3(0.5 / FPS)
  return `1+${HOLD_IN}*(${holds.map(([a, b]) => `between(${T},${a},${r3(b - half)})`).join('+')})`
}
/** The slow zooms and the punch-ins as one zoom: both at once multiply. Null with neither. Pure. */
function pictureZoom(zooms, holds) {
  if (!zooms.length && !holds.length) return null
  const expr = zooms.length && holds.length ? `(${zoomExpr(zooms)})*(${holdExpr(holds)})` : zooms.length ? zoomExpr(zooms) : holdExpr(holds)
  // A punch-in leans a little above the middle, where a face is in an upright selfie.
  return smoothZoom(expr, 0.5, holds.length ? 0.42 : 0.5, [...zooms, ...holds])
}

const even = (n) => Math.max(2, Math.round(n / 2) * 2)

/** IPHONE HDR (Seb, 2026-10-30, an iPhone 18 Pro take): phones film HDR by
 *  default (HLG, or PQ), and HDR shown as an ordinary video looks grey and
 *  washed out. Such a take is brought to normal colour (tone mapped to
 *  BT.709) after it is made small, so the heavy part runs on fewer pixels.
 *  The transfer is named, so it works whatever tags survive the resize.
 *  Null for a normal take. Pure. */
function hdrChain(transfer) {
  const tin = transfer === 'arib-std-b67' ? 'arib-std-b67' : transfer === 'smpte2084' ? 'smpte2084' : null
  if (!tin) return null
  return `zscale=tin=${tin}:pin=bt2020:min=bt2020nc:t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p`
}

/** The size everything is put together at, before each format is made.
 *  Sideways takes: 16:9, 1080 tall, or 1440 when a vertical version is cut
 *  from it so that one stays sharp. Upright takes: 1080x1920, vertical only. */
function masterSize(srcW, srcH, wantVertical) {
  if (!(srcW > 0 && srcH > 0) || srcW >= srcH) {
    const h = Math.min(wantVertical ? 1440 : 1080, Math.max(720, srcH || 1080))
    return { w: even(h * 16 / 9), h: even(h), upright: false }
  }
  return { w: 1080, h: 1920, upright: true }
}

/** Top-left of a w x h overlay centred on a point of the frame (0 to 1 each
 *  way: the circle on the problem area, Seb's method step 7), kept inside it. Pure. */
function centreAt(xy, W, H, w, h) {
  const cx = Math.min(1, Math.max(0, Number(xy.x))) * W, cy = Math.min(1, Math.max(0, Number(xy.y))) * H
  return { x: Math.round(Math.min(W - w, Math.max(0, cx - w / 2))), y: Math.round(Math.min(H - h, Math.max(0, cy - h / 2))) }
}

/** Top-left of a w x h overlay on a W x H frame, by name (server.js
 *  overlayXY's names). */
function placeAt(position, W, H, w, h) {
  const mx = Math.round(W * 0.04), my = Math.round(H * 0.05)
  switch (position) {
    case 'upper-left': return { x: mx, y: my }
    case 'upper-right': return { x: W - w - mx, y: my }
    case 'top': return { x: Math.round((W - w) / 2), y: my }
    case 'center': return { x: Math.round((W - w) / 2), y: Math.round((H - h) / 2) }
    // Inside the centred 4:5 area (Seb's method, step 7): the offer above the
    // product, centred at 32% of the height; the end cue with its bottom at 84%,
    // above the platform's buttons.
    case 'safe-upper': return { x: Math.round((W - w) / 2), y: Math.max(Math.round(H * 0.265), Math.round(H * 0.32 - h / 2)) }
    case 'safe-lower': return { x: Math.round((W - w) / 2), y: Math.min(Math.round(H * 0.845) - h, Math.round(H * 0.735)) }
    case 'lower-left': return { x: mx, y: H - h - my }
    case 'lower-right': return { x: W - w - mx, y: H - h - my }
    case 'bottom': default: return { x: Math.round((W - w) / 2), y: H - h - my }
  }
}

// ── MUSIC UNDER THE VOICE (Seb, 2026-11-26, the Video Builder) ─────────────
// A music bed the creator made and accepted (lib/music-bed), under every
// video of a set. Seb's rules: brought to one loudness first (beds come out
// of the engines at different levels), quiet under the voice (0.2), in over
// 0.3 s and out over the last 1.4 s, as long as the video: a short bed plays
// again from its start (the input is looped), a long one is cut.
const MUSIC_VOLUME = 0.2
const MUSIC_FADE_IN = 0.3
const MUSIC_FADE_OUT = 1.4
const MUSIC_LUFS = -20

/** The bed's volume, kept between nearly off and as loud as the voice. */
function musicVolume(v) {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.min(1, Math.max(0.02, Math.round(n * 100) / 100)) : MUSIC_VOLUME
}

/** The music input made ready to mix: stereo at 48 kHz, cut to the video's
 *  length, one loudness, faded in and out, at its volume. Pure. */
/** MUSIC FITTED BY TEMPO (Seb's method, step 9: "Fit the track to the voice
 *  length plus the 1.4 s tail by changing its tempo (we used 6-9 %)"): the
 *  speed that makes the track end with the video, or null when that would
 *  change it by more than 9 % (then it is looped and trimmed as before). Pure. */
function musicTempo(trackSec, videoSec) {
  const t = Number(trackSec), v = Number(videoSec)
  if (!(t > 0) || !(v > 0)) return null
  const f = t / v
  return f >= 0.91 && f <= 1.09 && Math.abs(f - 1) > 0.002 ? Math.round(f * 10000) / 10000 : null
}

function musicChain(input, seconds, volume, tempo = null) {
  const len = r3(Math.max(0.5, Number(seconds) || 0))
  const out = r3(Math.max(0, len - MUSIC_FADE_OUT))
  const fmt = 'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo'
  return `[${input}:a]${fmt},${tempo ? `atempo=${tempo},` : ''}atrim=0:${len},asetpts=PTS-STARTPTS,loudnorm=I=${MUSIC_LUFS}:TP=-2:LRA=11,aresample=48000,${fmt},`
    + `afade=t=in:st=0:d=${MUSIC_FADE_IN},afade=t=out:st=${out}:d=${r3(Math.min(MUSIC_FADE_OUT, len))},volume=${musicVolume(volume)}[mus]`
}

/** The voice and the music as one stereo sound, added together as they are
 *  (amerge and pan, which every ffmpeg has; amix would turn the voice down
 *  by half). A one-channel voice goes to both speakers at its full level:
 *  ffmpeg's own way of spreading it plays it 3 dB quieter. Ends with the
 *  voice. Pure. */
function musicMix(voice, channels) {
  return `[${voice}]${stereoChain(channels)}[vst];[vst][mus]amerge=inputs=2,pan=stereo|c0=c0+c2|c1=c1+c3[amx]`
}

/** Any sound as stereo at 48 kHz, a one-channel voice at its full level in
 *  both speakers. Pure. */
function stereoChain(channels) {
  return `${Number(channels) === 1 ? 'pan=stereo|c0=c0|c1=c0,' : ''}aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo`
}

// ── SOUND EFFECTS (lib/sfx; Seb, 2026-12-10) ─────────────────────────────────
// Short sounds from the library in the image (ingest-service/sfx, made by
// scripts/make-sfx-library.mjs), laid over a video's mixed sound at the
// moments MVP placed them, each set a number of dB under the voice's own
// measured loudness, so a quiet recording never gets loud effects.

/** The level each take is made to: its loudest 400 ms (library.json says each one's own). */
const SFX_LIB_LUFS = -16
/** The voice's level when it cannot be measured (a phone voice is usually near it). */
const SFX_VOICE_GUESS = -18
/** At most this many sounds in one video. */
const SFX_MAX_CUES = 16

/** A sound's gain in dB: `under` dB under the voice, from the take's own
 *  loudest moment, plus the cue's own gain; held between -40 and +12. Pure. */
function sfxDb(voiceLufs, under, loudest, gain) {
  const v = voiceLufs != null && Number.isFinite(Number(voiceLufs)) && Number(voiceLufs) > -60 ? Number(voiceLufs) : SFX_VOICE_GUESS
  const l = Number.isFinite(Number(loudest)) ? Number(loudest) : SFX_LIB_LUFS
  return Math.round(Math.max(-40, Math.min(12, v - (Number(under) || 10) - l + (Number(gain) || 0))) * 100) / 100
}

/** The sounds laid over the mixed sound `base`, each read from its own input
 *  (from `first` on), set to its gain and delayed to its moment, added as they
 *  are (amix with normalize=0, so the voice keeps its level). Ends as [afx],
 *  as long as `base`. Pure. */
function sfxGraph(first, cues, base) {
  const each = cues.map((c, i) => {
    const ms = Math.max(0, Math.round((Number(c.at) || 0) * 1000))
    return `[${first + i}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=${(Number(c.db) || 0).toFixed(2)}dB,adelay=${ms}|${ms}[fx${i}]`
  })
  return `${each.join(';')};[${base}]${cues.map((_, i) => `[fx${i}]`).join('')}amix=inputs=${cues.length + 1}:duration=first:dropout_transition=0:normalize=0[afx]`
}

// ── CLIP FIRST (Seb, 2026-11-27: "start the faster clip first method") ──────
// A Video Builder set's hooks, bodies and CTAs are each edited once, as a
// clip, and every video is those clips joined one after another (server.js
// /assemble-edit), not made again from the start. For the join to be clean:
// every clip's sound fades in and out at its very ends (so a join never
// clicks), every clip's sound is stereo at 48 kHz, and every clip's picture
// is encoded the same way (server.js CLIP_VIDEO_ARGS), so they join as they
// are, without being made again.

/** The sound of clips joined one after another, each read from its own file
 *  (inputs from `first` on) and made exactly as long as its picture
 *  (`seconds`, from its frames): the sound written in a file is a little
 *  longer than its picture (the encoder's padding), and joining the files as
 *  they are put a silence at every join and the voice later after each one.
 *  Stereo, 48 kHz, out [aj]. Pure. */
function clipsAudioGraph(seconds, first = 1, gains = null) {
  // THE VOICE LEVELLED (lib/set-eyes, Labs): each clip's own gain to LEVEL_LUFS, and a limiter so a raised clip never clips.
  const gainOf = (i) => (Array.isArray(gains) && Number.isFinite(Number(gains[i])) && Math.abs(Number(gains[i])) >= 0.1 ? `,volume=${Number(gains[i]).toFixed(1)}dB` : '')
  const levelled = Array.isArray(gains) && gains.some((_, i) => gainOf(i))
  const each = seconds.map((d, i) => `[${first + i}:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS${gainOf(i)},apad,atrim=end=${(Number(d) || 0).toFixed(4)}[ac${i}]`)
  return `${each.join(';')};${seconds.map((_, i) => `[ac${i}]`).join('')}concat=n=${seconds.length}:v=0:a=1${levelled ? `[acat];[acat]alimiter=limit=${LEVEL_CEILING}:level=false[aj]` : '[aj]'}`
}

// ── THE VOICE LEVELLED (Seb, 2026-12-10: a loud hook and a quiet body stay that way) ──
/** Every clip's voice is brought to this loudness. */
const LEVEL_LUFS = -16
/** Never raised or lowered by more than this, in dB: a clip that would need more is a recording problem, not a level. */
const LEVEL_MAX = 12
/** The limiter's ceiling (about -1.5 dBFS), so a raised clip never clips. */
const LEVEL_CEILING = 0.84
/** A clip's gain to LEVEL_LUFS from its measured loudness; 0 when it could not be measured or is silence. Pure. */
function levelGain(lufs) {
  const v = Number(lufs)
  if (lufs == null || !Number.isFinite(v) || v <= -50) return 0
  return Math.round(Math.max(-LEVEL_MAX, Math.min(LEVEL_MAX, LEVEL_LUFS - v)) * 10) / 10
}

/** Where each clip's picture starts in the joined video, and how long it
 *  is, from its frame count, so the picture and the sound join at the same
 *  moments. Pure. */
function clipList(files, frames) {
  return files.map((f, i) => `file '${String(f).replace(/'/g, "'\\''")}'\nduration ${((Number(frames[i]) || 0) / FPS).toFixed(4)}`).join('\n') + '\n'
}

/** A clip's sound faded in and out over JOIN_FADE at its very ends. Pure. */
function edgeFadeChain(seconds) {
  const len = Math.max(0, Number(seconds) || 0)
  return `afade=t=in:st=0:d=${JOIN_FADE},afade=t=out:st=${r3(Math.max(0, len - JOIN_FADE))}:d=${JOIN_FADE}`
}

// ── VOICEOVER OVER B-ROLL (Seb, 2026-11-26: "only voiceover type videos, and
// then also videos that have talking head") ──────────────────────────────────
// The creator's voice is the sound; their B-roll clips are the whole picture,
// one shot after another. The shots are laid over the finished (cut) voice,
// so a shot never breaks into slivers at a cut: where the voice was cut is a
// good moment to change shot, and the plan does so when one is near.
const SHOT_FRAMES = 3 * FPS
const SHOT_MIN = Math.round(1.5 * FPS)
const SHOT_MAX = Math.round(4.5 * FPS)
/** A clip shorter than this is not used. */
const CLIP_MIN = Math.round(0.5 * FPS)

/** Where the cuts are in the finished video, in frames. Pure. */
function outputJoins(snapped) {
  const out = []
  let k = 0
  for (const s of snapped) { if (k > 0) out.push(k); k += s.kb - s.ka }
  return out
}

/** The picture of a voiceover video: which clip shows when. totalFrames is
 *  the finished video's length; clipFrames each clip's usable length, in the
 *  order given (the order rotates from video to video, lib/studio-mix); joins
 *  where the voice was cut. Clips take turns, each next use starting where
 *  the last one stopped, back to its start when it runs out. Returns shots
 *  [{ clip, from, frames }] (frames) that cover the video exactly, or null
 *  when no clip is long enough. Pure. */
function voiceoverShots(totalFrames, clipFrames, joins = []) {
  const total = Math.max(0, Math.round(Number(totalFrames) || 0))
  const clips = (Array.isArray(clipFrames) ? clipFrames : []).map((f, i) => ({ i, frames: Math.floor(Number(f) || 0) })).filter((c) => c.frames >= CLIP_MIN)
  if (!total || !clips.length) return null
  const at = (Array.isArray(joins) ? joins : []).map(Number).filter((j) => Number.isFinite(j)).sort((a, b) => a - b)
  const cursor = new Map()
  const shots = []
  let pos = 0, k = 0
  while (pos < total && shots.length < 600) {
    const left = total - pos
    let want
    if (left <= SHOT_MAX) want = left
    else {
      const near = at.filter((j) => j >= pos + SHOT_MIN && j <= pos + SHOT_MAX)
      want = near.length ? near.reduce((best, j) => (Math.abs(j - pos - SHOT_FRAMES) < Math.abs(best - pos - SHOT_FRAMES) ? j : best)) - pos : SHOT_FRAMES
      // Never a sliver left at the end.
      if (left - want < SHOT_MIN) want = Math.round(left / 2)
    }
    const c = clips[k % clips.length]
    k++
    const len = Math.max(1, Math.min(want, c.frames))
    let from = cursor.get(c.i) || 0
    if (from + len > c.frames) from = 0
    shots.push({ clip: c.i, from, frames: len })
    cursor.set(c.i, from + len)
    pos += len
  }
  return pos >= total ? shots : null
}


/** The picture of a voiceover video with its shots MATCHED to what is said
 *  (Seb, 2026-11-28; lib/studio-render voiceShotWindows): from each window's
 *  moment, its shot from where it starts in its clip, for as long as the shot
 *  lasts and the window allows; any time a window's shot does not cover, and
 *  the time before the first window, is filled by the clips taking turns
 *  (as voiceoverShots). plan: [{ at, clip, from, len }] in seconds on the
 *  finished video. Covers the video exactly, or null when nothing can be
 *  used. Pure. */
function voiceoverPlanned(totalFrames, clipFrames, plan, joins = []) {
  const total = Math.max(0, Math.round(Number(totalFrames) || 0))
  const usable = (Array.isArray(clipFrames) ? clipFrames : []).map((f) => Math.floor(Number(f) || 0))
  const wins = (Array.isArray(plan) ? plan : [])
    .map((w) => ({ at: Math.round(Number(w && w.at) * FPS), clip: Math.floor(Number(w && w.clip)), from: Math.round(Number(w && w.from) * FPS), len: Math.round(Number(w && w.len) * FPS),
      // A split screen (Seb's method, step 6): this clip on top, another below.
      split: w && w.split && Number.isFinite(Number(w.split.clip)) ? { clip: Math.floor(Number(w.split.clip)), from: Math.round(Number(w.split.from) * FPS) } : null,
      // Slowed to fill its line, never below 0.8x (Seb's method, step 6).
      speed: w && Number(w.speed) >= 0.8 && Number(w.speed) < 1 ? Math.round(Number(w.speed) * 1000) / 1000 : 1 }))
    .filter((w) => Number.isFinite(w.at) && w.at >= 0 && w.at < total && Number.isInteger(w.clip) && usable[w.clip] >= CLIP_MIN && w.from >= 0 && w.from < usable[w.clip] - 2 && w.len > 0)
    .map((w) => (w.split && !(usable[w.split.clip] >= CLIP_MIN && w.split.from >= 0 && w.split.from < usable[w.split.clip] - 2) ? { ...w, split: null } : w))
    .sort((a, b) => a.at - b.at)
    .filter((w, i, all) => i === 0 || w.at > all[i - 1].at)
  if (!total) return null
  if (!wins.length) return voiceoverShots(total, usable, joins)
  // The time a window's shot does not cover is filled by the clips taking turns.
  const shots = []
  const cursor = new Map()
  let turn = 0
  const fill = (from, to) => {
    let pos = from
    let guard = 0
    while (pos < to && guard++ < 200) {
      const live = usable.map((f, i) => ({ i, f })).filter((c) => c.f >= CLIP_MIN)
      if (!live.length) return false
      // Never the clip just shown, when there is another.
      const last = shots.length ? shots[shots.length - 1].clip : -1
      let c = live[turn % live.length]
      turn++
      if (c.i === last && live.length > 1) { c = live[turn % live.length]; turn++ }
      const len = Math.max(1, Math.min(to - pos, SHOT_FRAMES, c.f))
      let at = cursor.get(c.i) || 0
      if (at + len > c.f) at = 0
      shots.push({ clip: c.i, from: at, frames: len })
      cursor.set(c.i, at + len)
      pos += len
    }
    return pos >= to
  }
  if (wins[0].at > 0 && !fill(0, wins[0].at)) return null
  for (let k = 0; k < wins.length; k++) {
    const w = wins[k]
    const end = k + 1 < wins.length ? wins[k + 1].at : total
    const take = Math.max(1, Math.min(end - w.at, w.len, Math.floor((usable[w.clip] - w.from) / (w.speed || 1)), w.split ? usable[w.split.clip] - w.split.from : Infinity))
    shots.push({ clip: w.clip, from: w.from, frames: take, ...(w.split ? { split: w.split } : {}), ...(w.speed && w.speed < 1 ? { speed: w.speed } : {}) })
    // A filler from this clip later carries on after this shot, never repeats it.
    cursor.set(w.clip, Math.max(cursor.get(w.clip) || 0, w.from + take))
    if (w.at + take < end && !fill(w.at + take, end)) return null
  }
  return shots.reduce((n, x) => n + x.frames, 0) === total ? shots : null
}
/**
 * The whole edit as one filter graph.
 * opts: {
 *   segments,                      kept parts of the take (seconds)
 *   srcW, srcH, hasAudio,          the take's picture as played (rotation applied), and whether it has sound
 *   transfer,                      its colour transfer: 'arib-std-b67' or 'smpte2084' is HDR (hdrChain)
 *   formats: ['wide'|'vertical'],
 *   cropX,                         0 left to 1 right, where vertical is cut from a sideways take
 *   inserts, brollSec, track,      track: input index of the B-roll track (pieces back to back)
 *   zooms, color,
 *   logo: { input, w, h, position, widthPct: { wide, vertical }, opacity? (0 to 1), startSec?, endSec? },
 *                                  without a start and end, on the whole video
 *   title: { input, w, h, position, startSec, endSec, widthPct: { wide, vertical } },
 *   pictures: [{ input, w, h, position, widthPct, opacity?, startSec?, endSec? }],
 *                                  the creator's PNGs; without a start and end, on the whole video
 *   ass,                           captions file (vertical only)
 *   kit: { input },                THE LOOK KIT (kit-render.js): its see-through track, the
 *                                  video's length, laid over the vertical version above the
 *                                  pictures; its captions replace the ass file's
 *   channels,                      the take's sound channels (1 for a one-channel voice)
 *   stereo, edgeFade,              a Video Builder clip: stereo 48 kHz sound, faded at its ends
 *   music: { input, volume? },     a music bed under the voice (input looped by the caller)
 *   picture,                       a voiceover video: input index of its picture, already
 *                                  laid out over the finished length (voiceoverShots); the
 *                                  take (input 0) is then its sound only
 * }
 * Returns { graph, outputs: { wide?: { v, a }, vertical?: { v, a } }, seconds, inserts, zooms }.
 */
function buildEditGraph(opts) {
  const o = opts || {}
  const snapped = snapSegments(o.segments)
  if (!snapped) throw Object.assign(new Error('nothing to keep'), { status: 400 })
  const seconds = editSeconds(snapped)
  const wantVertical = (o.formats || []).includes('vertical')
  const m = masterSize(o.srcW, o.srcH, wantVertical)
  const formats = (o.formats || []).filter((f) => f === 'vertical' || (f === 'wide' && !m.upright))
  if (!formats.length) throw Object.assign(new Error(m.upright ? 'An upright take makes the vertical version only.' : 'no format'), { status: 400 })
  // A voiceover video's B-roll is its whole picture, so nothing is laid over it.
  const inserts = Number.isInteger(o.track) && !Number.isInteger(o.picture) ? cleanInserts(o.inserts, seconds, o.brollSec) : []
  const zooms = cleanZooms(o.zooms, seconds)
  const holds = cleanHolds(o.holds, seconds)

  const g = []
  // The take: constant 30 frames a second, the kept frames only, at the master size.
  const hdr = hdrChain(o.transfer)
  const voiceover = Number.isInteger(o.picture)
  if (voiceover) {
    // The picture is the B-roll, already the finished length (a frame or two
    // short is held, never left black).
    const frames = snapped.reduce((n, s) => n + (s.kb - s.ka), 0)
    g.push(`[${o.picture}:v]setpts=PTS-STARTPTS,fps=${FPS},scale=${m.w}:${m.h}:force_original_aspect_ratio=increase,crop=${m.w}:${m.h},setsar=1,tpad=stop_mode=clone:stop_duration=2,trim=end_frame=${frames},setpts=PTS-STARTPTS[m0]`)
  } else g.push(`[0:v]setpts=PTS-STARTPTS,fps=${FPS},select='${videoKeep(snapped)}',setpts=N/${FPS}/TB,scale=${m.w}:${m.h}:force_original_aspect_ratio=increase,crop=${m.w}:${m.h},setsar=1${hdr ? `,${hdr}` : ''}[m0]`)
  // A take with no sound gets silence, so every output still has a sound track.
  g.push(o.hasAudio === false
    ? `anullsrc=r=48000:cl=stereo,atrim=0:${seconds}[a0]`
    : `[0:a]asetpts=PTS-STARTPTS,aresample=48000,asetnsamples=n=${AUDIO_STEP}:p=0,aselect='${audioKeep(snapped)}',asetpts=N/SR/TB${joinFade(snapped) ? `,volume='${joinFade(snapped)}':eval=frame` : ''}[a0]`)
  let v = 'm0'
  // SMOOTH CUTS: the take's own cuts and joined lines (jumps), or where a
  // voiceover's B-roll jumps inside one clip (pictureJumps).
  let smoothed = 0
  if (o.smooth) {
    const total = snapped.reduce((n, s) => n + (s.kb - s.ka), 0)
    const ks = smoothJoins(voiceover ? (o.pictureJumps || []) : [...outputJoins(snapped), ...(o.jumps || [])], total)
    const chain = smoothChain(v, ks, 'msm')
    if (chain) { g.push(chain); v = 'msm'; smoothed = ks.length }
  }
  const zoomed = pictureZoom(zooms, holds)
  if (zoomed) {
    g.push(`[${v}]${zoomed}[mz]`)
    v = 'mz'
  }
  if (inserts.length) {
    // The B-roll track is already in normal colour (server.js cuts its
    // pieces with the same conversion when the B-roll take is HDR).
    g.push(`[${o.track}:v]setpts='(${trackSetpts(inserts)})/TB',scale=${m.w}:${m.h}:force_original_aspect_ratio=increase,crop=${m.w}:${m.h},setsar=1[br]`)
    g.push(`[${v}][br]overlay=0:0:enable='${insertEnable(inserts)}':eof_action=pass:repeatlast=0[mb]`)
    v = 'mb'
  }
  if (o.grade && GRADES[o.grade]) {
    g.push(`[${v}]${GRADES[o.grade]}[mc]`)
    v = 'mc'
  } else if (o.color) {
    g.push(`[${v}]eq=contrast=1.06:saturation=1.18:brightness=0.01[mc]`)
    v = 'mc'
  }
  let a = 'a0'
  let channels = o.hasAudio === false ? 2 : o.channels
  // A Video Builder clip, to be joined to others (clip first).
  if (o.stereo || o.edgeFade) {
    g.push(`[a0]${[o.stereo ? stereoChain(channels) : null, o.edgeFade ? edgeFadeChain(seconds) : null].filter(Boolean).join(',')}[a1]`)
    a = 'a1'
    if (o.stereo) channels = 2
  }
  // The music under the voice, once, before the formats split.
  const music = o.music && Number.isInteger(o.music.input) ? o.music : null
  if (music) {
    g.push(musicChain(music.input, seconds, music.volume, music.tempo || null))
    g.push(musicMix(a, channels))
    a = 'amx'
  }
  const two = formats.length === 2
  if (two) {
    g.push(`[${v}]split=2[fw][fv]`)
    g.push(`[${a}]asplit=2[aw][av]`)
  }
  const lab = { wide: two ? 'fw' : v, vertical: two ? 'fv' : v }
  const alab = { wide: two ? 'aw' : a, vertical: two ? 'av' : a }
  // An overlay used by both formats is split once.
  const pngIn = (spec, name) => {
    if (!spec) return {}
    if (!two) return { wide: `${spec.input}:v`, vertical: `${spec.input}:v` }
    g.push(`[${spec.input}:v]split=2[${name}w][${name}v]`)
    return { wide: `${name}w`, vertical: `${name}v` }
  }
  const logoIn = pngIn(o.logo, 'lg')
  const titleIn = pngIn(o.title, 'tt')
  const pictures = (Array.isArray(o.pictures) ? o.pictures : []).filter((p) => p && Number.isInteger(p.input)).slice(0, MAX_PICTURES)
  const picIn = pictures.map((p, i) => pngIn(p, `pc${i}`))

  const outputs = {}
  for (const f of formats) {
    const W = f === 'wide' ? 1920 : 1080
    const H = f === 'wide' ? 1080 : 1920
    let cur = `${f}0`
    if (f === 'wide') g.push(`[${lab.wide}]scale=${W}:${H}[${cur}]`)
    else if (m.upright) g.push(`[${lab.vertical}]scale=${W}:${H}[${cur}]`)
    else {
      // The upright window across the sideways picture; cropX 0.5 is the middle.
      const cw = even(m.h * 9 / 16)
      const x = Math.round((m.w - cw) * Math.min(1, Math.max(0, Number.isFinite(Number(o.cropX)) ? Number(o.cropX) : 0.5)))
      g.push(`[${lab.vertical}]crop=${cw}:${m.h}:${x}:0,scale=${W}:${H}[${cur}]`)
    }
    const put = (spec, input, name, timed) => {
      if (!spec) return
      const { w, h, x, y } = pictureBox(spec, W, H, f)
      const sized = `${name}${f}s`
      // A see-through stamp (Seb, 2026-10-30: "a 50% transparency stamp"):
      // the picture's own transparency kept, times the opacity asked for.
      const op = Number(spec.opacity)
      const fade = Number.isFinite(op) && op > 0 && op < 1 ? `,format=rgba,colorchannelmixer=aa=${Math.round(op * 100) / 100}` : ''
      g.push(`[${input}]scale=${w}:${h}${fade}[${sized}]`)
      const next = `${name}${f}o`
      const when = timed && Number.isFinite(Number(spec.startSec)) && Number.isFinite(Number(spec.endSec)) ? `:enable='between(t,${r3(spec.startSec)},${r3(spec.endSec)})'` : ''
      g.push(`[${cur}][${sized}]overlay=${x}:${y}${when}[${next}]`)
      cur = next
    }
    // Pictures under the logo and the title, so a big sticker never hides them.
    pictures.forEach((p, i) => put(p, picIn[i][f], `pc${i}`, true))
    put(o.logo, logoIn[f], 'lg', true)
    put(o.title, titleIn[f], 'tt', true)
    // THE LOOK KIT (kit-render.js): titles, the end cue, fine print and its
    // captions, drawn by Chromium as one see-through track from frame 0.
    if (f === 'vertical' && o.kit && Number.isInteger(o.kit.input)) {
      g.push(`[${o.kit.input}:v]setpts=PTS-STARTPTS,format=rgba[kt]`)
      g.push(`[${cur}][kt]overlay=0:0:eof_action=pass[${f}k]`)
      cur = `${f}k`
    }
    if (f === 'vertical' && o.ass) {
      g.push(`[${cur}]ass=${o.ass}[${f}c]`)
      cur = `${f}c`
    }
    outputs[f] = { v: cur, a: alab[f] }
  }
  return { graph: g.join(';\n'), outputs, seconds, inserts, zooms, holds, master: m, formats, hdr: !!hdr && !voiceover, music: !!music, voiceover, smoothed }
}

/** A creator's Google Drive token, only when the address is Google's Drive
 *  and the token looks like one: never sent anywhere else. */
function driveAuth(url, auth) {
  try {
    const u = new URL(String(url))
    return u.protocol === 'https:' && u.hostname === 'www.googleapis.com' && u.pathname.startsWith('/drive/') && /^Bearer [\w.\-~+/=]{20,}$/.test(String(auth || '')) ? String(auth) : null
  } catch { return null }
}
/** ffmpeg and ffprobe read a Drive file with the token as a header. */
const authArgs = (auth) => (auth ? ['-headers', `Authorization: ${auth}\r\n`] : [])

// ── Several files, one video (Seb, 2026-11-02: "what if i have two files and
// they should be for the same video", "users should be able to let MVP
// know.. these files are for video #1"). A take can be one file or several
// joined in order: the sound is read from all of them as one, and the video
// is made from them joined, on the same timeline, so a word's time in the
// transcript is its time in the joined video. ─────────────────────────────

/** The most files one take can be joined from. */
const MAX_PARTS = 6

/** The files a take is made of, in order: `parts` when given, else the one
 *  `url`. Each keeps a token only when it is a Drive file (driveAuth). Null
 *  when there are none, too many, or one is not an https address: a take is
 *  never quietly made from fewer files than were sent. Pure. */
function takeParts(parts, url, auth) {
  const list = Array.isArray(parts) && parts.length ? parts : url ? [{ url, auth }] : []
  if (!list.length || list.length > MAX_PARTS) return null
  const out = list.map((p) => {
    const u = String((p && p.url) || '').trim()
    return { url: u, auth: driveAuth(u, p && p.auth) }
  })
  return out.every((p) => /^https:\/\//i.test(p.url)) ? out : null
}

/** Where each file starts on the joined timeline. Pure. */
function partStarts(durations) {
  const starts = []
  let at = 0
  for (const d of durations) { starts.push(r3(at)); at += Math.max(0, Number(d) || 0) }
  return starts
}

/** Which file a moment of the joined take is in, and where in that file. Pure. */
function partAt(durations, t) {
  const starts = partStarts(durations)
  let i = 0
  while (i + 1 < durations.length && t >= starts[i + 1]) i++
  return { i, at: r3(Math.max(0, Math.min(t - starts[i], (Number(durations[i]) || 0) - 0.05))) }
}

/** ffmpeg's concat list: each file with its length, so the next one starts
 *  exactly where it ends (the same lengths the sound was joined with). Pure. */
function concatList(files, durations) {
  return files.map((f, i) => `file '${String(f).replace(/'/g, "'\\''")}'\nduration ${(Number(durations[i]) || 0).toFixed(3)}`).join('\n') + '\n'
}

/** The sound of several files joined into one: each made the same (mono, one
 *  rate), padded or trimmed to its file's length, then one after another.
 *  Inputs 0..n-1, out [a]. Pure. */
function joinedAudioGraph(durations, rate = 16000) {
  const each = durations.map((d, i) => `[${i}:a:0]aformat=sample_fmts=fltp:sample_rates=${rate}:channel_layouts=mono,asetpts=PTS-STARTPTS,apad,atrim=end=${(Number(d) || 0).toFixed(3)}[a${i}]`)
  return `${each.join(';')};${durations.map((_, i) => `[a${i}]`).join('')}concat=n=${durations.length}:v=0:a=1[a]`
}

/** Files filmed the same way (same camera settings, ffprobeInfo sig) can be
 *  joined as they are, without being made again. Pure. */
function joinAsIs(infos) {
  return infos.length > 1 && infos.every((i) => i && i.sig && i.sig === infos[0].sig)
}

/** A joined file is right when it plays the way the first file does and is
 *  as long as all of them. Pure. */
function joinedOk(info, first, total) {
  return !!info && !!first && info.w === first.w && info.h === first.h && info.hasAudio === first.hasAudio && Math.abs(info.duration - total) <= Math.max(1, total * 0.01)
}

/** The size files filmed differently are made again at before joining: the
 *  first one's shape, no bigger than the edit ever uses (masterSize). Pure. */
function remakeSize(w, h) {
  if (!(w > 0 && h > 0)) return { w: 1920, h: 1080 }
  if (w >= h) { const H = Math.min(h, 1440); return { w: even(H * w / h), h: even(H) } }
  const W = Math.min(w, 1080)
  return { w: even(W), h: even(W * h / w) }
}

// ── Dead air (Seb, 2026-10-30: "there's still a lot of dead air instead of
// cutting straight into the next sentence") ───────────────────────────────
// Word timings from speech to text stretch a word's end into the silence
// after it, so pauses hide inside them. The sound itself says where it is
// quiet: silencedetect, with a threshold set from how loud this take is.

/** The quiet level for a take: 18 dB under its average loudness, kept
 *  between -55 and -30 dB so a hiss or a whisper never decides it. It was 14
 *  dB, and the soft end of a word ("s", "f", a trailing breath) sat under it
 *  and was cut as silence (Seb, 2026-11-02: "the ends of words and starts of
 *  words"). */
function silenceNoiseDb(meanDb) {
  const m = Number(meanDb)
  return Number.isFinite(m) ? Math.round(Math.min(-30, Math.max(-55, m - 18))) : -42
}

/** silencedetect's lines as [start, end] seconds, in order. A silence still
 *  open at the end of the take ends at `duration`. */
function parseSilences(stderr, duration) {
  const out = []
  let open = null
  for (const line of String(stderr || '').split('\n')) {
    const a = /silence_start:\s*(-?[\d.]+)/.exec(line)
    if (a) { open = Math.max(0, Number(a[1])); continue }
    const b = /silence_end:\s*([\d.]+)/.exec(line)
    if (b && open != null) { out.push([r3(open), r3(Number(b[1]))]); open = null }
  }
  if (open != null && Number.isFinite(Number(duration)) && Number(duration) > open) out.push([r3(open), r3(Number(duration))])
  return out.filter(([x, y]) => y > x)
}

/** Timed pictures on one edit: the creator's own four, and the product's
 *  five titles (lib/review-edit calloutTimes), drawn as pictures. */
const MAX_PICTURES = 16

/** The mean loudness volumedetect reports, in dB, or null. */
function parseMeanDb(stderr) {
  const m = /mean_volume:\s*(-?[\d.]+) dB/.exec(String(stderr || ''))
  return m ? Number(m[1]) : null
}

/** When a clip was filmed, from the tags the camera wrote into the file
 *  (ffprobe format tags): an iPhone's own creation date with its time zone
 *  first, then the file's creation_time. Null when there is none, or when it
 *  is a clock that was never set (before 2005). Pure. */
function filmedAtFrom(tags) {
  const t = tags && typeof tags === 'object' ? tags : {}
  const read = (v) => {
    if (typeof v !== 'string' || !v.trim()) return null
    // "2026-10-30T14:22:33-0400" is read as "-04:00".
    const ms = Date.parse(v.trim().replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
    return Number.isFinite(ms) && ms >= Date.UTC(2005, 0, 1) && ms < Date.now() + 2 * 86400_000 ? new Date(ms).toISOString() : null
  }
  return read(t['com.apple.quicktime.creationdate']) || read(t.creation_time) || null
}

/** The BEFORE and AFTER labels of each look. */
const LABEL_STYLES = {
  punch: { font: 'Anton', color: 'white', box: 'black@0.6' },
  natural: { font: 'Space Grotesk', color: '0x111111', box: 'white@0.95' },
  film: { font: 'Unbounded', color: '0x7CF9FF', box: 'black@0.55' },
  warm: { font: 'Archivo Black', color: '0x111111', box: '0xFFD84D@1' },
  bright: { font: 'Permanent Marker', color: 'white', box: null },
}

/** A SPLIT SCREEN SHOT (Seb's method, step 6: "a top-and-bottom split of the
 *  two same-angle clips on 'The difference shows up instantly'", the labels
 *  "just above and below the dividing line"): the two clips stacked, a thin
 *  white line between, each label beside the line. The ffmpeg arguments. Pure. */
function splitShotArgs(o) {
  const graph = splitGraph(o)
  return ['-ss', String(o.top.from), '-i', o.top.file, '-ss', String(o.bottom.from), '-i', o.bottom.file, '-an', '-filter_complex', graph, '-map', '[v]', '-frames:v', String(o.frames),
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p', '-x264-params', 'bframes=0:ref=1', '-threads', String(o.threads || '2'), '-y', o.out]
}

/** The split screen's filter graph, from inputs 0 and 1 to [out]: used by
 *  the shot the render cuts and by the still checked before it, so both are
 *  the same picture. Pure. */
function splitGraph(o, out = 'v', tail = ',format=yuv420p') {
  const half = Math.round(o.h / 2)
  const chain = (i, hdr) => `[${i}:v]setpts=PTS-STARTPTS,fps=${FPS},scale=${o.w}:${half}:force_original_aspect_ratio=increase,crop=${o.w}:${half},setsar=1${hdr ? `,${hdr}` : ''}[v${i}]`
  // Each look's labels (Seb's Kerablend set: label tape, a sticker, hand written, neon).
  const ls = LABEL_STYLES[o.labelStyle] || LABEL_STYLES.punch
  const label = (t, y) => `drawtext=font='${ls.font}':text='${String(t).replace(/[^A-Za-z0-9 ]/g, '').slice(0, 24)}':fontsize=${Math.round(o.h / 30)}:fontcolor=${ls.color}${ls.box ? `:box=1:boxcolor=${ls.box}:boxborderw=18` : ':borderw=5:bordercolor=black@0.85'}:x=(w-text_w)/2:y=${y}`
  const [top, bottom] = o.labels || ['BEFORE', 'AFTER']
  return `${chain(0, o.top && o.top.hdr)};${chain(1, o.bottom && o.bottom.hdr)};[v0][v1]vstack=inputs=2,drawbox=x=0:y=${half - 3}:w=iw:h=6:color=white@0.9:t=fill,${label(top, `${half}-text_h-44`)},${label(bottom, `${half}+44`)}${tail}[${out}]`
}

/** Where a picture sits on a W x H frame and how big: the render's own sizing
 *  (buildEditGraph), shared with the stills so a still shows the title where
 *  the video will. Pure. */
function pictureBox(spec, W, H, f = 'vertical') {
  const pct = Math.min(0.9, Math.max(0.05, Number(spec.widthPct && spec.widthPct[f]) || (f === 'wide' ? 0.12 : 0.22)))
  const w = even(W * pct)
  const h = even(w * (spec.h > 0 && spec.w > 0 ? spec.h / spec.w : 1))
  const { x, y } = spec.xy && Number.isFinite(Number(spec.xy.x)) && Number.isFinite(Number(spec.xy.y)) ? centreAt(spec.xy, W, H, w, h) : placeAt(spec.position, W, H, w, h)
  return { w, h, x, y }
}

/** Whether a picture is on screen at t: a timed one between its times, an
 *  untimed one the whole video (buildEditGraph's enable). Pure. */
function shownAt(spec, t) {
  const a = Number(spec && spec.startSec), b = Number(spec && spec.endSec)
  return !(Number.isFinite(a) && Number.isFinite(b)) || (t >= r3(a) && t <= r3(b))
}

/** The push-in at t, as zoomExpr draws it. Pure. */
function zoomAt(zooms, t) {
  const on = Math.round(t * FPS) / FPS
  return 1 + ZOOM_IN * (zooms || []).reduce((n, [a, b]) => n + (on >= a && on <= b ? Math.min(1, (on - a) / 1.5) * Math.min(1, (b - on) / 0.35) : 0), 0)
}

/** THE STILLS BEFORE THE RENDER (Seb's method, step 8: "Make a still at
 *  every title and at the CTA, and look at them"): where each still's picture
 *  comes from, frame exact, the way the render lays it. A voiceover: the shot
 *  covering that frame (voiceoverPlanned, slowed shots included). A talking
 *  video: the B-roll insert covering it, else the take at its source time.
 *  Seconds. Pure. */
function stillSources(o) {
  return (o.times || []).map((t) => {
    const tf = Math.round(Number(t) * FPS)
    if (Array.isArray(o.shots) && o.shots.length) {
      let start = 0
      for (const [i, sh] of o.shots.entries()) {
        if (tf < start + sh.frames || i === o.shots.length - 1) {
          const off = Math.max(0, Math.min(sh.frames - 1, tf - start))
          return { t, kind: 'clip', clip: sh.clip, from: r3((sh.from + off * (sh.speed || 1)) / FPS), ...(sh.split ? { split: { clip: sh.split.clip, from: r3((sh.split.from + off) / FPS) } } : {}) }
        }
        start += sh.frames
      }
    }
    const ins = (o.inserts || []).find((x) => t >= x.at && t < x.at + x.len)
    if (ins) return { t, kind: 'broll', from: r3(ins.from + (t - ins.at)) }
    let acc = 0
    const segs = o.snapped || []
    for (const [i, s] of segs.entries()) {
      const n = s.kb - s.ka
      if (tf < acc + n || i === segs.length - 1) return { t, kind: 'main', from: r3((s.ka + Math.max(0, Math.min(n - 1, tf - acc))) / FPS) }
      acc += n
    }
    return { t, kind: 'main', from: 0 }
  })
}

/** SMOOTH CUTS (Seb, 2026-11-29: "all of your editing through MVP should
 *  have S cuts included, so it really blends in those cuts instead of having
 *  like really jarring jump cuts"). At a cut that jumps inside the same take,
 *  the last frames before it dissolve into the new ones over SMOOTH_FRAMES,
 *  from a copy of the picture held back that many frames: the video stays
 *  exactly as long and the sound is untouched. A cut to a different B-roll
 *  shot is not a jump and stays a clean cut. */
const SMOOTH_FRAMES = 5

/** The cuts that are blended, as output frames: inside the video, each at
 *  least two blends after the last one (the held back frames must all come
 *  from before the cut). Pure. */
function smoothJoins(joins, totalFrames, d = SMOOTH_FRAMES) {
  const ks = [...new Set((joins || []).map((k) => Math.round(Number(k))))].filter((k) => Number.isFinite(k) && k >= 2 * d && k + d <= totalFrames).sort((a, b) => a - b)
  const out = []
  for (const k of ks) if (!out.length || k - out[out.length - 1] >= 2 * d) out.push(k)
  return out
}

/** The blends, from [input] to [out]: one copy held back d frames per cut,
 *  laid over the picture from the cut, fading from all of it to none over d
 *  frames (timed by each frame's own time, which is exact). Null when there
 *  is nothing to blend. Pure. */
function smoothChain(input, joins, out, d = SMOOTH_FRAMES) {
  if (!joins || !joins.length) return null
  const g = [`[${input}]split=${joins.length + 1}[sm0]${joins.map((_, i) => `[sd${i}]`).join('')}`]
  joins.forEach((_, i) => g.push(`[sd${i}]tpad=start=${d}:start_mode=clone[se${i}]`))
  let cur = 'sm0'
  joins.forEach((k, i) => {
    const nx = i === joins.length - 1 ? out : `sm${i + 1}`
    const K = `(T*${FPS}-${k - 1})/${d + 1}`
    g.push(`[${cur}][se${i}]blend=all_expr='A*${K}+B*(1-${K})':shortest=1:enable='between(n,${k},${k + d - 1})'[${nx}]`)
    cur = nx
  })
  return g.join(';')
}

/** Where a voiceover's picture jumps inside one B-roll clip: a shot that
 *  follows a shot of the same clip from somewhere else in it. A cut to
 *  another clip, or to the very next frame of the same one, is not a jump.
 *  Output frames. Pure. */
function sameTakeJumps(shots) {
  const out = []
  let at = 0
  ;(shots || []).forEach((sh, i) => {
    const p = shots[i - 1]
    if (p && sh.clip === p.clip && !sh.split && !p.split && Math.abs(sh.from - (p.from + Math.round(p.frames * (p.speed || 1)))) > 1) out.push(at)
    at += sh.frames
  })
  return out
}

/** A take in several files, as the render joins it (join-takes joinFiles):
 *  each file at its own length, one after another; as they are when they all
 *  match (joinAsIs), else each made again inside the first file's frame
 *  (remakeSize). Pure. */
function takeShape(infos) {
  return { lengths: infos.map((x) => Number(x && x.duration) || 0), size: infos.length > 1 && !joinAsIs(infos) ? remakeSize(infos[0].w, infos[0].h) : null }
}

/** A moment of the joined take read from the file it is in, at its time in
 *  that file, and the scaling the join gives that file. Pure. */
function partFrame(shape, t) {
  const { i, at } = partAt(shape.lengths, t)
  const s = shape.size
  return { i, at, pre: s ? `scale=${s.w}:${s.h}:force_original_aspect_ratio=decrease,pad=${s.w}:${s.h}:(ow-iw)/2:(oh-ih)/2,setsar=1` : '' }
}

/** One still as the render draws it, from input 0 (and 1 for a split
 *  screen) then each picture shown at that moment: the picture at the frame
 *  size, the push-in, the grade, the pictures, the logo and the title in the
 *  render's order, the captions on top at that moment. To [s]. Pure. */
function stillGraph(o) {
  const W = o.W || 1080, H = o.H || 1920
  const g = []
  const hdr = o.hdr || []
  if (o.split) g.push(splitGraph({ w: W, h: H, top: { hdr: hdr[0] }, bottom: { hdr: hdr[1] }, labels: o.split.labels, labelStyle: o.split.labelStyle }, 'p0', ''))
  else g.push(`[0:v]setpts=PTS-STARTPTS,${o.pre ? `${o.pre},` : ''}scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1${hdr[0] ? `,${hdr[0]}` : ''}[p0]`)
  let cur = 'p0'
  const z = Number(o.zoom) > 1.001 ? Math.round(Number(o.zoom) * 10000) / 10000 : 0
  if (z) { g.push(`[${cur}]crop=iw/${z}:ih/${z}:(iw-iw/${z})/2:(ih-ih/${z})/2,scale=${W}:${H}[pz]`); cur = 'pz' }
  const look = o.grade && GRADES[o.grade] ? GRADES[o.grade] : o.color ? 'eq=contrast=1.06:saturation=1.18:brightness=0.01' : ''
  if (look) { g.push(`[${cur}]${look}[pg]`); cur = 'pg' }
  for (const [i, p] of (o.overlays || []).entries()) {
    const op = Number(p.opacity)
    const fade = Number.isFinite(op) && op > 0 && op < 1 ? `,format=rgba,colorchannelmixer=aa=${Math.round(op * 100) / 100}` : ''
    g.push(`[${p.input}:v]scale=${p.w}:${p.h}${fade}[o${i}]`)
    g.push(`[${cur}][o${i}]overlay=${p.x}:${p.y}[c${i}]`)
    cur = `c${i}`
  }
  if (o.ass) { g.push(`[${cur}]setpts=PTS-STARTPTS+${r3(Number(o.t) || 0)}/TB,ass=${o.ass}[cs]`); cur = 'cs' }
  g.push(`[${cur}]format=rgb24[s]`)
  return g.join(';')
}

/** THE LOOK ON A PUT-TOGETHER VIDEO (clip first; Seb, 2026-12-01): the
 *  clips are made once, without captions or titles, so every video of a set
 *  can wear its own look; then each joined video gets its grade and the
 *  kit's track (input 1) laid over it, and its captions from an ass file
 *  when the kit could not draw them. The sound is copied as it is. Null when
 *  there is nothing to do. Pure. */
// ── EDITING WITH INTENT, steps 2 and 4 (docs/video-specs/intent-editing-answer.md) ──
// What the director chose that moves the picture itself, drawn in the look
// pass under the titles and captions so they never move with it:
//   • the grade split (intent spec 4.1): black and white (or sepia) until the
//     turning word, the colour back on it over MONO_RAMP seconds;
//   • punch zooms (4.9): a quick bump of 6 to 12 % on a turning word or a
//     punchline, never on a timer, toward where the face is.
const MONO_RAMP = 0.1
const PUNCH = 0.08, PUNCH_UP = 0.1, PUNCH_HOLD = 0.5, PUNCH_DOWN = 0.3
const PUNCH_LEN = PUNCH_UP + PUNCH_HOLD + PUNCH_DOWN
const clampN = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d }
/** The moves an item asks for, kept to what can be drawn: a grade split at
 *  least half a second in and half a second before the end, up to 12 punches
 *  that do not overlap, each 4 to 14 %. null when there is none. Pure. */
function cleanMoves(raw, seconds) {
  const o = raw && typeof raw === 'object' ? raw : {}
  const total = Number(seconds) || 0
  const until = Number(o.mono && o.mono.until)
  const from = Number(o.mono && o.mono.from) || 0
  const mono = Number.isFinite(until) && until >= 0.5 && until <= total - 0.5 ? { from: from > 0 && from < until - 0.5 ? r3(from) : 0, until: r3(until), tone: o.mono.tone === 'sepia' ? 'sepia' : 'mono' } : null
  const punches = []
  for (const p of Array.isArray(o.punches) ? o.punches.slice(0, 24) : []) {
    const at = r3(Number(p && p.at))
    if (!Number.isFinite(at) || at < 0 || at > total - 0.3) continue
    if (punches.length && at < punches[punches.length - 1].at + PUNCH_LEN) continue
    punches.push({ at, amount: r3(clampN(p && p.amount, 0.04, 0.14, PUNCH)) })
    if (punches.length >= 12) break
  }
  const focus = { x: r3(clampN(o.focus && o.focus.x, 0.2, 0.8, 0.5)), y: r3(clampN(o.focus && o.focus.y, 0.25, 0.75, 0.42)) }
  return mono || punches.length ? { mono, punches, focus } : null
}
/** The black and white (from `from`, 0 when it opens the video) until the
 *  turning word, the colour going and coming back over MONO_RAMP. Pure. */
function monoFilter(mono) {
  const from = Number(mono.from) || 0
  if (mono.tone === 'sepia') return `colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131:enable='between(t,${from},${mono.until})'`
  if (from > 0) return `hue=s='1-clip((t-${from})/${MONO_RAMP},0,1)+clip((t-${mono.until})/${MONO_RAMP},0,1)'`
  return `hue=s='clip((t-${mono.until})/${MONO_RAMP},0,1)'`
}
/** The zoom at each frame: 1, and each punch's bump up over PUNCH_UP, held, and back over PUNCH_DOWN. Pure. */
function punchExpr(punches) {
  const T = FRAME_T
  const terms = punches.map((p) => `${p.amount}*between(${T},${p.at},${r3(p.at + PUNCH_LEN)})*min(1,(${T}-${p.at})/${PUNCH_UP})*min(1,(${r3(p.at + PUNCH_LEN)}-${T})/${PUNCH_DOWN})`)
  return `1+${terms.join('+')}`
}
/** The zoom punchExpr draws at t. Pure. */
function punchAt(punches, t) {
  return 1 + (punches || []).reduce((n, p) => n + (t >= p.at && t <= p.at + PUNCH_LEN ? p.amount * Math.min(1, (t - p.at) / PUNCH_UP) * Math.min(1, (p.at + PUNCH_LEN - t) / PUNCH_DOWN) : 0), 0)
}

function lookPassGraph(o) {
  const g = []
  let cur = '0:v'
  const grade = o.grade && GRADES[o.grade] ? GRADES[o.grade] : ''
  if (grade) { g.push(`[${cur}]${grade}[lg]`); cur = 'lg' }
  const mv = o.moves || null
  if (mv && mv.mono) { g.push(`[${cur}]${monoFilter(mv.mono)}[lm]`); cur = 'lm' }
  if (mv && mv.punches && mv.punches.length) {
    g.push(`[${cur}]${smoothZoom(punchExpr(mv.punches), mv.focus.x, mv.focus.y, mv.punches.map((p) => [p.at, p.at + PUNCH_LEN]))}[lz]`)
    cur = 'lz'
  }
  if (o.kit) { g.push(`[1:v]setpts=PTS-STARTPTS,format=rgba[kt]`); g.push(`[${cur}][kt]overlay=0:0:eof_action=pass[lk]`); cur = 'lk' }
  if (o.ass) { g.push(`[${cur}]ass=${o.ass}[lc]`); cur = 'lc' }
  if (cur === '0:v') return null
  g.push(`[${cur}]format=yuv420p[lv]`)
  return { graph: g.join(';'), v: 'lv' }
}

/** The stills as one sheet, the centred 4:5 area drawn on each, like the QA
 *  sheet of the finished video (qaSheetArgs). Pure. */
function stillsSheetArgs(pattern, n, out) {
  const cols = Math.min(4, Math.max(1, n)), rows = Math.ceil(Math.max(1, n) / cols)
  return ['-framerate', '1', '-i', pattern, '-vf', `drawbox=x=0:y=285:w=1080:h=1350:color=yellow@0.9:t=8,scale=360:-2,tile=${cols}x${rows}:padding=8:color=white`, '-frames:v', '1', '-q:v', '4', '-y', out]
}

/** THE QA SHEET (Seb's method, steps 8 and 10: "Make a still at every title
 *  and at the CTA, and look at them", "a 4:5 crop sheet at every title and at
 *  the end cue"): a still of the finished video at each moment asked, the
 *  centred 4:5 area drawn on it, all tiled into one picture. Pure. */
function qaSheetArgs(file, times, out, fps = FPS) {
  const n = times.slice(0, 8).map((t) => Math.max(0, Math.round(Number(t) * fps)))
  const cols = Math.min(4, Math.max(1, n.length)), rows = Math.ceil(n.length / cols)
  const sel = n.map((x) => `eq(n,${x})`).join('+')
  return ['-i', file, '-vf', `select='${sel}',drawbox=x=0:y=285:w=1080:h=1350:color=yellow@0.9:t=8,scale=360:-2,tile=${cols}x${rows}:padding=8:color=white`, '-frames:v', '1', '-fps_mode', 'passthrough', '-q:v', '4', '-y', out]
}

/** THE FLASH SCAN (Seb's method, step 10: "a flash scan at every cut"): the
 *  finished file's own cuts, from ffmpeg's scene log, and every shot between
 *  two cuts shorter than 0.3 s. Pure. */
function flashScan(log, seconds) {
  const cuts = [...String(log || '').matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1])).filter((t) => t > 0.05 && t < seconds - 0.05).sort((a, b) => a - b)
  const flashes = cuts.filter((t, i) => i > 0 && t - cuts[i - 1] < 0.3).map((t) => Math.round(t * 100) / 100)
  return { cuts: cuts.length, flashes }
}

/** A colour grade per look (Seb's Kerablend variations: punch, natural,
 *  film, warm, bright). Gentle: the product's own colour stays true. */
const GRADES = {
  punch: 'eq=contrast=1.10:saturation=1.25:brightness=0.01',
  natural: 'eq=contrast=1.03:saturation=1.05',
  film: 'eq=contrast=1.05:saturation=0.90:gamma=0.98,colorbalance=rs=0.03:bs=-0.03:rh=0.02:bh=-0.02',
  warm: 'eq=contrast=1.04:saturation=1.10,colorbalance=rs=0.05:gs=0.01:bs=-0.05:rm=0.03:bm=-0.03',
  bright: 'eq=contrast=1.02:saturation=1.12:brightness=0.04:gamma=1.03',
  // The look kit's other four (4.5.1), approved on the reel 2026-12-01.
  cool: 'eq=contrast=1.06:saturation=0.90:brightness=0.02,colorbalance=rs=-0.04:bs=0.06:rm=-0.02:bm=0.04',
  neon: 'eq=contrast=1.12:saturation=1.30:brightness=-0.01,colorbalance=rs=0.03:bs=0.06:rh=0.02:bh=0.04',
  teal: 'eq=contrast=1.10:saturation=1.12:brightness=0.01,colorbalance=rs=-0.05:gs=0.01:bs=0.04:rh=0.04:bh=-0.03',
  pastel: 'eq=contrast=0.88:saturation=0.78:brightness=0.06:gamma=1.04,colorbalance=rs=0.03:bs=0.02',
}

module.exports = {
  SFX_LIB_LUFS, SFX_VOICE_GUESS, SFX_MAX_CUES, sfxDb, sfxGraph, LEVEL_LUFS, LEVEL_MAX, LEVEL_CEILING, levelGain,
  GRADES, lookPassGraph, cleanMoves, monoFilter, punchExpr, punchAt, smoothZoom, MONO_RAMP, PUNCH, PUNCH_LEN, SMOOTH_FRAMES, smoothJoins, smoothChain, sameTakeJumps, splitShotArgs, splitGraph, pictureBox, shownAt, zoomAt, stillSources, stillGraph, stillsSheetArgs, takeShape, partFrame, ZOOM_IN, musicTempo, qaSheetArgs, centreAt, LABEL_STYLES, flashScan, voiceoverPlanned, clipsAudioGraph, clipList, stereoChain, edgeFadeChain, MUSIC_VOLUME, MUSIC_FADE_IN, MUSIC_FADE_OUT, MUSIC_LUFS, musicVolume, musicChain, musicMix, SHOT_FRAMES, SHOT_MIN, SHOT_MAX, CLIP_MIN, outputJoins, voiceoverShots, MAX_PICTURES, JOIN_FADE, joinFade, MAX_PARTS, takeParts, partStarts, partAt, concatList, joinedAudioGraph, joinAsIs, joinedOk, remakeSize, filmedAtFrom, silenceNoiseDb, parseSilences, parseMeanDb, hdrChain, driveAuth, authArgs, FPS, snapSegments, editSeconds, outputWindows, cleanInserts, trackSetpts, insertEnable, zoomExpr, cleanZooms, cleanHolds, holdExpr, pictureZoom, HOLD_IN, masterSize, placeAt, buildEditGraph }
