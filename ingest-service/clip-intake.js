// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// FOOTAGE INTAKE (Seb, 2026-11-28: "i want MVP to work like my claude local
// editor works"). Every B-roll clip is made ready once, before any edit:
// upright 1080x1920, 30 fps, H.264 with a keyframe every 10 frames and no
// B-frames, no sound, HDR brought to normal colour. Phone files carry
// rotation and 60 fps, and long-GOP or HEVC files make a renderer show
// frames from the wrong scene; a clip made ready this way cuts clean at any
// frame.
//
// Then the clip is indexed: its scene cuts, and its shaky stretches. Shake is
// the camera moving: the EDGES of the picture change. Hands moving in a still
// frame (pulling a compact out of its box) change only the middle, and that
// shot is usable ("hands only"). A shot is never started inside a shaky
// stretch.

const { execFile, spawn } = require('child_process')

const W = 72, H = 128
const MOTION_FPS = 10
/** The edges change this much, frame to frame (0 to 255), when the camera moves. */
const CAMERA_MAD = 9
/** The middle changes this much when hands move. */
const HANDS_MAD = 6
const SHAKE_MIN = 0.3

/** Make the clip ready: the ffmpeg arguments. Pure. */
function intakeArgs(src, out, hdr) {
  return ['-hide_banner', '-loglevel', 'error', '-i', src, '-map', '0:v:0', '-an',
    '-vf', `${hdr ? `${hdr},` : ''}scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,format=yuv420p,setsar=1`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-g', '10', '-keyint_min', '10', '-bf', '0', '-sc_threshold', '0',
    '-movflags', '+faststart', '-y', out]
}

/** Each frame as small grey pixels, MOTION_FPS a second. */
function greyFrames(file, timeoutMs = 120_000) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `fps=${MOTION_FPS},scale=${W}:${H},format=gray`, '-f', 'rawvideo', 'pipe:1'])
    const chunks = []
    let err = ''
    const timer = setTimeout(() => { try { p.kill('SIGKILL') } catch { /* gone */ } }, timeoutMs)
    p.stdout.on('data', (d) => chunks.push(d))
    p.stderr.on('data', (d) => { err = (err + String(d)).slice(-800) })
    p.on('error', (e) => { clearTimeout(timer); reject(e) })
    p.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0) return reject(new Error(`reading the picture: ${err.trim() || `exit ${code}`}`))
      const b = Buffer.concat(chunks)
      const n = Math.floor(b.length / (W * H))
      const frames = []
      for (let i = 0; i < n; i++) frames.push(b.subarray(i * W * H, (i + 1) * W * H))
      resolve(frames)
    })
  })
}

/** How much the edges and the middle changed between two frames. Pure. */
function frameMotion(a, b) {
  const ex = Math.round(W * 0.14), ey = Math.round(H * 0.12)
  let edge = 0, ne = 0, mid = 0, nm = 0
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = Math.abs(a[y * W + x] - b[y * W + x])
    if (x < ex || x >= W - ex || y < ey || y >= H - ey) { edge += d; ne++ }
    else if (x >= W * 0.25 && x < W * 0.75 && y >= H * 0.25 && y < H * 0.75) { mid += d; nm++ }
  }
  return { edge: edge / Math.max(1, ne), mid: mid / Math.max(1, nm) }
}

/** Stretches where `hit` holds, in seconds, gaps under 0.2 s bridged, each
 *  at least `min` long. Pure. */
function stretches(flags, fps, min = SHAKE_MIN) {
  const out = []
  let a = -1, lastHit = -1
  for (let i = 0; i <= flags.length; i++) {
    const on = i < flags.length && flags[i]
    if (on) { if (a < 0) a = i; lastHit = i }
    else if (a >= 0 && (i - lastHit) / fps > 0.2) {
      const s = a / fps, e = (lastHit + 1) / fps
      if (e - s >= min) out.push([Math.round(s * 100) / 100, Math.round(e * 100) / 100])
      a = -1
    }
  }
  if (a >= 0) { const s = a / fps, e = (lastHit + 1) / fps; if (e - s >= min) out.push([Math.round(s * 100) / 100, Math.round(e * 100) / 100]) }
  return out
}

/** The clip's shaky and hands-only stretches from its frames. A scene cut is
 *  one big change, not shake. Pure. */
function motionIndex(frames, cuts = [], fps = MOTION_FPS) {
  const cam = [], hands = []
  for (let i = 1; i < frames.length; i++) {
    const t = i / fps
    const atCut = cuts.some((c) => Math.abs(c - t) <= 1.5 / fps)
    const m = frameMotion(frames[i - 1], frames[i])
    cam.push(!atCut && m.edge > CAMERA_MAD)
    hands.push(!atCut && m.edge <= CAMERA_MAD / 2 && m.mid > HANDS_MAD)
  }
  // Frame i of the flags is the change into frame i + 1.
  return { shaky: stretches([false, ...cam], fps), handsOnly: stretches([false, ...hands], fps) }
}

/** Scene cut times, from ffmpeg's showinfo log. Pure. */
function sceneTimes(log) {
  return [...String(log || '').matchAll(/pts_time:([\d.]+)/g)].map((m) => Math.round(Number(m[1]) * 100) / 100).filter((t) => t > 0.05)
}

function ffLog(args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', ['-hide_banner', '-nostats', ...args], { maxBuffer: 1024 * 1024 * 32, timeout: timeoutMs, killSignal: 'SIGKILL' }, (err, so, se) => {
      if (err) reject(new Error(String((se && se.trim()) || err.message).slice(-400)))
      else resolve({ out: so, log: String(se || '') })
    })
  })
}

/** The clip made ready and indexed. `hdr` is edit-filters hdrChain's filter or null. */
async function intakeClip({ src, out, hdr, timeoutMs = 240_000 }) {
  await ffLog(intakeArgs(src, out, hdr).slice(1), timeoutMs)
  const sc = await ffLog(['-i', out, '-vf', "select='gt(scene,0.3)',showinfo", '-an', '-f', 'null', '-'], 120_000)
  const scenes = sceneTimes(sc.log)
  const frames = await greyFrames(out)
  const { shaky, handsOnly } = motionIndex(frames, scenes)
  return { scenes, shaky, handsOnly, seconds: Math.round((frames.length / MOTION_FPS) * 100) / 100 }
}

module.exports = { intakeArgs, greyFrames, frameMotion, stretches, motionIndex, sceneTimes, intakeClip, CAMERA_MAD, HANDS_MAD, MOTION_FPS, W, H }
