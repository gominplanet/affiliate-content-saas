// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE EVENT PACKS PREVIEW REEL (lib/event-packs; Seb, 2026-12-09): every pack
// on the stand-in product shot, each named at the top while it plays, made by
// the very code a Video Builder video is made with (lib/look-kit kitPlan, then
// lib/event-packs saleFacts, packFor, packPlan and withPack), drawn by the
// kit file the video server draws with. The approval step before a pack
// reaches members.
//
//   npx tsx scripts/look-kit/pack-reel.ts            writes scripts/look-kit/pack-reel.js (not kept in git)
//   REEL=packs node scripts/look-kit/render.cjs <outDir>   then renders pack-reel.mp4

import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { AUTO_MIXES, kitPlan } from '../../lib/look-kit'
import { saleFacts, packFor, packPlan, withPack, addDays, type Offer, type PackChoice, type PackLevel } from '../../lib/event-packs'
import type { FaceSample } from '../../lib/face-map'

const LEN = 7
const say = (s: string, from = 0.2, gap = 0.3) => s.split(' ').map((text, i) => ({ text, start: Math.round((from + i * gap) * 100) / 100, end: Math.round((from + i * gap + 0.27) * 100) / 100 }))
// The stand-in bottle (scripts/look-kit/kit.html), as the face map would mark it: held up all through.
const BOTTLE: FaceSample[] = Array.from({ length: 15 }, (_, i) => ({ t: i * 0.5, face: null, product: [0.34, 0.3, 0.32, 0.38] }))

interface Seg { name: string; choice: PackChoice; today: string; line: string; title: string; level?: PackLevel; offer?: Offer }
const SEGS: Seg[] = [
  { name: 'Holiday · Story (the default)', choice: 'auto', today: '2026-12-09', line: 'This is the best Christmas gift I found this year. It is so cozy. Grab yours below.', title: 'BEST GIFT' },
  { name: 'Holiday · Clean', choice: 'auto', today: '2026-12-09', level: 'clean', line: 'This is the best Christmas gift I found this year. It is so cozy. Grab yours below.', title: 'BEST GIFT' },
  { name: 'Holiday · Bold', choice: 'auto', today: '2026-12-09', level: 'bold', line: 'This is the best Christmas gift I found this year. It is so cozy. Grab yours below.', title: 'BEST GIFT' },
  { name: 'Holiday · when the video says Hanukkah', choice: 'auto', today: '2026-12-09', line: 'The perfect Hanukkah gift for the whole family. It feels so good. Grab yours below.', title: 'EIGHT NIGHTS' },
  { name: 'Holiday + a sale from the brand', choice: 'auto', today: '2026-12-09', line: 'My favourite Christmas gift is 30% off right now. Use the code below. Grab yours below.', title: 'GIFT IDEA', offer: { text: 'Holiday sale: up to 30% off with code GLOW30', from: null, to: '2026-12-24', where: '' } },
  { name: 'Sale · Story', choice: 'auto', today: '2026-12-09', line: 'It is twenty percent off this week with code SAVE20. Trust me. Grab yours below.', title: 'DEAL ALERT', offer: { text: '20% off everything with code SAVE20', from: null, to: addDays('2026-12-09', 5), where: '' } },
  { name: 'Sale · a price drop, Bold', choice: 'auto', today: '2026-12-09', level: 'bold', line: 'It was $49 and now it is $29 in the flash sale. So worth it. Grab yours below.', title: 'PRICE DROP' },
  { name: 'Black Friday', choice: 'auto', today: '2026-11-24', line: 'My Black Friday pick was $49 and now it is $29. Do not wait. Grab yours below.', title: 'BLACK FRIDAY PICK', offer: { text: 'Black Friday: up to 40% off sitewide, code BF40', from: null, to: '2026-11-30', where: '' } },
  { name: 'Valentine’s Day', choice: 'auto', today: '2027-02-05', line: 'The perfect gift for your valentine this year. She will love it. Shop it below.', title: 'FOR YOUR VALENTINE' },
  { name: 'New Year', choice: 'auto', today: '2026-12-30', line: 'My one new year resolution is glowing skin. This is how. Grab yours below.', title: 'NEW YEAR GLOW' },
  { name: 'Lunar New Year', choice: 'auto', today: '2027-02-01', line: 'My Lunar New Year gift for my mom this year. She loves it. Shop it below.', title: 'LUNAR NEW YEAR' },
  { name: 'St. Patrick’s Day', choice: 'auto', today: '2027-03-12', line: 'Feeling lucky this St Patricks Day with this little find. Grab yours below.', title: 'FEELING LUCKY' },
  { name: 'Easter', choice: 'auto', today: '2027-03-20', line: 'The cutest thing for an Easter basket this year. Kids love it. Grab yours below.', title: 'EASTER BASKET' },
  { name: 'Mother’s Day', choice: 'auto', today: '2027-05-01', line: 'The Mothers Day gift my mom keeps asking about. So soft. Shop it below.', title: 'FOR MOM' },
  { name: 'Graduation', choice: 'auto', today: '2027-05-20', line: 'The best graduation gift for the class of this year. Trust me. Grab yours below.', title: 'GRAD GIFT' },
  { name: 'Father’s Day', choice: 'auto', today: '2027-06-10', line: 'A Fathers Day gift for dad that he will actually use. Grab yours below.', title: 'FOR DAD' },
  { name: 'Fourth of July', choice: 'auto', today: '2027-07-01', line: 'Bringing this to the Fourth of July cookout this year. So good. Grab yours below.', title: 'COOKOUT READY' },
  { name: 'Summer', choice: 'auto', today: '2027-07-20', line: 'My summer beach bag is not complete without this. Grab yours below.', title: 'SUMMER MUST' },
  { name: 'Back to School', choice: 'auto', today: '2027-08-10', line: 'The back to school find every college student needs. Grab yours below.', title: 'DORM MUST HAVE' },
  { name: 'Halloween', choice: 'auto', today: '2027-10-20', line: 'This is my spooky season favourite for Halloween. So fun. Grab yours below.', title: 'SPOOKY SEASON' },
  { name: 'Thanksgiving', choice: 'auto', today: '2027-11-15', line: 'So thankful for this before Thanksgiving dinner this year. Grab yours below.', title: 'THANKFUL FOR THIS' },
]

const out = SEGS.map((s, k) => {
  const words = say(s.line)
  const mix = AUTO_MIXES[k % AUTO_MIXES.length]
  const hookEnd = 2.6, ctaFrom = LEN - 2.4
  const base = kitPlan({ mix, seconds: LEN, words, title: s.title, hookEnd, ctaFrom, cueText: 'SHOP IT BELOW' })
  const facts = saleFacts({ words, offer: s.offer ?? null, today: s.today })
  const pick = packFor({ choice: s.choice, text: s.line, offerText: s.offer?.text ?? '', today: s.today, sale: facts })
  if (!pick) throw new Error(`no pack for ${s.name}`)
  const res = packPlan(pick, facts, { seconds: LEN, hookEnd, ctaFrom, level: s.level ?? 'story', faces: BOTTLE })
  return { len: LEN, name: s.name, grade: mix.grade, plan: withPack(base, res, mix.color), notes: res.notes }
})
const file = path.join(__dirname, 'pack-reel.js')
writeFileSync(file, `// Made by scripts/look-kit/pack-reel.ts. Not kept in git.\nwindow.PACK_REEL = ${JSON.stringify(out)}\n`)
for (const o of out) console.log(`${o.name}: ${o.notes.join(' ')}`)
console.log(`wrote ${file}`)
