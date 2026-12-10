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
//   BATCH=2 npx tsx scripts/look-kit/pack-reel.ts    only the packs added on 2026-12-10 (BATCH=3: the themes any time of year)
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

interface Seg { name: string; choice: PackChoice; today: string; line: string; title: string; level?: PackLevel; offer?: Offer; batch?: 2 | 3 | 4 | 5 }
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
  // More of the year (Seb, 2026-12-10).
  { batch: 2, name: 'Birthday (any time of year)', choice: 'auto', today: '2027-06-03', line: 'The perfect birthday gift for my best friend. She loved it. Grab yours below.', title: 'BIRTHDAY GIFT' },
  { batch: 2, name: 'Game Day', choice: 'auto', today: '2027-02-08', line: 'My Super Bowl party snack hack this year. So easy. Grab yours below.', title: 'GAME DAY HACK' },
  { batch: 2, name: 'Mardi Gras', choice: 'auto', today: '2027-02-02', line: 'Bringing this to the Mardi Gras party with a king cake. Grab yours below.', title: 'MARDI GRAS' },
  { batch: 2, name: 'Presidents\u2019 Day (a sale)', choice: 'auto', today: '2027-02-12', line: 'The Presidents Day sale is 25% off with code PREZ25. Grab yours below.', title: 'LONG WEEKEND DEAL' },
  { batch: 2, name: 'Spring Break', choice: 'auto', today: '2027-03-15', line: 'Packing this for spring break this year. Must have. Grab yours below.', title: 'SPRING BREAK BAG' },
  { batch: 2, name: 'Spring', choice: 'auto', today: '2027-04-20', line: 'My spring cleaning must have this year. So satisfying. Grab yours below.', title: 'SPRING RESET' },
  { batch: 2, name: 'Earth Day', choice: 'auto', today: '2027-04-20', line: 'My favourite zero waste swap for Earth Day. Plastic free. Grab yours below.', title: 'ZERO WASTE SWAP' },
  { batch: 2, name: 'Teacher Appreciation', choice: 'auto', today: '2027-05-01', line: 'The best teacher gift for teacher appreciation week. Grab yours below.', title: 'TEACHER GIFT' },
  { batch: 2, name: 'Christmas in July', choice: 'auto', today: '2027-07-20', line: 'The best Christmas in July deal I have found. Grab yours below.', title: 'CHRISTMAS IN JULY' },
  { batch: 2, name: 'Labor Day (a sale)', choice: 'auto', today: '2027-09-01', line: 'The Labor Day sale is 30% off right now. Do not wait. Grab yours below.', title: 'LABOR DAY DEAL' },
  { batch: 2, name: 'Grandparents Day', choice: 'auto', today: '2027-09-05', line: 'A gift for my grandma she uses every day. So sweet. Grab yours below.', title: 'FOR GRANDMA' },
  { batch: 2, name: 'Fall', choice: 'auto', today: '2027-10-05', line: 'My fall favorites this year start with this one. Cozy. Grab yours below.', title: 'FALL FAVORITE' },
  { batch: 2, name: 'Winter', choice: 'auto', today: '2027-01-20', line: 'My winter skin routine saver when it is freezing outside. Grab yours below.', title: 'WINTER SKIN SAVER' },
  { batch: 2, name: 'Boxing Day (a sale)', choice: 'auto', today: '2026-12-26', line: 'The Boxing Day deal is 40% off with code BOX40. Grab yours below.', title: 'BOXING DAY DEAL' },
  // Themes any time of year (Seb, 2026-12-10).
  { batch: 3, name: 'Travel and Vacation', choice: 'auto', today: '2027-03-03', line: 'My carry on essential for every vacation. Saves my skin. Grab yours below.', title: 'CARRY ON MUST' },
  { batch: 3, name: 'Wedding', choice: 'auto', today: '2027-06-03', line: 'I gave this to all my bridesmaids for the wedding. Grab yours below.', title: 'BRIDESMAID GIFT' },
  { batch: 3, name: 'Baby', choice: 'auto', today: '2027-09-03', line: 'The best baby shower gift for a mom to be. Grab yours below.', title: 'BABY SHOWER GIFT' },
  { batch: 3, name: 'Pets', choice: 'auto', today: '2027-01-03', line: 'My dog is obsessed with this new toy. Every dog mom needs it. Grab yours below.', title: 'DOG MOM FIND' },
  { batch: 3, name: 'Outdoors and Camping', choice: 'auto', today: '2027-08-03', line: 'I take this on every camping trip and hike. Grab yours below.', title: 'CAMPING MUST' },
  { batch: 3, name: 'Self Care', choice: 'auto', today: '2027-11-03', line: 'My Sunday self care reset starts with a bubble bath and this. Grab yours below.', title: 'SELF CARE SUNDAY' },
  // Heritage, remembrance and more (Seb, 2026-12-10, approved by name).
  { batch: 4, name: 'Pride Month', choice: 'auto', today: '2027-06-10', line: 'Our Pride Month collection is finally here. Love is love. Shop it below.', title: 'HAPPY PRIDE' },
  { batch: 4, name: 'Juneteenth', choice: 'auto', today: '2027-06-15', line: 'Celebrating Juneteenth with a brand I love. Shop it below.', title: 'JUNETEENTH' },
  { batch: 4, name: 'Black History Month', choice: 'auto', today: '2027-02-10', line: 'My favourite Black owned brand this month. Shop it below.', title: 'BLACK OWNED' },
  { batch: 4, name: 'Women\u2019s History Month', choice: 'auto', today: '2027-03-20', line: 'A woman owned brand I use every single day. Shop it below.', title: 'WOMAN OWNED' },
  { batch: 4, name: 'International Women\u2019s Day', choice: 'auto', today: '2027-03-05', line: 'For International Womens Day, this one is for her. Shop it below.', title: 'FOR HER' },
  { batch: 4, name: 'Memorial Day (a sale)', choice: 'auto', today: '2027-05-25', line: 'The Memorial Day sale is 20% off this weekend. Shop it below.', title: 'LONG WEEKEND' },
  { batch: 4, name: 'Veterans Day (a sale)', choice: 'auto', today: '2026-11-08', line: 'The Veterans Day sale is 15% off with code THANKYOU15. Shop it below.', title: 'THANK YOU' },
  { batch: 4, name: 'Mother\u2019s Day Sale', choice: 'auto', today: '2027-05-05', line: 'The Mothers Day sale is 25% off with code MOM25. Shop it below.', title: 'FOR MOM' },
  { batch: 4, name: 'Small Business Saturday', choice: 'auto', today: '2026-11-27', line: 'Shop small this Small Business Saturday with this one. Shop it below.', title: 'SHOP SMALL' },
  { batch: 4, name: 'Wedding Season', choice: 'auto', today: '2027-07-10', line: 'My go to wedding guest dress this wedding season. Shop it below.', title: 'WEDDING GUEST' },
  { batch: 4, name: 'National Dog Day', choice: 'auto', today: '2027-08-26', line: 'Happy National Dog Day to my best boy. He loves this. Shop it below.', title: 'DOG DAY' },
  { batch: 4, name: 'National Cat Day', choice: 'auto', today: '2027-10-28', line: 'A little treat for my cat on National Cat Day. Shop it below.', title: 'CAT DAY' },
  { batch: 4, name: 'Fitness (any time)', choice: 'auto', today: '2027-07-10', line: 'My leg day must have at the gym. Every single workout. Shop it below.', title: 'LEG DAY' },
  { batch: 4, name: 'New Year Workouts', choice: 'auto', today: '2027-01-05', line: 'My new year workout plan starts with this. Shop it below.', title: 'NEW YEAR GOALS' },
  { batch: 4, name: 'Canada Day', choice: 'auto', today: '2027-07-01', line: 'Happy Canada Day. Bringing this to the lake. Shop it below.', title: 'CANADA DAY' },
  // Faith and culture, and sales named for a company's event (Seb, 2026-12-10).
  { batch: 5, name: 'Diwali', choice: 'auto', today: '2026-11-01', line: 'My Diwali outfit is finally ready. So festive. Shop it below.', title: 'HAPPY DIWALI' },
  { batch: 5, name: 'Ramadan and Eid', choice: 'auto', today: '2027-02-20', line: 'What I bring to iftar this Ramadan. So good. Shop it below.', title: 'RAMADAN MUBARAK' },
  { batch: 5, name: 'Holi', choice: 'auto', today: '2027-03-18', line: 'Getting ready for Holi with this one. So fun. Shop it below.', title: 'HAPPY HOLI' },
  { batch: 5, name: 'Passover', choice: 'auto', today: '2027-04-18', line: 'Setting the seder table for Passover this year. Shop it below.', title: 'CHAG SAMEACH' },
  { batch: 5, name: 'Rosh Hashanah', choice: 'auto', today: '2027-09-28', line: 'Apples and honey for Rosh Hashanah this year. Shop it below.', title: 'SHANA TOVA' },
  { batch: 5, name: 'Kwanzaa', choice: 'auto', today: '2026-12-27', line: 'A Kwanzaa gift idea for the whole family. Shop it below.', title: 'HAPPY KWANZAA' },
  { batch: 5, name: 'D\u00eda de los Muertos', choice: 'auto', today: '2026-10-28', line: 'Building my ofrenda for D\u00eda de los Muertos this year. Shop it below.', title: 'MY OFRENDA' },
  { batch: 5, name: 'Cinco de Mayo', choice: 'auto', today: '2027-05-03', line: 'My Cinco de Mayo party snacks this year. So easy. Shop it below.', title: 'PARTY SNACKS' },
  { batch: 5, name: 'Deal Days (a sale)', choice: 'auto', today: '2027-07-12', line: 'My Prime Day pick is 30% off with code DEAL30. Shop it below.', title: 'DEAL DAYS PICK' },
  { batch: 5, name: '11.11 Sale', choice: 'auto', today: '2026-11-10', line: 'The 11.11 sale is 20% off with code ELEVEN20. Shop it below.', title: '11.11 DEAL' },
]

const out = SEGS.filter((s) => (process.env.BATCH ? String(s.batch) === process.env.BATCH : true)).map((s, k) => {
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
