#!/usr/bin/env node
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE SOUND EFFECTS LIBRARY (lib/sfx), made once from the ElevenLabs takes:
//   node scripts/make-sfx-library.mjs <folder of <name>-<take>.mp3> ingest-service/sfx
// Each take: the silence before and after it trimmed, a 3 ms fade in and a
// 30 ms fade out (so it never clicks), then levelled so its loudest moment
// (EBU R128 momentary, 400 ms) is SFX_LIB_LUFS, with its peak kept under
// -1 dBFS; written as 48 kHz stereo MP3. library.json says what was done to
// each, so the mix (ingest-service/clip-join.js) can trust the level. A take
// that came back all but silent (its peak under -30 dBFS) is left out, and the
// takes kept are numbered 1, 2, 3 in order (lib/sfx SFX_LIBRARY says how many).
import { execFileSync, spawnSync } from 'node:child_process'
import { readdirSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { join, basename } from 'node:path'

const SFX_LIB_LUFS = -16
const [src, out] = process.argv.slice(2)
if (!src || !out || !existsSync(src)) { console.error('usage: node scripts/make-sfx-library.mjs <raw folder> <out folder>'); process.exit(1) }
mkdirSync(out, { recursive: true })

const log = (args) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args], { encoding: 'utf8' }).stderr || ''
const TRIM = 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.01,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.03,areverse'

const done = {}
const kept = {}
const left = []
for (const f of readdirSync(src).filter((x) => /^[a-z-]+-\d\.mp3$/.test(x)).sort()) {
  const sound = basename(f, '.mp3').replace(/-\d$/, '')
  const rawPeak = Number((log(['-i', join(src, f), '-af', 'volumedetect', '-f', 'null', '-']).match(/max_volume:\s*(-?[\d.]+) dB/) || [])[1] ?? -99)
  if (!(rawPeak > -30)) { left.push(`${f} (peak ${rawPeak} dB)`); continue }
  kept[sound] = (kept[sound] ?? 0) + 1
  const name = `${sound}-${kept[sound]}`
  const tmp = join(out, `${name}.trim.wav`)
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', join(src, f), '-af', `${TRIM},aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo`, '-y', tmp])
  const secs = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', tmp], { encoding: 'utf8' }).trim())
  const fadeOut = Math.max(0, secs - 0.03).toFixed(3)
  // The loudest 400 ms, and the peak, before levelling.
  const ebu = log(['-i', tmp, '-af', 'apad=pad_dur=0.4,ebur128', '-f', 'null', '-'])
  const ms = [...ebu.matchAll(/M:\s*(-?[\d.]+)/g)].map((m) => Number(m[1])).filter((x) => Number.isFinite(x) && x > -70)
  const maxM = ms.length ? Math.max(...ms) : -30
  const peak = Number((log(['-i', tmp, '-af', 'volumedetect', '-f', 'null', '-']).match(/max_volume:\s*(-?[\d.]+) dB/) || [])[1] ?? 0)
  const gain = Math.min(SFX_LIB_LUFS - maxM, -1 - peak)
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', tmp, '-af', `afade=t=in:st=0:d=0.003,afade=t=out:st=${fadeOut}:d=0.03,volume=${gain.toFixed(2)}dB`, '-ar', '48000', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '128k', '-y', join(out, `${name}.mp3`)])
  spawnSync('rm', ['-f', tmp])
  done[name] = { seconds: Math.round(secs * 1000) / 1000, loudest: Math.round((maxM + gain) * 10) / 10, gain: Math.round(gain * 10) / 10 }
  console.log(`${name}: ${secs.toFixed(2)} s, loudest ${maxM.toFixed(1)} LUFS, peak ${peak} dB, ${gain >= 0 ? '+' : ''}${gain.toFixed(1)} dB`)
}
writeFileSync(join(out, 'library.json'), JSON.stringify({ level: SFX_LIB_LUFS, sounds: kept, takes: done }, null, 1) + '\n')
console.log(`${Object.keys(done).length} takes written to ${out}${left.length ? `; left out, all but silent: ${left.join(', ')}` : ''}`)
