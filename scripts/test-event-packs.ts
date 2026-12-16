// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EVENT PACKS (Seb, 2026-12-09: "build a holiday pack the best way you know
// how. Then ... a sales pack ... Then ... Valentine's Day ... And then ...
// the biggest events of the year"). The kit's new pieces and their loop, the
// video server keeping them, when a pack goes on (the event said in its
// weeks, or a sale; never the date alone), a sale's words only from the
// brand's offer or the video (never made up, never one the rules forbid,
// never after the offer ends), where the pieces go on one video, the look
// picker and the report on the finished video.

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import {
  PACKS, PACK_IDS, PACK_CHOICES, saleFacts, packFor, packPlan, withPack, keepPack, packSaid, packsInSeason, plainWords, spokenNumbers,
  easterDay, thanksgivingDay, mothersDay, fathersDay, addDays, memorialDay, lightness, captionColor, DIWALI, HOLI, PASSOVER, ROSH_HASHANAH, RAMADAN, smallBusinessSaturday, gameDay, presidentsDay, laborDay, mardiGras, grandparentsDay, teacherWeek, PACK_GROUPS, type Offer,
} from '../lib/event-packs'
import { cleanKit, DEFAULT_KIT } from '../lib/look-kit'
import { packsOpen } from '../lib/event-packs'
import { lookKitOpen } from '../lib/trybe-plan'
import { canUsePreview } from '../lib/labs-preview'
import { VIDEO_EDITING_OFF } from '../lib/video-editing'
import type { FaceSample } from '../lib/face-map'

const require = createRequire(import.meta.url)
const KIT = require('../ingest-service/kit/kit.js')
const KR = require('../ingest-service/kit-render.js')

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const say = (s: string, from = 0.2, gap = 0.3) => s.split(' ').map((text, i) => ({ text, start: Math.round((from + i * gap) * 100) / 100, end: Math.round((from + i * gap + 0.27) * 100) / 100 }))
const text = (ws: Array<{ text: string }>) => ws.map((w) => w.text).join(' ')

// ── THE KIT'S PIECES ──
check('the kit draws what falls, garlands, edges, sparkle and fireworks', ['snow', 'heart', 'petal', 'leaf', 'shamrock', 'star', 'confetti', 'bat', 'blossom', 'bubble'].every((s) => KIT.FALL_SHAPES.includes(s)) && ['bulbs', 'bunting', 'hearts', 'lanterns'].every((k) => KIT.GARLAND_KINDS.includes(k)) && ['stripe', 'glow', 'ribbon', 'dash', 'notebook', 'web', 'blooms', 'frost'].every((k) => KIT.EDGE_KINDS.includes(k)))
check('and a sale’s badge, sash, code ticket, end date and price tag as titles', ['badge', 'sash', 'ticket', 'ends', 'pricetag'].every((s) => KIT.TITLE_STYLES.includes(s)))
const all = {
  edge: KIT.EDGE_KINDS.map((kind: string) => ({ kind, from: 0, to: 30, shape: 'heart' })),
  fall: KIT.FALL_SHAPES.map((shape: string) => ({ shape, from: 0, to: 30, n: 8 })),
  garland: KIT.GARLAND_KINDS.map((kind: string) => ({ kind, from: 0, to: 30 })),
  sparkle: [{ x: 0.5, y: 0.5, w: 0.4, h: 0.2, from: 0, to: 30 }],
  bursts: [{ x: 0.5, y: 0.3, at: 1 }],
}
const sale = [{ style: 'badge', text: '30%\nOFF', sub: 'UP TO', from: 0, to: 30 }, { style: 'sash', text: 'SALE', from: 0, to: 30 }, { style: 'ticket', text: 'SAVE20', sub: 'USE CODE', from: 0, to: 30 }, { style: 'ends', text: 'ENDS DEC 15', from: 0, to: 30 }, { style: 'pricetag', text: '$29', sub: '$49', from: 0, to: 30 }]
const drawn = [0.2, 1.3, 9.5].map((t) => KIT.frame({ season: all, titles: sale }, t))
check('every piece draws, with no broken numbers', drawn.every((h: string) => h.length > 1000 && !/NaN|undefined|Infinity|\de-\d/.test(h)))
check('the words on a sale’s pieces are the plan’s own', ['30%', 'UP TO', 'SAVE20', 'ENDS DEC 15', '$29', '$49', 'SALE'].every((w) => drawn[2].includes(w)))
check('THEY LOOP: the layer at t and six seconds on is the very same picture, so it is drawn once', KIT.LOOP_S === 6 && KIT.frame({ season: { ...all, bursts: [] } }, 7) === KIT.frame({ season: { ...all, bursts: [] } }, 13) && KIT.frame({ season: { ...all, bursts: [] } }, 7.5) !== KIT.frame({ season: { ...all, bursts: [] } }, 7))
check('the layer is under every title', (() => { const h = KIT.frame({ season: { garland: [{ kind: 'bulbs', from: 0, to: 9 }] }, titles: [{ style: 'slam', text: 'HI', from: 0, to: 9 }] }, 2); return h.indexOf('mvpgl0') > -1 && h.indexOf('mvpgl0') < h.indexOf('HI') })())
check('nothing is drawn outside its window, and it fades in', KIT.frame({ season: { fall: [{ shape: 'snow', from: 2, to: 4 }] } }, 1) === '' && KIT.frame({ season: { fall: [{ shape: 'snow', from: 2, to: 4 }] } }, 5) === '' && /opacity:0\.\d/.test(KIT.frame({ season: { fall: [{ shape: 'snow', from: 2, to: 4 }] } }, 2.1)))

// ── THE VIDEO SERVER KEEPS IT ──
const clean = KR.cleanKitPlan({ season: { pack: 'holiday', fall: [{ shape: 'snow', from: 0, to: 3, n: 999, colors: ['#ffffff', 'red', 'url(x)'] }, { shape: 'skull', from: 0, to: 3 }], garland: [{ kind: 'bulbs', from: 0, to: 99 }], edge: [{ kind: 'frost', from: 0, to: 3 }, { kind: 'blooms', shape: 'heart', low: true, from: 4, to: 8 }, { kind: 'iframe', from: 0, to: 3 }], sparkle: [{ x: 9, y: 0.4, w: 0.3, h: 0.2, from: 1, to: 2 }], bursts: [{ x: 0.4, y: 0.2, at: 3 }] } }, 20)
check('the server keeps known kinds only, numbers in range, #colours only', clean.season.fall.length === 1 && clean.season.fall[0].n === 48 && JSON.stringify(clean.season.fall[0].colors) === '["#ffffff"]' && clean.season.edge.length === 2 && clean.season.edge[1].shape === 'heart' && clean.season.edge[1].low === true && clean.season.garland[0].to === 21 && clean.season.sparkle[0].x === 1 && clean.season.pack === 'holiday', clean.season)
check('and says which parts it drew', JSON.stringify(KR.seasonSaid(clean)) === '["fall","garland","edge","sparkle","bursts"]' && KR.seasonSaid({}) === undefined)
const SV = read('ingest-service/server.js')
check('the finished video’s report from the server names them', (SV.match(/season: seasonSaid\((kitPlan|plan)\)/g) ?? []).length === 2 && /cleanKitPlan, seasonSaid \} = require\('\.\/kit-render'\)/.test(SV))

// ── THE DAYS ──
check('Easter, Thanksgiving, Mother’s Day and Father’s Day are worked out each year', easterDay(2026) === '2026-04-05' && easterDay(2027) === '2027-03-28' && thanksgivingDay(2026) === '2026-11-26' && thanksgivingDay(2027) === '2027-11-25' && mothersDay(2027) === '2027-05-09' && fathersDay(2027) === '2027-06-20' && addDays('2026-12-30', 3) === '2027-01-02')
check('what is in season today', JSON.stringify(packsInSeason('2026-12-09')) === '["holiday","winter"]' && packsInSeason('2027-02-10').includes('valentines') && packsInSeason('2027-02-10').includes('lunar') && packsInSeason('2026-11-20')[0] === 'blackfriday' && packsInSeason('2027-01-05').includes('newyear'))
check('words are read plain: case, apostrophes and spoken numbers', plainWords("Mother's DAY!") === ' mothers day ' && spokenNumbers('twenty five percent off') === '25 percent off' && spokenNumbers('fifteen percent') === '15 percent')

// ── WHEN A PACK GOES ON ──
const xmas = say('This is the best Christmas gift I found for my sister. Grab yours below.')
const plain = say('I use this every morning and my skin feels amazing. Grab yours below.')
check('Auto: the holiday pack when the video talks about Christmas in its weeks', packFor({ choice: 'auto', text: text(xmas), today: '2026-12-09', sale: null })?.id === 'holiday')
check('never the date alone: a video that does not talk about the event gets nothing', packFor({ choice: 'auto', text: text(plain), today: '2026-12-09', sale: null }) === null)
check('never out of its weeks: Christmas said in July gets nothing', packFor({ choice: 'auto', text: text(xmas), today: '2027-07-09', sale: null }) === null)
check('it says why', /the video says “christmas”/.test(packFor({ choice: 'auto', text: text(xmas), today: '2026-12-09', sale: null })!.why))
check('the more particular event wins: Black Friday over the holidays', packFor({ choice: 'auto', text: 'my black friday gift pick', today: '2026-11-24', sale: null })?.id === 'blackfriday')
check('Hanukkah wears the holiday pack in blue and silver', packFor({ choice: 'auto', text: 'the perfect hanukkah gift', today: '2026-12-09', sale: null })?.variant === 'Hanukkah')
check('Valentine’s needs Valentine’s words, not a husband mentioned in February', packFor({ choice: 'auto', text: 'the perfect gift for your valentine', today: '2027-02-05', sale: null })?.id === 'valentines' && packFor({ choice: 'auto', text: 'my husband loves this serum', today: '2027-02-05', sale: null }) === null)
check('I love this is not a love holiday', packFor({ choice: 'auto', text: 'I love this so much', today: '2027-02-05', sale: null }) === null)
check('a sale with no event: the sale pack', packFor({ choice: 'auto', text: text(plain), today: '2027-04-20', sale: saleFacts({ words: say('it is 20% off right now'), today: '2027-04-20' }) })?.id === 'sale')
check('chosen for the set: on every video, Off: on none', packFor({ choice: 'valentines', text: text(plain), today: '2027-07-01', sale: null })?.id === 'valentines' && packFor({ choice: 'off', text: text(xmas), today: '2026-12-09', sale: null }) === null)
check('every pack has its look, its words and (but the sale) its weeks and words that fit it', PACK_IDS.every((id) => { const p = PACKS[id]; return p.name && p.says && p.when && p.palette.length >= 2 && /^#[0-9a-f]{6}$/.test(p.accent) && (id === 'sale' || !!p.cues) && (id === 'sale' || PACK_GROUPS.some((g) => g.name === 'Themes, any time' && g.ids.includes(id)) || !!p.window) }))
check('every pack is in season somewhere in a year', PACK_IDS.filter((id) => !!PACKS[id].window).every((id) => Array.from({ length: 366 }, (_, i) => addDays('2027-01-01', i)).some((d) => packsInSeason(d).includes(id))))
check('each event is found from its own words in its own weeks', ([
  ['newyear', 'my new years resolution is better skin', '2026-12-30'], ['lunar', 'a lunar new year gift for my mom', '2027-02-01'], ['stpatricks', 'feeling lucky this st patricks day', '2027-03-12'],
  ['easter', 'perfect for an easter basket', '2027-03-20'], ['mothersday', 'the mothers day gift she wants', '2027-05-01'], ['graduation', 'a graduation gift idea', '2027-05-20'],
  ['fathersday', 'a fathers day gift for dad', '2027-06-10'], ['july4', 'for the fourth of july cookout', '2027-07-01'], ['summer', 'my summer beach bag', '2027-07-20'],
  ['backtoschool', 'a back to school must have', '2027-08-10'], ['halloween', 'my halloween costume', '2027-10-20'], ['thanksgiving', 'before thanksgiving dinner', '2027-11-15'],
] as const).every(([id, t, d]) => packFor({ choice: 'auto', text: t, today: d, sale: null })?.id === id))

// MORE OF THE YEAR (Seb, 2026-12-10)
check('the moving days are worked out each year', gameDay(2027) === '2027-02-14' && presidentsDay(2027) === '2027-02-15' && laborDay(2027) === '2027-09-06' && mardiGras(2027) === '2027-02-09' && grandparentsDay(2027) === '2027-09-12' && teacherWeek(2027) === '2027-05-03', [gameDay(2027), presidentsDay(2027), laborDay(2027), mardiGras(2027), grandparentsDay(2027), teacherWeek(2027)])
check('each new event is found from its own words in its own weeks', ([
  ['gameday', 'snacks for the super bowl party', '2027-02-08'], ['mardigras', 'the king cake of my dreams', '2027-02-02'], ['presidentsday', 'the presidents day sale is on', '2027-02-12'],
  ['springbreak', 'packing for spring break', '2027-03-15'], ['spring', 'my spring cleaning must have', '2027-04-20'], ['earthday', 'my zero waste swap for earth day', '2027-04-20'],
  ['teacherweek', 'the best teacher gift', '2027-05-01'], ['christmasjuly', 'a christmas in july deal', '2027-07-20'], ['laborday', 'the labor day sale', '2027-09-01'],
  ['grandparentsday', 'a gift for my grandma', '2027-09-05'], ['fall', 'my fall favorites this year', '2027-10-05'], ['winter', 'my winter skin routine', '2027-01-20'],
  ['boxingday', 'boxing day deals', '2026-12-26'],
] as const).every(([id, t, d]) => packFor({ choice: 'auto', text: t, today: d, sale: null })?.id === id), PACK_IDS.length)
check('a birthday any time of year', packFor({ choice: 'auto', text: 'the perfect birthday gift', today: '2027-06-03', sale: null })?.id === 'birthday' && packFor({ choice: 'auto', text: 'the perfect birthday gift', today: '2027-10-03', sale: null })?.id === 'birthday')
check('everyday words are not events: I fall asleep, spring water, a winter coat said in July', packFor({ choice: 'auto', text: 'I fall asleep so fast', today: '2027-10-05', sale: null }) === null && packFor({ choice: 'auto', text: 'I drink spring water', today: '2027-04-20', sale: null }) === null && packFor({ choice: 'auto', text: 'my winter coat', today: '2027-07-05', sale: null }) === null)
check('the particular wins: Christmas in July over summer, Boxing Day over the holidays, the football final over Valentine\u2019s', packFor({ choice: 'auto', text: 'christmas in july at the beach this summer', today: '2027-07-20', sale: null })?.id === 'christmasjuly' && packFor({ choice: 'auto', text: 'boxing day gift deals', today: '2026-12-26', sale: null })?.id === 'boxingday' && packFor({ choice: 'auto', text: 'super bowl party then date night', today: '2027-02-12', sale: null })?.id === 'gameday')
check('themes any time of year, from their own words', ([
  ['travel', 'packing for my vacation', '2027-03-03'], ['travel', 'my carry on essentials', '2027-10-03'], ['wedding', 'my bridesmaids loved this', '2027-06-03'],
  ['baby', 'the best baby shower gift', '2027-09-03'], ['pets', 'my dog is obsessed with this', '2027-01-03'], ['pets', 'for your puppy', '2027-04-03'],
  ['outdoors', 'perfect for camping trips', '2027-08-03'], ['selfcare', 'my sunday self care reset', '2027-11-03'],
] as const).every(([id, t, d]) => packFor({ choice: 'auto', text: t, today: d, sale: null })?.id === id))
check('a theme gives way to the event in its weeks: a Christmas trip is the holidays', packFor({ choice: 'auto', text: 'my christmas vacation packing list', today: '2026-12-09', sale: null })?.id === 'holiday' && packFor({ choice: 'auto', text: 'my dog is obsessed with this', today: '2026-12-09', sale: null })?.id === 'pets')
check('Travel\u2019s red and blue stripes are said as an airmail border', /an airmail border on the hook and at the end/.test(packPlan({ id: 'travel', why: 'x' }, null, { seconds: 15, level: 'story' }).notes[0]))
// HERITAGE, REMEMBRANCE AND MORE (Seb, 2026-12-10, approved by name)
check('Memorial Day and Small Business Saturday are worked out each year', memorialDay(2026) === '2026-05-25' && memorialDay(2027) === '2027-05-31' && smallBusinessSaturday(2026) === '2026-11-28', [memorialDay(2026), memorialDay(2027), smallBusinessSaturday(2026)])
check('each approved event is found from its own words in its own weeks', ([
  ['pride', 'our pride month collection', '2027-06-10'], ['juneteenth', 'celebrating juneteenth with', '2027-06-15'], ['blackhistory', 'my favourite black owned brand', '2027-02-10'],
  ['womenshistory', 'a woman owned brand I love', '2027-03-20'], ['womensday', 'for international womens day', '2027-03-05'], ['memorialday', 'the memorial day sale', '2027-05-25'],
  ['veteransday', 'the veterans day sale', '2026-11-08'], ['mothersdaysale', 'the mothers day sale is on', '2027-05-05'], ['smallbusiness', 'shop small this small business saturday', '2026-11-27'],
  ['weddingseason', 'my wedding guest dress', '2027-07-10'], ['dogday', 'happy national dog day', '2027-08-26'], ['catday', 'a gift for my cat on national cat day', '2027-10-28'],
  ['fitness', 'my leg day must have', '2027-07-10'], ['newyearfitness', 'my new year workout plan', '2027-01-05'], ['canadaday', 'happy canada day', '2027-07-01'],
] as const).every(([id, t, d]) => packFor({ choice: 'auto', text: t, today: d, sale: null })?.id === id))
check('remembrance and heritage days stay calm: no confetti, fireworks or anything falling', (['memorialday', 'veteransday', 'juneteenth', 'blackhistory'] as const).every((id) => !PACKS[id].fireworks && !PACKS[id].fall))
check('everyday words stay everyday: I take pride is not Pride, the dog days of summer are summer not Dog Day, black friday alone is Black Friday', packFor({ choice: 'auto', text: 'I take pride in my routine', today: '2027-06-10', sale: null }) === null && packFor({ choice: 'auto', text: 'the dog days of summer', today: '2027-08-22', sale: null })?.id === 'summer' && packFor({ choice: 'auto', text: 'my black friday pick', today: '2026-11-27', sale: null })?.id === 'blackfriday')
check('the particular wins: a new year workout over New Year, shopping small over Black Friday, Canada Day over the Fourth', packFor({ choice: 'auto', text: 'my new year fitness goals', today: '2027-01-03', sale: null })?.id === 'newyearfitness' && packFor({ choice: 'auto', text: 'new year new me', today: '2027-01-03', sale: null })?.id === 'newyear' && packFor({ choice: 'auto', text: 'black friday or small business saturday shop small', today: '2026-11-27', sale: null })?.id === 'smallbusiness' && packFor({ choice: 'auto', text: 'canada day fireworks', today: '2027-07-01', sale: null })?.id === 'canadaday')
check('lightning bolts for fitness, maple leaves for Canada Day', KIT.FALL_SHAPES.includes('bolt') && packPlan({ id: 'fitness', why: 'x' }, null, { seconds: 15, level: 'story' }).season!.fall![0].shape === 'bolt' && PACKS.canadaday.fall!.shape === 'leaf' && /maple leaves on the hook/.test(packPlan({ id: 'canadaday', why: 'x' }, null, { seconds: 15, level: 'story' }).notes[0]) && !packPlan({ id: 'smallbusiness', why: 'x' }, null, { seconds: 15, level: 'story' }).notes.some((n) => /No sale shown/.test(n)))
// FAITH AND CULTURE, AND SALES NAMED FOR A COMPANY'S EVENT (Seb, 2026-12-10: "yes add those")
check('the festivals that follow the moon are looked up through 2030', [DIWALI, HOLI, PASSOVER, ROSH_HASHANAH, RAMADAN].every((t) => [2026, 2027, 2028, 2029, 2030].every((y) => !!t[y])) && DIWALI[2026] === '2026-11-08' && PASSOVER[2027] === '2027-04-22' && RAMADAN[2027].fitr === '2027-03-10')
check('each is found from its own words in its own weeks, accents or not', ([
  ['diwali', 'my diwali outfit this year', '2026-11-01'], ['ramadan', 'what I eat for iftar during ramadan', '2027-02-20'], ['ramadan', 'my eid mubarak outfit', '2027-05-15'],
  ['holi', 'getting ready for holi', '2027-03-18'], ['passover', 'setting the seder table', '2027-04-18'], ['roshhashanah', 'apples and honey for rosh hashanah', '2027-09-28'],
  ['kwanzaa', 'a kwanzaa gift idea', '2026-12-27'], ['dayofthedead', 'my ofrenda for D\u00eda de los Muertos', '2026-10-28'], ['dayofthedead', 'for dia de los muertos', '2026-10-30'],
  ['cincodemayo', 'cinco de mayo snacks', '2027-05-03'], ['dealdays', 'my prime day haul', '2027-07-12'], ['dealdays', 'the best deal days picks', '2027-10-08'], ['singlesday', 'the 11.11 sale is on', '2026-11-10'],
] as const).every(([id, t, d]) => packFor({ choice: 'auto', text: t, today: d, sale: null })?.id === id))
check('a festival twice a year is on in both: Ramadan with Eid al Fitr, and Eid al Adha; Deal Days in July and October', packsInSeason('2027-02-20').includes('ramadan') && packsInSeason('2027-05-15').includes('ramadan') && !packsInSeason('2027-04-10').includes('ramadan') && packsInSeason('2027-07-12').includes('dealdays') && packsInSeason('2027-10-08').includes('dealdays') && !packsInSeason('2027-09-01').includes('dealdays'))
check('Passover, Rosh Hashanah, Ramadan and Eid stay calm: nothing falling, no fireworks', (['passover', 'roshhashanah', 'ramadan', 'kwanzaa'] as const).every((id) => !PACKS[id].fall && !PACKS[id].fireworks))
check('the festival of lights is not taken for Diwali (Hanukkah is called it too)', packFor({ choice: 'auto', text: 'gifts for the festival of lights', today: '2026-11-01', sale: null })?.id !== 'diwali')
check('Day of the Dead over Halloween when it is said', packFor({ choice: 'auto', text: 'my halloween and day of the dead ofrenda', today: '2026-10-28', sale: null })?.id === 'dayofthedead')
check('a company\u2019s event never puts its name on the video: Deal Days shows the offer, not the store', (() => { const f = saleFacts({ words: say('my prime day pick is 30% off with code DEAL30'), today: '2027-07-12' }); const r = packPlan({ id: 'dealdays', why: 'x' }, f, { seconds: 15, hookEnd: 3, ctaFrom: 11, level: 'story' }); return r.titles.length >= 2 && r.titles.every((t) => !/prime|amazon|alibaba/i.test(`${t.text} ${t.sub ?? ''}`)) && !/prime|amazon/i.test(`${PACKS.dealdays.name} ${PACKS.singlesday.name}`) })())
check('new pieces: crescent moons and stars, papel picado, clouds of colour', ['moons', 'picado'].every((k) => KIT.GARLAND_KINDS.includes(k)) && KIT.EDGE_KINDS.includes('powder') && /crescent moons and stars along the top/.test(packPlan({ id: 'ramadan', why: 'x' }, null, { seconds: 15, level: 'story' }).notes[0]) && /papel picado along the top/.test(packPlan({ id: 'dayofthedead', why: 'x' }, null, { seconds: 15, level: 'story' }).notes[0]) && /clouds of colour in the corners/.test(packPlan({ id: 'holi', why: 'x' }, null, { seconds: 15, level: 'story' }).notes[0]))
check('paw prints for pets', KIT.FALL_SHAPES.includes('paw') && packPlan({ id: 'pets', why: 'x' }, null, { seconds: 15, level: 'story' }).season!.fall![0].shape === 'paw')
check('balloons float up on a birthday', (() => { const r = packPlan({ id: 'birthday', why: 'x' }, null, { seconds: 15, level: 'story' }); return r.season!.fall![0].shape === 'balloon' && r.season!.fall![0].dir === 'up' && /balloons on the hook/.test(r.notes[0]) && KIT.FALL_SHAPES.includes('balloon') })())
check('the picker groups every pack once', PACK_GROUPS.flatMap((g) => g.ids).sort().join() === [...PACK_IDS].sort().join())

// ── A SALE: ONLY WHAT IS SAID ──
const offer: Offer = { text: 'Holiday sale: up to 30% off sitewide with code GLOW30', from: null, to: '2026-12-24', where: '' }
const f1 = saleFacts({ words: say('This Christmas gift is 30% off right now with my code below.'), offer, today: '2026-12-09' })!
check('from the brand’s offer: the percent with its UP TO, the code, the end date, the name', f1.percent?.n === '30' && f1.percent.upTo === true && f1.code === 'GLOW30' && f1.ends === 'ENDS DEC 24' && f1.name === 'HOLIDAY SALE' && f1.source === 'both', f1)
check('when it is said: the first words that carry it', f1.saidAt === say('This Christmas gift is 30% off right now with my code below.')[4].start, f1.saidAt)
check('an offer that has ended is not shown, and said', saleFacts({ words: say('so good'), offer: { ...offer, to: '2026-12-01' }, today: '2026-12-09' }) === null)
const f2 = saleFacts({ words: say('it was $49 and now it is $29 in the flash sale'), today: '2026-12-09' })!
check('a price drop from what is said, the higher price as the old one', f2.price?.was === '$49' && f2.price.now === '$29' && f2.name === 'FLASH SALE' && f2.source === 'words', f2)
check('spoken numbers count: twenty five percent off', saleFacts({ words: say('it is twenty five percent off this week'), today: '2026-12-09' })?.percent?.n === '25')
check('the brand’s rules win: no percent off, no prices, a banned word', saleFacts({ words: say('it is 30% off'), rules: { noPercentOff: true }, today: '2026-12-09' }) === null && saleFacts({ words: say('it was $49 now $29 in the sale'), rules: { noPrices: true }, today: '2026-12-09' })?.price === null && saleFacts({ words: say('the big sale is on'), rules: { neverSay: ['sale'] }, today: '2026-12-09' }) === null)
check('what was left out is said', saleFacts({ words: say('it was $49 now $29 in the sale'), rules: { noPrices: true }, today: '2026-12-09' })!.left.some((l) => /no prices/.test(l)))
check('a code needs a code: not "code below"', saleFacts({ words: say('use my code below for a deal'), today: '2026-12-09' })?.code == null && saleFacts({ words: say('use code SPRING15 today'), today: '2026-12-09' })?.code === 'SPRING15')
check('no relative urgency made up: "ends tonight" is not shown, a date is', saleFacts({ words: say('the sale ends tonight'), today: '2026-12-09' })?.ends === null && saleFacts({ words: say('the sale ends December 15'), today: '2026-12-09' })?.ends === 'ENDS DEC 15')
check('nothing about a sale, no facts', saleFacts({ words: say('this is a great deal for your skin'), today: '2026-12-09' }) === null)
check('the brand keeps sale words to the end: they go only at the end', saleFacts({ words: say('it is 30% off'), offer: { text: '30% off', from: null, to: null, where: 'only in the CTA at the end' }, today: '2026-12-09' })!.endOnly === true)

// ── WHERE IT GOES ON ONE VIDEO ──
const faces: FaceSample[] = [{ t: 4, face: [0.55, 0.08, 0.35, 0.25], product: [0.3, 0.45, 0.35, 0.3] }, { t: 18, face: null, product: [0.3, 0.4, 0.4, 0.35] }]
const at = (level: 'clean' | 'story' | 'bold') => packPlan({ id: 'holiday', why: 'the video says “christmas”' }, f1, { seconds: 22, hookEnd: 3, ctaFrom: 17.5, level, faces })
const clean2 = at('clean'), story = at('story'), bold = at('bold')
check('Clean is calm: snow on the hook only, no sparkle, no mid badge', clean2.season!.fall!.length === 1 && clean2.season!.fall![0].to === 3 && !clean2.season!.sparkle && !clean2.titles.some((t) => t.style === 'badge'))
check('Story: snow on the hook and the end, only down the sides between, the middle clear', story.season!.fall!.length === 3 && story.season!.fall![1].area === 'edges' && story.season!.fall![1].from === 3 && story.season!.fall![2].from === 17.5)
check('Bold: lights all through', bold.season!.garland!.length === 1 && bold.season!.garland![0].from === 0 && bold.season!.garland![0].to === 22.5)
check('sparkle goes around the product where the face map sees it held up', story.season!.sparkle!.length === 1 && story.season!.sparkle![0].x === 0.48 && story.season!.sparkle![0].from === 4 && bold.season!.sparkle!.length === 2)
check('no product seen, no sparkle, and nothing says there was', !packPlan({ id: 'holiday', why: 'x' }, null, { seconds: 22, level: 'story' }).season!.sparkle && !/sparkle/.test(packPlan({ id: 'holiday', why: 'x' }, null, { seconds: 22, level: 'story' }).notes.join(' ')))
const badge = story.titles.find((t) => t.style === 'badge')!
check('the sale’s badge when it is said, off the face, its words the facts’ own', !!badge && badge.text === '30%\nOFF' && badge.sub === 'UP TO' && badge.x === 0.23 && badge.from >= 3, badge)
check('the code and the end date at the end, under the lights', story.titles.some((t) => t.style === 'ticket' && t.text === 'GLOW30' && t.from === 17.75 && t.y === 0.23) && story.titles.some((t) => t.style === 'ends' && t.text === 'ENDS DEC 24'))
check('a sale said at the start waits for the hook’s title', packPlan({ id: 'sale', why: 'x' }, saleFacts({ words: say('it is 20% off with code SAVE20'), today: '2026-12-09' }), { seconds: 15, hookEnd: 3, ctaFrom: 11, level: 'story' }).titles.find((t) => t.style === 'badge')!.from === 3)
check('fireworks keep off the face', (() => { const r = packPlan({ id: 'newyear', why: 'x' }, null, { seconds: 15, hookEnd: 3, ctaFrom: 11, level: 'story', faces: [{ t: 11.5, face: [0.15, 0.1, 0.35, 0.25], product: null }] }); return r.season!.bursts![0].x === 0.75 && r.season!.bursts![1].x === 0.72 && packPlan({ id: 'newyear', why: 'x' }, null, { seconds: 15, hookEnd: 3, ctaFrom: 11, level: 'story' }).season!.bursts![0].x === 0.3 })())
check('Valentine’s hearts in the corners sit under the string of hearts', packPlan({ id: 'valentines', why: 'x' }, null, { seconds: 15, level: 'story' }).season!.edge!.every((e) => e.low === true))
check('what went on is said, in order, with why', story.notes[0].startsWith('Holiday look (the video says “christmas”): snow on the hook, down the sides in between and at the end; string lights along the top on the hook and at the end') && /The sale, from the brand’s offer and what is said: the UP TO 30% OFF badge at/.test(story.notes[1]), story.notes)
check('a sale pack with no sale says so', packPlan({ id: 'sale', why: 'chosen for this set' }, null, { seconds: 15, level: 'story' }).notes.some((n) => /No sale shown/.test(n)))

// ── ON THE LOOK KIT'S PLAN ──
const plan = { titles: [{ style: 'highlight', text: 'hi', color: '#ffd400', from: 0, to: 2 }, { style: 'typewriter', text: 'yo', accent: '#ffd400', from: 3, to: 5 }], cta: { variant: 'pill', text: 'GET IT', color: '#ffd400', from: 17, to: 22 }, captions: { style: 'pop', color: '#ffd400', words: [] } }
const dressed = withPack(plan, story, '#ffd400') as { titles: Array<Record<string, unknown>>; cta: { color: string }; captions: { color: string }; season: unknown }
check('the pack’s colours on the captions, the end cue and the titles in the look’s colour', dressed.cta.color === '#d62839' && dressed.captions.color === '#d62839' && dressed.titles[0].color === '#f5c542' && dressed.titles[1].accent === '#d62839' && !!dressed.season)
check('the sale’s pieces join the titles, sixteen at most', dressed.titles.some((t) => t.style === 'ticket') && (withPack({ titles: Array.from({ length: 16 }, (_, i) => ({ style: 'slam', text: `t${i}`, from: i, to: i + 1 })) }, story, null) as { titles: unknown[] }).titles.length === 16)
check('captions always read: karaoke takes a light colour, word box a dark one, in every pack', PACK_IDS.every((id) => { const p = PACKS[id]; return lightness(captionColor('karaoke', p)) >= 0.55 && lightness(captionColor('wordbox', p)) < 0.55 }) && (withPack({ captions: { style: 'karaoke', color: '#ffd400', words: [] } }, packPlan({ id: 'juneteenth', why: 'x' }, null, { seconds: 15, level: 'story' }), '#ffd400') as { captions: { color: string } }).captions.color === PACKS.juneteenth.light, PACK_IDS.filter((id) => lightness(captionColor('karaoke', PACKS[id])) < 0.55 || lightness(captionColor('wordbox', PACKS[id])) >= 0.55))
check('no pack, the plan as it was', withPack(plan, null, '#ffd400') === plan)

// ── THE CHOICE, THE GATE, THE REPORT ──
check('a set keeps its pack choice; Auto is the default and not written', cleanKit({ ...DEFAULT_KIT, pack: 'valentines' }).pack === 'valentines' && cleanKit({ ...DEFAULT_KIT, pack: 'auto' }).pack === undefined && cleanKit({ ...DEFAULT_KIT, pack: 'nope' }).pack === undefined && PACK_CHOICES.includes('off'))
// The team only while video editing is switched off (lib/video-editing).
check('open to Pro and TRYBE MVP Plus, wherever the look kit is; never without it', canUsePreview('event_packs', 'pro') !== VIDEO_EDITING_OFF && packsOpen(lookKitOpen('pro', null), 'pro') !== VIDEO_EDITING_OFF && packsOpen(lookKitOpen('free', 'month'), 'free') !== VIDEO_EDITING_OFF && packsOpen(lookKitOpen('admin', null), 'admin') !== VIDEO_EDITING_OFF && !packsOpen(lookKitOpen('free', null), 'free') && !packsOpen(false, 'pro'))
const kept = keepPack(story)
check('the finished video says what went on, as the server drew it', packSaid(kept, { drawn: true, season: ['fall', 'garland'] }, { season: true }).includes('Holiday look') && /not drawn: MVP’s video server is being updated/.test(packSaid(kept, { drawn: true }, { season: true })) && packSaid(kept, { drawn: false }, { season: true }) === '' && packSaid(null, { drawn: true, season: ['fall'] }, { season: true }) === '')
const RS = read('lib/review-edit-server.ts')
check('each video put together gets its pack: the brand’s offer, its rules, its words, its face map, its look’s boldness', /const packsOpen = packsOpenFor\(kitAllowed, tier\)/.test(RS) && /saleFacts\(\{ words: said, offer, rules: rules \?/.test(RS) && /packPlan\(pick, facts, \{ seconds: all\.seconds, hookEnd: (each\[0\]\?\.seconds \?\? null|hookEndOf\(mine as PartRow\[\], each\)), ctaFrom, level: intensityOf\(intent, choice\.intensity\), faces \}\)/.test(RS) && /const packed = withPack\(looked, pack, mix\?\.color\)/.test(RS))
check('its pieces are on the stills sheet, and the report says what was drawn', /pack \? pack\.titles\.filter\(\(t\) => t\.style !== 'confetti'\)/.test(RS) && /packSaid\(kitNow\.pack, kitNow\.said, \{ season: !!kitNow\.season \}\)/.test(RS))
const L = read('components/labs/StudioLook.tsx')
check('the look picker: Auto, Off or a pack, said in words, the preview wearing it', /id="look-event-pack"/.test(L) && /Auto \(recommended\)/.test(L) && /PACK_GROUPS\.map\(\(g\) => <optgroup key=\{g\.name\} label=\{g\.name\}>/.test(L) && /pack=\{shownPack\}/.test(L) && /The preview shows a sample offer/.test(L))
check('the picker shows it to those let in', /eventPacks: packsOpen\(lookKitOpen\(g\.tier, g\.trybePlan\), g\.tier\)/.test(read('app/api/review-edit/route.ts')) && /setCanPacks\(d\.eventPacks === true\)/.test(read('components/labs/TrybeStudioVideos.tsx')) && /packs=\{canPacks\}/.test(read('components/labs/TrybeStudioVideos.tsx')))
check('the browser preview has the new pieces', read('public/look-kit/kit.js') === read('ingest-service/kit/kit.js'))
check('no dashes in what members read', ![read('lib/event-packs.ts'), L].some((t) => /[–—]|\s-\s[A-Za-z]/.test(t.split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l) && /['"`]/.test(l)).join('\n'))))
check('no year in any pack’s words', PACK_IDS.every((id) => !/\b20\d\d\b/.test(`${PACKS[id].name} ${PACKS[id].says} ${PACKS[id].when}`)))

if (failures.length) { console.error(`event packs: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log(`event packs: ${PACK_IDS.length} packs drawn by the kit and kept by the video server; on only when the video talks about the event in its weeks or a sale; a sale’s words only from the offer or the video; placed off the face, around the product; said as drawn`)
