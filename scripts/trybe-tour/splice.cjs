// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE OVERLAYS LINE, SPLICED INTO THE TOUR'S VOICE (2026-12-08, Seb: "add
// overlays to sales tour"). One new line in Seb's voice (voice-overlays.mp3,
// ElevenLabs eleven_v4, voice "Seb", take 1 of 2, never voiced again): "Pick a
// look, and M V P adds the rest: an arrow at your product, a flashing call to
// action, and titles that follow what you say." It goes into the quiet after
// "and music." in voice-full.mp3, which stays as it is, like voice-overlays.mp3:
// the two are decoded and joined as lossless WAV, so not one sample of the words
// around it changes and nothing is encoded to MP3 again.
//
//   node scripts/trybe-tour/splice.cjs <out.wav>
//
// Measured with ffmpeg silencedetect at -50 dB on the decoded samples:
//   voice-full.mp3: "and music." ends at 95.883 s, "Every video is checked" starts at 96.156 s
//   voice-overlays.mp3: 8.320 s decoded (366912 samples), its sound from 0.023 s to 8.202 s
// CUT is in the middle of that quiet. PRE and POST are digital silence, chosen so
// the quiet either side of the new words is 0.137 + 0.34 + 0.023 = 0.50 s before
// "Pick" and 0.118 + 0.24 + 0.136 = 0.49 s after "say" (0.50 s and 0.53 s measured
// in the result: the 30 ms fade takes the take's tail under -50 dB a little sooner),
// and the line adds exactly 0.34 + 8.32 + 0.24 = 8.90 s: every word after it moves
// exactly 8.90 s later.
// GAIN brings the take (-18.2 LUFS, ebur128) to the voice either side of the cut
// (-21.8 LUFS over the 10 s before, -21.7 over the 10 s after): -3.6 dB, so the
// line measures -21.8 LUFS in the spliced voice. Fades of 10 ms in and 30 ms out
// sit inside the take's own silence (below -78 dB at its start, -67 dB at its end).
// Where it lands: the take starts at 96.36 s of the spliced voice (44.36 s on
// part2.html's clock, 96.86 s in the video), "Pick" from 96.38 s, "say" ends by
// 104.56 s; "Every video" now starts at 105.06 s. The spliced voice is 170.52 s.

const { spawnSync } = require('child_process')
const path = require('path')
const OUT = process.argv[2]
if (!OUT) { console.error('usage: node scripts/trybe-tour/splice.cjs <out.wav>'); process.exit(1) }
const R = 44100
const CUT = 4234482 // samples: 96.02 s of voice-full.mp3
const PRE = 14994 // samples: 0.34 s
const POST = 10584 // samples: 0.24 s
const GAIN = -3.6 // dB
const TAKE = 366912 // samples: voice-overlays.mp3 as decoded, 8.32 s

const graph = [
  `[0:a]aformat=sample_fmts=fltp:sample_rates=${R}:channel_layouts=mono,asplit=2[va][vb]`,
  `[va]atrim=end_sample=${CUT},asetpts=PTS-STARTPTS[before]`,
  `[vb]atrim=start_sample=${CUT},asetpts=PTS-STARTPTS[after]`,
  `[1:a]aformat=sample_fmts=fltp:sample_rates=${R}:channel_layouts=mono,atrim=end_sample=${TAKE},asetpts=PTS-STARTPTS,volume=${GAIN}dB,afade=t=in:st=0:d=0.01,afade=t=out:st=${(TAKE / R - 0.03).toFixed(6)}:d=0.03[line]`,
  `anullsrc=r=${R}:cl=mono,atrim=end_sample=${PRE}[pre]`,
  `anullsrc=r=${R}:cl=mono,atrim=end_sample=${POST}[post]`,
  `[before][pre][line][post][after]concat=n=5:v=0:a=1[out]`,
].join(';')
const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', path.join(__dirname, 'voice-full.mp3'), '-i', path.join(__dirname, 'voice-overlays.mp3'), '-filter_complex', graph, '-map', '[out]', '-c:a', 'pcm_s16le', OUT], { encoding: 'utf8' })
if (r.status !== 0) { console.error(r.stderr); process.exit(1) }
console.log(`spliced: ${OUT}, the line at ${(CUT + PRE) / R} s, ${(PRE + TAKE + POST) / R} s added`)
