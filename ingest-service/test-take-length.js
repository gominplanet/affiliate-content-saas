// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A TAKE'S REAL LENGTH (Seb, 2026-12-02: B2, filmed on an iPhone with the
// teleprompter, stopped on "The video server could not make it: The review
// take is 119305 minutes; the editor takes up to 60"). 119305 minutes is 2^32
// ticks of Apple's 600 a second: iPhone Safari left the take's length unknown
// in the file and the server's ffmpeg read that as its length. A length over
// six hours, or none, is now measured from the file's own packets.
'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')
const J = require('./join-takes')

const fails = []
const check = (name, ok, detail) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 300)}` : ''}`) }
const src = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8')

check('the length in the message was 2^32 ticks of 600 a second', Math.round(2 ** 32 / 600 / 60) === 119305)
check('six hours is the longest length believed', J.LENGTH_BELIEVABLE_MAX === 6 * 3600)
const JT = src('join-takes.js')
check('every probe of a take gives its true length', /if \(info\) info\.duration = await trueDuration\(info\.duration, input, auth\)/.test(JT))
check('the other length probe on the server does too', /require\('\.\/join-takes'\)\.trueDuration\(/.test(src('server.js')))

let ffmpeg = true
try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }) } catch { ffmpeg = false }

;(async () => {
  if (ffmpeg) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'take-length-'))
    const f = path.join(dir, 'take.mp4')
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=360x640:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '4', '-c:v', 'libx264', '-c:a', 'aac', '-video_track_timescale', '600', '-y', f])
    const unknown = 2 ** 32 / 600
    const fixed = await J.trueDuration(unknown, f)
    check('an iPhone’s unknown length (82 days) becomes the take’s real 4 seconds', fixed > 3.9 && fixed < 4.2, fixed)
    check('no length at all is measured too', (await J.trueDuration(0, f)) > 3.9)
    check('a believable length is kept as the file says', (await J.trueDuration(4.02, f)) === 4.02)
    check('a file whose packets cannot be read keeps what it said', (await J.trueDuration(unknown, path.join(dir, 'missing.mp4'))) === unknown)
    const info = await J.ffprobeInfo(f)
    check('the probe the editor uses gives the real length, the picture size and the sound', info && info.duration > 3.9 && info.duration < 4.2 && info.w === 360 && info.h === 640 && info.hasAudio, info)
    fs.rmSync(dir, { recursive: true, force: true })
  }
  if (fails.length) {
    console.error(`❌ take-length: ${fails.length} failure(s)`)
    for (const x of fails) console.error(`   • ${x}`)
    process.exit(1)
  }
  console.log(`✅ take-length: a take whose file leaves its length unknown (an iPhone's 2^32 ticks) is measured from its packets, so it is edited${ffmpeg ? '' : ' (no ffmpeg here: code checks only)'}`)
})()
