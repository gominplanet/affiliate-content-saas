// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SEVERAL FILES, ONE VIDEO (Seb, 2026-11-02: "what if i have two files and
// they should be for the same video", "users should be able to let MVP
// know.. these files are for video #1"). The review editor's talking take,
// or its B-roll, can be several files joined in order. server.js downloads
// them; this joins them into one video on the timeline the sound was joined
// on (/stream-audio, edit-filters joinedAudioGraph), so a cut lands where its
// words are. Tested with real files in test-edit-filters.js.

const { execFile } = require('child_process')
const fs = require('fs')
const path = require('path')
const { authArgs, concatList, joinAsIs, joinedOk, remakeSize, hdrChain, FPS } = require('./edit-filters')

/** THE LONGEST TAKE TO BELIEVE (Seb, 2026-12-02: a part filmed on an iPhone
 *  with the teleprompter stopped on "The review take is 119305 minutes; the
 *  editor takes up to 60"). iPhone Safari leaves some takes' length unknown in
 *  the file, 2^32 ticks of Apple's 600 a second (about 82 days), and the
 *  server's ffmpeg read it as the length. A length over six hours, or none,
 *  is measured from the file's own packets instead. */
const LENGTH_BELIEVABLE_MAX = 6 * 3600

/** Where a file's packets really end, in seconds (0 when it cannot be read). */
function packetsEnd(input, auth = null) {
  return new Promise((resolve) => {
    execFile('ffprobe', ['-v', 'error', ...authArgs(auth), '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', input],
      { timeout: 120_000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
        if (err) return resolve(0)
        let end = 0
        for (const line of String(stdout).split('\n')) {
          const [pts, dur] = line.split(',')
          const at = Number(pts) + (Number(dur) || 0)
          if (Number.isFinite(at) && at > end) end = at
        }
        resolve(end)
      })
  })
}

/** The length to use: the one the file says, unless it says none or more
 *  than six hours; then the one its packets give (the file's own when they
 *  give nothing believable either). */
async function trueDuration(reported, input, auth = null) {
  const r = Number(reported) || 0
  if (r > 0 && r <= LENGTH_BELIEVABLE_MAX) return r
  const end = await packetsEnd(input, auth)
  return end > 0 && end <= LENGTH_BELIEVABLE_MAX ? end : r
}

/** A video's picture size as it plays (a phone's rotation applied), its
 *  length (trueDuration), and whether it has sound. */
async function ffprobeInfo(input, auth = null) {
  const info = await ffprobeRaw(input, auth)
  if (info) info.duration = await trueDuration(info.duration, input, auth)
  return info
}

function ffprobeRaw(input, auth = null) {
  return new Promise((resolve) => {
    execFile('ffprobe', ['-v', 'error', ...authArgs(auth), '-show_data_hash', 'CRC32', '-show_entries', 'stream=codec_type,codec_name,width,height,pix_fmt,r_frame_rate,sample_rate,channels,extradata_hash,color_transfer:stream_tags=rotate:stream_side_data=rotation:format=duration', '-of', 'json', input],
      { timeout: 60_000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
        if (err) return resolve(null)
        try {
          const j = JSON.parse(String(stdout))
          const streams = Array.isArray(j.streams) ? j.streams : []
          const v = streams.find((x) => x.codec_type === 'video') || {}
          const a = streams.find((x) => x.codec_type === 'audio') || {}
          const side = (Array.isArray(v.side_data_list) ? v.side_data_list : []).find((d) => d && d.rotation != null)
          const turn = Number(side ? side.rotation : (v.tags && v.tags.rotate)) || 0
          const rot = Math.abs(turn) % 180
          const w = Number(v.width) || 0, h = Number(v.height) || 0
          resolve({
            // How it was filmed, to the last setting: files with the same one
            // can be joined as they are (edit-filters joinAsIs).
            sig: [v.codec_name, w, h, turn, v.pix_fmt, v.r_frame_rate, v.color_transfer, v.extradata_hash, a.codec_name, a.sample_rate, a.channels, a.extradata_hash].map((x) => String(x ?? '')).join('|'),
            w: rot === 90 ? h : w, h: rot === 90 ? w : h,
            duration: Number(j.format && j.format.duration) || 0,
            hasAudio: streams.some((x) => x.codec_type === 'audio'),
            // Its sound's channels (1 is a one-channel voice, edit-filters musicMix).
            channels: Number(a.channels) || 0,
            // HDR from a phone (edit-filters hdrChain): 'arib-std-b67' or 'smpte2084'.
            transfer: String(v.color_transfer || ''),
          })
        } catch { resolve(null) }
      })
  })
}

/** WHY A FILE WOULD NOT OPEN, in plain words (Seb, 2026-11-04: a DJI take
 *  stopped on "That file could not be read as a video" and nothing said why).
 *  ffprobe's own complaint, read again with more time. Never throws. */
function probeWhy(input, auth = null) {
  return new Promise((resolve) => {
    execFile('ffprobe', ['-v', 'error', ...authArgs(auth), '-show_entries', 'format=duration', '-of', 'json', input],
      { timeout: 90_000, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024 }, (err, _so, se) => {
        const said = String(se || '').trim()
        if (err && err.killed) return resolve('it took more than a minute and a half to open, so the connection to it may be slow')
        resolve(plainProbeError(said || (err ? err.message : '')))
      })
  })
}

/** ffprobe's complaint as a reason a person can act on. Pure. */
function plainProbeError(text) {
  const t = String(text || '')
  if (/\b404\b|not found/i.test(t) && !/moov/i.test(t)) return 'MVP cannot find the file (404). Upload it again'
  if (/\b40[13]\b|forbidden|unauthori[sz]ed/i.test(t)) return 'MVP was not allowed to open it (403)'
  if (/moov atom not found/i.test(t)) return 'the file is not complete: the part that tells a player how to play it is missing, usually because the upload or the recording did not finish'
  if (/invalid data found/i.test(t)) return 'it is not a video file MVP can read'
  if (/timed out|timeout|connection reset|end of file|i\/o error/i.test(t)) return 'the connection to it dropped while MVP was reading it'
  const line = t.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).pop() || ''
  return line ? `ffprobe said: ${line.slice(0, 160)}` : 'ffprobe gave no reason'
}

function run(args, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { maxBuffer: 1024 * 1024 * 64, timeout: timeoutMs, killSignal: 'SIGKILL' }, (err, _so, se) => {
      if (err) reject(new Error(`${label}: ` + (((se && se.trim()) || err.message || 'failed') + (err.signal ? ` [signal ${err.signal}]` : '')).slice(-400)))
      else resolve()
    })
  })
}

/** Local files joined into one video at `${dir}/${name}.mp4`, in order.
 *  Files filmed the same way (edit-filters joinAsIs) are joined as they are,
 *  and the result is checked (joinedOk); files filmed differently, or a join
 *  that came out wrong, are made again at the first one's shape first
 *  (remakeSize; HDR converted when `tone`), so nothing is joined that would
 *  not play. Each file is deleted once joined. Answers the file, the length
 *  of each part and whether they had to be made again (`remade`). */
async function joinFiles({ files, dir, name, what = 'take', tone = false, threads = '2', onPct = () => {} }) {
  const file = path.join(dir, `${name}.mp4`)
  const infos = []
  for (const [i, f] of files.entries()) {
    const inf = await ffprobeInfo(f)
    if (!inf || !inf.w) throw new Error(`File ${i + 1} of the ${files.length} in your ${what} could not be read as a video.`)
    infos.push(inf)
  }
  const lengths = infos.map((x) => x.duration)
  const total = lengths.reduce((a, b) => a + b, 0)
  const join = async (list) => {
    const txt = path.join(dir, `${name}-files.txt`)
    fs.writeFileSync(txt, concatList(list, lengths))
    await run(['-f', 'concat', '-safe', '0', '-i', txt, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-y', file], 10 * 60_000, `joining your ${what}`)
    return ffprobeInfo(file)
  }
  let ok = false
  if (joinAsIs(infos)) {
    try { ok = joinedOk(await join(files), infos[0], total) } catch { ok = false }
  }
  if (!ok) {
    const size = remakeSize(infos[0].w, infos[0].h)
    const same = []
    for (const [i, f] of files.entries()) {
      onPct(Math.floor((i / files.length) * 100))
      const out = path.join(dir, `${name}-same${i}.mp4`)
      const hdr = tone ? hdrChain(infos[i].transfer) : null
      const silent = !infos[i].hasAudio
      await run(['-i', f, ...(silent ? ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'] : []),
        '-map', '0:v:0', '-map', silent ? '1:a:0' : '0:a:0', '-t', lengths[i].toFixed(3),
        '-vf', `scale=${size.w}:${size.h}:force_original_aspect_ratio=decrease,pad=${size.w}:${size.h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${FPS}${hdr ? `,${hdr}` : ',format=yuv420p'}`,
        '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '17', '-pix_fmt', 'yuv420p', '-threads', String(threads),
        '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k', '-af', 'apad', '-y', out], 20 * 60_000, `matching file ${i + 1} of your ${what}`)
      same.push(out)
    }
    const info = await join(same)
    if (!info || !info.w || Math.abs(info.duration - total) > Math.max(1, total * 0.01)) throw new Error(`The ${files.length} files of your ${what} could not be joined into one video.`)
    for (const f of same) { try { fs.unlinkSync(f) } catch { /* ignore */ } }
  }
  for (const f of files) { try { fs.unlinkSync(f) } catch { /* ignore */ } }
  onPct(100)
  return { file, lengths, remade: !ok }
}

module.exports = { ffprobeInfo, probeWhy, plainProbeError, joinFiles, trueDuration, packetsEnd, LENGTH_BELIEVABLE_MAX }
