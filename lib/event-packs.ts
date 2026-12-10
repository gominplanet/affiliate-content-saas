// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EVENT PACKS (Seb, 2026-12-09: "build a holiday pack the best way you know
// how. Then we need to build a sales pack, something that promotes a sale,
// any type of sale, not necessarily holiday. Then we'll do an Valentine's
// Day pack. And then you can start making packs for the biggest events of
// the year"). The pieces are built once in the look kit
// (ingest-service/kit/kit.js: what falls or floats, a garland along the top,
// an edge, sparkle, fireworks, and a sale's badge, sash, code ticket, end
// date and price tag). Each pack here is data: its colours, its pieces and
// when it fits. MVP then dresses every video by itself, differently: around
// its own hook and call to action, the product where it is held up, the face
// kept clear, as bold as the video's look (Clean, Story, Bold).
//
// WHEN A PACK GOES ON (Auto, the default): only when the video talks about
// the event in that event's weeks (its words or the brand's offer say
// "Christmas", "gift", "Valentine's"...), or about a sale. The date alone
// never adds one: brands run a creator's video as an ad for weeks, and a
// Christmas frame on an ad in January works against it. A member can choose
// a pack for a set, or turn packs off.
//
// A SALE'S WORDS ARE NEVER MADE UP: a percent, a code, a price or an end
// date shows only when the brand's offer or the video's own words say it,
// the way they say it ("UP TO" kept), never one the brand's rules forbid,
// and never once the brand's offer has ended.
//
// Pure, so it is tested (scripts/test-event-packs.ts).

import { boxDuring, type Box, type FaceSample } from './face-map'
import { canUsePreview, previewOpenToPro } from './labs-preview'

export const PACK_IDS = ['holiday', 'sale', 'valentines', 'newyear', 'lunar', 'stpatricks', 'easter', 'mothersday', 'graduation', 'fathersday', 'july4', 'summer', 'backtoschool', 'halloween', 'thanksgiving', 'blackfriday',
  'birthday', 'gameday', 'mardigras', 'presidentsday', 'springbreak', 'spring', 'earthday', 'teacherweek', 'christmasjuly', 'laborday', 'grandparentsday', 'fall', 'winter', 'boxingday',
  'travel', 'wedding', 'baby', 'pets', 'outdoors', 'selfcare',
  'pride', 'juneteenth', 'blackhistory', 'womenshistory', 'womensday', 'memorialday', 'veteransday', 'mothersdaysale', 'smallbusiness', 'weddingseason', 'dogday', 'catday', 'fitness', 'newyearfitness', 'canadaday',
  'diwali', 'ramadan', 'holi', 'passover', 'roshhashanah', 'kwanzaa', 'dayofthedead', 'cincodemayo', 'dealdays', 'singlesday'] as const
export type PackId = typeof PACK_IDS[number]
export const PACK_CHOICES = ['auto', 'off', ...PACK_IDS] as const
export type PackChoice = typeof PACK_CHOICES[number]
export type PackLevel = 'clean' | 'story' | 'bold'

type FallShape = 'snow' | 'heart' | 'petal' | 'leaf' | 'shamrock' | 'star' | 'twinkle' | 'confetti' | 'bat' | 'blossom' | 'bubble' | 'balloon' | 'paw' | 'bolt'
type GarlandKind = 'bulbs' | 'bunting' | 'hearts' | 'lanterns' | 'moons' | 'picado'
type EdgeKind = 'stripe' | 'glow' | 'ribbon' | 'dash' | 'notebook' | 'web' | 'blooms' | 'frost' | 'powder'

/** A pack: its look and when Auto uses it. */
export interface PackDef {
  name: string
  /** What it puts on a video, in a member's words. */
  says: string
  /** When Auto puts it on, in a member's words. */
  when: string
  palette: string[]
  /** The captions', the end cue's and the titles' colour while the pack is on. */
  accent: string
  /** For a highlighter title: a colour dark text reads on. */
  light: string
  /** The sale pieces' colour, when the pack carries a sale. */
  saleColor: string
  /** Its weeks in a year (more than one span for a festival twice a year), or null for any time. */
  window: ((y: number) => [string, string] | Array<[string, string]> | null) | null
  /** What said makes it fit (on the words made plain: lower case, no apostrophes). */
  cues: RegExp | null
  priority: number
  fall?: { shape: FallShape; colors: string[]; dir?: 'up'; size?: number }
  garland?: { kind: GarlandKind; colors: string[] }
  edge?: { hook?: EdgeKind; end?: EdgeKind; colors: string[]; shape?: 'heart' }
  sparkle?: string[]
  fireworks?: string[]
  /** A sale is what it is about (its sale pieces show even at Clean). */
  saleFirst?: boolean
  /** What falls is called when not the usual (Canada Day's leaves are maple leaves). */
  fallWord?: string
  /** What its edges are called when not the usual (Travel's red and blue stripes are an airmail border). */
  edgeNames?: Partial<Record<EdgeKind, string>>
  /** The same pack in other colours when something else is said (Hanukkah in the holiday pack). */
  variants?: Array<{ name: string; cue: RegExp; palette: string[]; accent: string; light: string; garland?: string[]; sparkle?: string[]; edgeColors?: string[]; edge?: { hook?: EdgeKind; end?: EdgeKind } }>
}

// ── DAYS ──
const pad = (n: number) => String(n).padStart(2, '0')
export const isoDay = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + n * 864e5).toISOString().slice(0, 10)
}
/** The nth weekday (0 Sunday) of a month. */
export function nthWeekday(y: number, m: number, wd: number, n: number): string {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  return isoDay(y, m, 1 + ((wd - first + 7) % 7) + 7 * (n - 1))
}
/** Easter Sunday (the Gregorian computus). */
export function easterDay(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1
  return isoDay(y, month, day)
}
export const thanksgivingDay = (y: number) => nthWeekday(y, 11, 4, 4)
/** The big American football final: the second Sunday of February. */
export const gameDay = (y: number) => nthWeekday(y, 2, 0, 2)
export const presidentsDay = (y: number) => nthWeekday(y, 2, 1, 3)
export const laborDay = (y: number) => nthWeekday(y, 9, 1, 1)
/** Mardi Gras (Fat Tuesday): 47 days before Easter. */
export const mardiGras = (y: number) => addDays(easterDay(y), -47)
/** Grandparents Day: the first Sunday after Labor Day. */
export const grandparentsDay = (y: number) => addDays(laborDay(y), 6)
/** Teacher Appreciation Week: the first full week of May, from its Monday. */
export const teacherWeek = (y: number) => nthWeekday(y, 5, 1, 1)
/** Memorial Day: the last Monday of May. */
export function memorialDay(y: number): string {
  const last = new Date(Date.UTC(y, 5, 0)).getUTCDate(), wd = new Date(Date.UTC(y, 4, last)).getUTCDay()
  return isoDay(y, 5, last - ((wd - 1 + 7) % 7))
}
/** Small Business Saturday: the Saturday after Thanksgiving. */
export const smallBusinessSaturday = (y: number) => addDays(thanksgivingDay(y), 2)
export const mothersDay = (y: number) => nthWeekday(y, 5, 0, 2)
export const fathersDay = (y: number) => nthWeekday(y, 6, 0, 3)
/** Lunar New Year's day (it follows the moon, so it is looked up). */
export const LUNAR_NEW_YEAR: Record<number, string> = { 2026: '2026-02-17', 2027: '2027-02-06', 2028: '2028-01-26', 2029: '2029-02-13', 2030: '2030-02-03', 2031: '2031-01-23', 2032: '2032-02-11', 2033: '2033-01-31' }
// FESTIVALS THAT FOLLOW THE MOON, LOOKED UP (through 2030; a later year goes on only when chosen for a set,
// until its dates are added). Ramadan and the Eids can move a day with the moon sighting: the weeks around
// them are wide enough to hold it.
export const DIWALI: Record<number, string> = { 2025: '2025-10-20', 2026: '2026-11-08', 2027: '2027-10-29', 2028: '2028-10-17', 2029: '2029-11-05', 2030: '2030-10-26' }
export const HOLI: Record<number, string> = { 2026: '2026-03-04', 2027: '2027-03-22', 2028: '2028-03-11', 2029: '2029-03-01', 2030: '2030-03-20' }
/** Passover's first day (it begins the evening before). */
export const PASSOVER: Record<number, string> = { 2026: '2026-04-02', 2027: '2027-04-22', 2028: '2028-04-11', 2029: '2029-03-31', 2030: '2030-04-18' }
/** Rosh Hashanah's first day (it begins the evening before). */
export const ROSH_HASHANAH: Record<number, string> = { 2026: '2026-09-12', 2027: '2027-10-02', 2028: '2028-09-21', 2029: '2029-09-10', 2030: '2030-09-28' }
/** Ramadan's first day, Eid al Fitr and Eid al Adha. */
export const RAMADAN: Record<number, { start: string; fitr: string; adha: string }> = {
  2026: { start: '2026-02-18', fitr: '2026-03-20', adha: '2026-05-27' }, 2027: { start: '2027-02-08', fitr: '2027-03-10', adha: '2027-05-16' },
  2028: { start: '2028-01-28', fitr: '2028-02-27', adha: '2028-05-05' }, 2029: { start: '2029-01-16', fitr: '2029-02-15', adha: '2029-04-24' },
  2030: { start: '2030-01-06', fitr: '2030-02-05', adha: '2030-04-13' },
}

/** Today where most members are (New York), as YYYY-MM-DD. */
export function todayUS(now = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
}

// ── THE PACKS ──
export const PACKS: Record<PackId, PackDef> = {
  holiday: {
    name: 'Holiday', says: 'Snow, string lights along the top, frosted corners and a candy stripe, gold sparkle around the product',
    when: 'From November 1 to December 31, when the video talks about Christmas, the holidays or a gift',
    palette: ['#d62839', '#1f9d55', '#f5c542', '#ffffff'], accent: '#d62839', light: '#f5c542', saleColor: '#d62839',
    window: (y) => [isoDay(y, 11, 1), isoDay(y, 12, 31)],
    cues: /\b(christmas|xmas|holidays?|holiday season|santa|stockings?|stocking stuffers?|gifts?|gifting|presents|festive|hanukkah|chanukah|secret santa|white elephant|ornaments?|advent|merry)\b/,
    priority: 60,
    fall: { shape: 'snow', colors: ['#ffffff'] },
    garland: { kind: 'bulbs', colors: ['#e63946', '#f5c542', '#2a9d8f', '#3a86ff', '#ff8fab'] },
    edge: { hook: 'frost', end: 'stripe', colors: ['#d62839', '#ffffff', '#f5c542'] },
    sparkle: ['#fff3c4', '#ffffff'],
    variants: [{ name: 'Hanukkah', cue: /\b(hanukkah|chanukah|menorah|dreidel)\b/, palette: ['#1d4ed8', '#c0c7d1', '#ffffff'], accent: '#1d4ed8', light: '#bfdbfe', garland: ['#3b82f6', '#ffffff', '#c0c7d1'], sparkle: ['#e0ecff', '#ffffff'], edgeColors: ['#1d4ed8', '#ffffff', '#c0c7d1'], edge: { hook: 'frost', end: 'frost' } }],
  },
  sale: {
    name: 'Sale', says: 'The offer on a starburst badge when it is said, the code on a coupon and the end date at the end, a coupon edge',
    when: 'Any time the video or the brand’s offer gives a sale: a percent off, a code, a price drop or the word sale',
    palette: ['#e11d48', '#ffd400', '#ffffff', '#141414'], accent: '#e11d48', light: '#ffd400', saleColor: '#ffd400',
    window: null, cues: null, priority: 10, saleFirst: true,
    edge: { end: 'dash', colors: ['#ffd400'] },
    sparkle: ['#fff3c4', '#ffffff'],
  },
  valentines: {
    name: 'Valentine’s Day', says: 'Hearts floating up, a string of hearts along the top, hearts in the corners, pink sparkle',
    when: 'From January 20 to February 14, when the video talks about Valentine’s, Galentine’s, date night or a gift for a partner',
    palette: ['#ff4f8b', '#e11d48', '#ffc2d6', '#ffffff'], accent: '#ff4f8b', light: '#ffc2d6', saleColor: '#e11d48',
    window: (y) => [isoDay(y, 1, 20), isoDay(y, 2, 14)],
    cues: /\b(valentines?|valentines day|galentines?|vday|date night|romantic|(gifts?|presents?) for (him|her|your (boyfriend|girlfriend|husband|wife|partner))|for (your|my) (boyfriend|girlfriend|husband|wife|partner|valentine))\b/,
    priority: 85,
    fall: { shape: 'heart', colors: ['#ff4f8b', '#e11d48', '#ffc2d6'], dir: 'up' },
    garland: { kind: 'hearts', colors: ['#ff4f8b', '#e11d48', '#ffffff', '#ffc2d6'] },
    edge: { hook: 'blooms', end: 'blooms', shape: 'heart', colors: ['#ff4f8b', '#e11d48', '#ffc2d6'] },
    sparkle: ['#ffe0ec', '#ffffff'],
  },
  newyear: {
    name: 'New Year', says: 'Gold and silver confetti, fireworks, gold string lights, a gold glow',
    when: 'From December 26 to January 15, when the video talks about the new year, New Year’s Eve or resolutions',
    palette: ['#f5c542', '#d9dde3', '#ff2e63', '#141414'], accent: '#f5c542', light: '#f5c542', saleColor: '#f5c542',
    window: (y) => [isoDay(y, 12, 26), isoDay(y + 1, 1, 15)],
    cues: /\b(new years?|new years eve|nye|resolutions?|new year new me|fresh start|countdown to midnight)\b/,
    priority: 90,
    fall: { shape: 'confetti', colors: ['#f5c542', '#d9dde3', '#ff2e63', '#ffffff'] },
    garland: { kind: 'bulbs', colors: ['#f5c542', '#fff3c4'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#f5c542'] },
    sparkle: ['#fff3c4', '#ffffff'], fireworks: ['#f5c542', '#d9dde3', '#ff2e63', '#ffffff'],
  },
  lunar: {
    name: 'Lunar New Year', says: 'Red lanterns along the top, plum blossom drifting down, gold sparkle and fireworks',
    when: 'In the two weeks before Lunar New Year and ten days after, when the video talks about it',
    palette: ['#d7262e', '#f5c542', '#8b0d14', '#ffb3c7'], accent: '#d7262e', light: '#f5c542', saleColor: '#f5c542',
    window: (y) => (LUNAR_NEW_YEAR[y] ? [addDays(LUNAR_NEW_YEAR[y], -14), addDays(LUNAR_NEW_YEAR[y], 10)] : null),
    cues: /\b(lunar new year|chinese new year|year of the (rat|ox|tiger|rabbit|dragon|snake|horse|goat|monkey|rooster|dog|pig)|red envelopes?|tet)\b/,
    priority: 88,
    fall: { shape: 'blossom', colors: ['#ffb3c7', '#ffffff', '#ff8fab'] },
    garland: { kind: 'lanterns', colors: ['#d7262e', '#c1121f'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#d7262e'] },
    sparkle: ['#fff3c4'], fireworks: ['#f5c542', '#d7262e', '#ffffff'],
  },
  stpatricks: {
    name: 'St. Patrick’s Day', says: 'Shamrocks drifting down, green and gold bunting, a green glow, gold sparkle',
    when: 'From March 1 to March 17, when the video talks about St. Patrick’s Day or luck',
    palette: ['#16a34a', '#f5c542', '#ffffff', '#065f46'], accent: '#16a34a', light: '#bbf7d0', saleColor: '#f5c542',
    window: (y) => [isoDay(y, 3, 1), isoDay(y, 3, 17)],
    cues: /\b(st patricks?|saint patricks?|st pattys?|st paddys?|shamrocks?|luck of the irish|pot of gold)\b/,
    priority: 80,
    fall: { shape: 'shamrock', colors: ['#16a34a', '#22c55e', '#065f46'] },
    garland: { kind: 'bunting', colors: ['#16a34a', '#ffffff', '#f5c542'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#16a34a'] },
    sparkle: ['#fff3c4'],
  },
  easter: {
    name: 'Easter', says: 'Pastel petals, pastel bunting, flowers in the corners, soft sparkle',
    when: 'In the three weeks before Easter, when the video talks about Easter, an egg hunt or an Easter basket',
    palette: ['#a7d8f0', '#ffd6e7', '#fff3b0', '#c8f0c8', '#d9c6f2'], accent: '#8b5cf6', light: '#fff3b0', saleColor: '#ffd6e7',
    window: (y) => [addDays(easterDay(y), -21), easterDay(y)],
    cues: /\b(easter|easter (eggs?|baskets?|bunny|sunday)|egg hunt)\b/,
    priority: 80,
    fall: { shape: 'petal', colors: ['#ffd6e7', '#fff3b0', '#c8f0c8', '#d9c6f2', '#a7d8f0'] },
    garland: { kind: 'bunting', colors: ['#a7d8f0', '#ffd6e7', '#fff3b0', '#c8f0c8', '#d9c6f2'] },
    edge: { hook: 'blooms', end: 'blooms', colors: ['#ffd6e7', '#d9c6f2', '#fff3b0'] },
    sparkle: ['#ffffff'],
  },
  mothersday: {
    name: 'Mother’s Day', says: 'Pink petals drifting down, flowers in the corners, soft sparkle around the product',
    when: 'In the three weeks before Mother’s Day, when the video talks about Mother’s Day or a gift for mom',
    palette: ['#ff8fab', '#ffd6e0', '#c084fc', '#ffffff'], accent: '#ec4899', light: '#ffd6e0', saleColor: '#ff8fab',
    window: (y) => [addDays(mothersDay(y), -21), mothersDay(y)],
    cues: /\b(mothers day|for (your|my) (mom|mum|mother)|for mom|(gifts?|presents?) for (mom|mum|your mom|my mom|mothers?)|moms? (will|would) love)\b/,
    priority: 84,
    fall: { shape: 'petal', colors: ['#ff8fab', '#ffd6e0', '#ffffff'] },
    edge: { hook: 'blooms', end: 'blooms', colors: ['#ff8fab', '#c084fc', '#ffd6e0'] },
    sparkle: ['#ffe0ec', '#ffffff'],
  },
  graduation: {
    name: 'Graduation', says: 'Navy and gold confetti, bunting, fireworks at the end, gold sparkle',
    when: 'From May 1 to June 25, when the video talks about graduation or a grad gift',
    palette: ['#1e3a8a', '#f5c542', '#ffffff'], accent: '#1e3a8a', light: '#f5c542', saleColor: '#f5c542',
    window: (y) => [isoDay(y, 5, 1), isoDay(y, 6, 25)],
    cues: /\b(graduation|graduates?|graduating|grads?|grad (gifts?|party)|class of|diploma|commencement)\b/,
    priority: 70,
    fall: { shape: 'confetti', colors: ['#1e3a8a', '#f5c542', '#ffffff'] },
    garland: { kind: 'bunting', colors: ['#1e3a8a', '#f5c542', '#ffffff'] },
    sparkle: ['#fff3c4'], fireworks: ['#f5c542', '#ffffff', '#3b82f6'],
  },
  fathersday: {
    name: 'Father’s Day', says: 'Navy and tan bunting along the top, a navy glow at the edges',
    when: 'In the three weeks before Father’s Day, when the video talks about Father’s Day or a gift for dad',
    palette: ['#1e3a5f', '#c8a165', '#3b82f6', '#ffffff'], accent: '#1e3a5f', light: '#c8a165', saleColor: '#c8a165',
    window: (y) => [addDays(fathersDay(y), -21), fathersDay(y)],
    cues: /\b(fathers day|for (your|my) (dad|father)|for dad|(gifts?|presents?) for (dad|your dad|my dad|fathers?)|dads? (will|would) love)\b/,
    priority: 84,
    garland: { kind: 'bunting', colors: ['#1e3a5f', '#c8a165', '#3b82f6', '#ffffff'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#1e3a5f'] },
  },
  july4: {
    name: 'Fourth of July', says: 'Red, white and blue stars and bunting, fireworks',
    when: 'From June 24 to July 5, when the video talks about the Fourth of July, fireworks or a cookout',
    palette: ['#d62839', '#ffffff', '#1d4ed8'], accent: '#1d4ed8', light: '#bfdbfe', saleColor: '#d62839',
    window: (y) => [isoDay(y, 6, 24), isoDay(y, 7, 5)],
    cues: /\b(4th of july|fourth of july|july (4th|fourth|4)|independence day|fireworks|red white and blue|cookout)\b/,
    priority: 72,
    fall: { shape: 'star', colors: ['#d62839', '#ffffff', '#1d4ed8'], size: 0.8 },
    garland: { kind: 'bunting', colors: ['#d62839', '#ffffff', '#1d4ed8'] },
    fireworks: ['#d62839', '#ffffff', '#3b82f6'],
  },
  summer: {
    name: 'Summer', says: 'Bubbles floating up, bright bunting, a warm sun glow at the edges',
    when: 'From June 1 to August 31, when the video talks about summer, the beach, the pool or a vacation',
    palette: ['#ffb703', '#fb8500', '#219ebc', '#8ecae6'], accent: '#fb8500', light: '#ffe08a', saleColor: '#ffb703',
    window: (y) => [isoDay(y, 6, 1), isoDay(y, 8, 31)],
    cues: /\b(summer|summertime|beach|poolside|pool day|vacation|sunscreen|heat wave|road trip)\b/,
    priority: 40,
    fall: { shape: 'bubble', colors: ['#ffffff'], dir: 'up' },
    garland: { kind: 'bunting', colors: ['#ffb703', '#fb8500', '#219ebc', '#8ecae6'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#ffb703'] },
  },
  backtoschool: {
    name: 'Back to School', says: 'A notebook’s spiral down the side, primary colour bunting',
    when: 'From July 15 to September 15, when the video talks about school, college, a dorm or a teacher',
    palette: ['#f94144', '#f9c74f', '#43aa8b', '#277da1'], accent: '#277da1', light: '#f9c74f', saleColor: '#f94144',
    window: (y) => [isoDay(y, 7, 15), isoDay(y, 9, 15)],
    cues: /\b(back to school|school year|first day of school|dorm|dorm room|college|classroom|teachers?|backpacks?|lunch ?box(es)?|school supplies)\b/,
    priority: 65,
    garland: { kind: 'bunting', colors: ['#f94144', '#f9c74f', '#43aa8b', '#277da1'] },
    edge: { hook: 'notebook', end: 'notebook', colors: ['#f94144'] },
  },
  halloween: {
    name: 'Halloween', says: 'Bats fluttering down, cobwebs in the corners with a spider, orange and purple bunting',
    when: 'In October, when the video talks about Halloween, a costume, a pumpkin or spooky season',
    palette: ['#ff7518', '#7b2ff7', '#a3e635', '#141414'], accent: '#ff7518', light: '#ffb070', saleColor: '#ff7518',
    window: (y) => [isoDay(y, 10, 1), isoDay(y, 10, 31)],
    cues: /\b(halloween|spooky|spooky season|costumes?|trick or treat(ing)?|pumpkins?|witch(es|y)?|ghosts?|haunted)\b/,
    priority: 75,
    fall: { shape: 'bat', colors: ['#1a1220', '#2b1a3a'] },
    garland: { kind: 'bunting', colors: ['#ff7518', '#141414', '#7b2ff7'] },
    edge: { hook: 'web', end: 'web', colors: ['#ffffff'] },
  },
  thanksgiving: {
    name: 'Thanksgiving', says: 'Autumn leaves drifting down, harvest bunting, a warm amber glow',
    when: 'From November 1 to Thanksgiving Day, when the video talks about Thanksgiving, Friendsgiving or being thankful',
    palette: ['#c2410c', '#b45309', '#7c2d12', '#f59e0b'], accent: '#c2410c', light: '#fcd34d', saleColor: '#f59e0b',
    window: (y) => [isoDay(y, 11, 1), thanksgivingDay(y)],
    cues: /\b(thanksgiving|friendsgiving|thankful|grateful|turkey day|feast)\b/,
    priority: 72,
    fall: { shape: 'leaf', colors: ['#c2410c', '#b45309', '#f59e0b', '#7c2d12'] },
    garland: { kind: 'bunting', colors: ['#c2410c', '#f59e0b', '#7c2d12', '#b45309'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#f59e0b'] },
  },
  blackfriday: {
    name: 'Black Friday', says: 'Black and gold: the offer on a gold badge when it is said, the code and end date at the end, gold sparkle, a gold coupon edge',
    when: 'From ten days before Thanksgiving to the day after Cyber Monday, when the video talks about Black Friday or Cyber Monday',
    palette: ['#141414', '#f5c542', '#ffffff', '#e11d48'], accent: '#f5c542', light: '#f5c542', saleColor: '#f5c542',
    window: (y) => [addDays(thanksgivingDay(y), -10), addDays(thanksgivingDay(y), 5)],
    cues: /\b(black friday|cyber monday|cyber week|bfcm|doorbusters?)\b/,
    priority: 100, saleFirst: true,
    edge: { hook: 'glow', end: 'dash', colors: ['#f5c542'] },
    sparkle: ['#fff3c4', '#f5c542'],
  },
  // MORE OF THE YEAR (Seb, 2026-12-10: "Start creating more packs with any type of event that happens annually").
  birthday: {
    name: 'Birthday', says: 'Balloons floating up, bright bunting, sparkle around the product',
    when: 'Any time of year, when the video talks about a birthday, a birthday gift or a party',
    palette: ['#ff4f8b', '#ffd400', '#3bc9ff', '#7b2ff7', '#2fbf62'], accent: '#7b2ff7', light: '#ffd400', saleColor: '#ffd400',
    window: null,
    cues: /\b(birthday|birthdays|bday|birthday (gift|present|party|girl|boy)s?|happy birthday)\b/,
    priority: 78,
    fall: { shape: 'balloon', colors: ['#ff4f8b', '#ffd400', '#3bc9ff', '#7b2ff7', '#2fbf62'], dir: 'up' },
    garland: { kind: 'bunting', colors: ['#ff4f8b', '#ffd400', '#3bc9ff', '#7b2ff7', '#2fbf62'] },
    sparkle: ['#fff3c4', '#ffffff'],
  },
  gameday: {
    name: 'Game Day', says: 'Green and white confetti, field green bunting, a turf green glow, fireworks at the end',
    when: 'In the two weeks before the big February football final, when the video talks about it, game day or a watch party',
    palette: ['#15803d', '#ffffff', '#7c4a1e', '#facc15'], accent: '#15803d', light: '#bbf7d0', saleColor: '#facc15',
    window: (y) => [addDays(gameDay(y), -14), gameDay(y)],
    cues: /\b(super bowl|superbowl|game day|gameday|big game|watch party|football party|tailgate|tailgating)\b/,
    priority: 86,
    fall: { shape: 'confetti', colors: ['#15803d', '#ffffff', '#facc15'] },
    garland: { kind: 'bunting', colors: ['#15803d', '#ffffff', '#7c4a1e'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#15803d'] },
    fireworks: ['#ffffff', '#facc15', '#22c55e'],
  },
  mardigras: {
    name: 'Mardi Gras', says: 'Purple, green and gold confetti and bunting, gold sparkle',
    when: 'In the two weeks before Fat Tuesday, when the video talks about Mardi Gras, Fat Tuesday or king cake',
    palette: ['#6d28d9', '#16a34a', '#f5c542'], accent: '#6d28d9', light: '#f5c542', saleColor: '#f5c542',
    window: (y) => [addDays(mardiGras(y), -14), mardiGras(y)],
    cues: /\b(mardi gras|fat tuesday|king cake|carnival season)\b/,
    priority: 80,
    fall: { shape: 'confetti', colors: ['#6d28d9', '#16a34a', '#f5c542'] },
    garland: { kind: 'bunting', colors: ['#6d28d9', '#16a34a', '#f5c542'] },
    sparkle: ['#fff3c4'],
  },
  presidentsday: {
    name: 'Presidents\u2019 Day', says: 'Red, white and blue bunting and stars, the sale on a badge when it is said',
    when: 'In the week before Presidents\u2019 Day, when the video talks about it or its sale',
    palette: ['#b91c1c', '#ffffff', '#1e3a8a'], accent: '#1e3a8a', light: '#bfdbfe', saleColor: '#b91c1c',
    window: (y) => [addDays(presidentsDay(y), -7), presidentsDay(y)],
    cues: /\b(presidents day|presidents weekend)\b/,
    priority: 70, saleFirst: true,
    fall: { shape: 'star', colors: ['#b91c1c', '#ffffff', '#1e3a8a'], size: 0.8 },
    garland: { kind: 'bunting', colors: ['#b91c1c', '#ffffff', '#1e3a8a'] },
  },
  springbreak: {
    name: 'Spring Break', says: 'Bubbles floating up, bright bunting, a sunny glow at the edges',
    when: 'From March 1 to April 15, when the video talks about spring break',
    palette: ['#06b6d4', '#facc15', '#f97316', '#ec4899'], accent: '#0891b2', light: '#fde68a', saleColor: '#f97316',
    window: (y) => [isoDay(y, 3, 1), isoDay(y, 4, 15)],
    cues: /\b(spring break|springbreak)\b/,
    priority: 55,
    fall: { shape: 'bubble', colors: ['#ffffff'], dir: 'up' },
    garland: { kind: 'bunting', colors: ['#06b6d4', '#facc15', '#f97316', '#ec4899'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#facc15'] },
  },
  spring: {
    name: 'Spring', says: 'Blossom drifting down, flowers in the corners, pastel bunting',
    when: 'From March 20 to May 31, when the video talks about spring, spring cleaning or a spring refresh',
    palette: ['#f9a8d4', '#a7f3d0', '#fde68a', '#c4b5fd'], accent: '#db2777', light: '#fde68a', saleColor: '#f9a8d4',
    window: (y) => [isoDay(y, 3, 20), isoDay(y, 5, 31)],
    cues: /\b(springtime|spring cleaning|this spring|spring (vibes|favorites?|refresh|essentials?|must haves?|is here|has sprung))\b/,
    priority: 35,
    fall: { shape: 'blossom', colors: ['#f9a8d4', '#ffffff', '#fbcfe8'] },
    garland: { kind: 'bunting', colors: ['#f9a8d4', '#a7f3d0', '#fde68a', '#c4b5fd'] },
    edge: { hook: 'blooms', end: 'blooms', colors: ['#f9a8d4', '#c4b5fd', '#fde68a'] },
  },
  earthday: {
    name: 'Earth Day', says: 'Green leaves drifting down, flowers in the corners, a green glow',
    when: 'From April 8 to April 22, when the video talks about Earth Day, zero waste or eco friendly swaps',
    palette: ['#16a34a', '#0ea5e9', '#84cc16', '#ffffff'], accent: '#15803d', light: '#bbf7d0', saleColor: '#16a34a',
    window: (y) => [isoDay(y, 4, 8), isoDay(y, 4, 22)],
    cues: /\b(earth day|zero waste|plastic free|eco friendly|sustainable swaps?|reusable)\b/,
    priority: 68,
    fall: { shape: 'leaf', colors: ['#16a34a', '#22c55e', '#84cc16'] },
    edge: { hook: 'blooms', end: 'glow', colors: ['#16a34a', '#0ea5e9', '#84cc16'] },
  },
  teacherweek: {
    name: 'Teacher Appreciation', says: 'Gold stars drifting down, a notebook spiral down the side, primary colour bunting',
    when: 'In the ten days before and during Teacher Appreciation Week in May, when the video talks about a gift for a teacher',
    palette: ['#f94144', '#f9c74f', '#43aa8b', '#277da1'], accent: '#277da1', light: '#f9c74f', saleColor: '#f94144',
    window: (y) => [addDays(teacherWeek(y), -10), addDays(teacherWeek(y), 4)],
    cues: /\b(teacher appreciation|teacher gifts?|gifts? for (a |your |my )?teachers?|for (your|my) (kids |childs )?teachers?|thank you teacher)\b/,
    priority: 82,
    fall: { shape: 'star', colors: ['#f9c74f', '#facc15'], size: 0.9 },
    garland: { kind: 'bunting', colors: ['#f94144', '#f9c74f', '#43aa8b', '#277da1'] },
    edge: { hook: 'notebook', end: 'notebook', colors: ['#f94144'] },
  },
  christmasjuly: {
    name: 'Christmas in July', says: 'Snow in summer, string lights along the top, a candy stripe at the end',
    when: 'From July 10 to July 31, when the video talks about Christmas in July',
    palette: ['#d62839', '#1f9d55', '#f5c542', '#ffffff'], accent: '#d62839', light: '#f5c542', saleColor: '#d62839',
    window: (y) => [isoDay(y, 7, 10), isoDay(y, 7, 31)],
    cues: /\b(christmas in july)\b/,
    priority: 87,
    fall: { shape: 'snow', colors: ['#ffffff'] },
    garland: { kind: 'bulbs', colors: ['#e63946', '#f5c542', '#2a9d8f', '#3a86ff'] },
    edge: { end: 'stripe', colors: ['#d62839', '#ffffff', '#f5c542'] },
    sparkle: ['#fff3c4', '#ffffff'],
  },
  laborday: {
    name: 'Labor Day', says: 'Red, white and blue bunting, a warm end of summer glow, the sale on a badge when it is said',
    when: 'In the ten days before Labor Day, when the video talks about Labor Day or its sale',
    palette: ['#b91c1c', '#ffffff', '#1d4ed8', '#f59e0b'], accent: '#1d4ed8', light: '#fde68a', saleColor: '#b91c1c',
    window: (y) => [addDays(laborDay(y), -10), laborDay(y)],
    cues: /\b(labor day|labour day|labor day weekend)\b/,
    priority: 70, saleFirst: true,
    garland: { kind: 'bunting', colors: ['#b91c1c', '#ffffff', '#1d4ed8'] },
    edge: { hook: 'glow', end: 'dash', colors: ['#f59e0b'] },
  },
  grandparentsday: {
    name: 'Grandparents Day', says: 'Flowers in the corners, a warm glow, soft sparkle around the product',
    when: 'In the two weeks before Grandparents Day in September, when the video talks about a gift for a grandparent',
    palette: ['#f59e0b', '#f472b6', '#a78bfa', '#ffffff'], accent: '#b45309', light: '#fde68a', saleColor: '#f59e0b',
    window: (y) => [addDays(grandparentsDay(y), -14), grandparentsDay(y)],
    cues: /\b(grandparents day|for (your|my) (grandma|grandpa|grandmother|grandfather|nana|papa|grandparents)|(gifts?|presents?) for (grandma|grandpa|grandparents))\b/,
    priority: 80,
    edge: { hook: 'blooms', end: 'glow', colors: ['#f472b6', '#a78bfa', '#f59e0b'] },
    sparkle: ['#fff3c4', '#ffffff'],
  },
  fall: {
    name: 'Fall', says: 'Autumn leaves drifting down, a warm amber glow at the edges',
    when: 'From September 22 to November 25, when the video talks about fall, autumn, sweater weather or pumpkin spice',
    palette: ['#ea580c', '#b45309', '#a16207', '#7c2d12'], accent: '#c2410c', light: '#fcd34d', saleColor: '#ea580c',
    window: (y) => [isoDay(y, 9, 22), isoDay(y, 11, 25)],
    cues: /\b(autumn|this fall|fall (vibes|favorites?|essentials?|season|must haves?|staples?|refresh)|sweater weather|pumpkin spice|cozy season)\b/,
    priority: 35,
    fall: { shape: 'leaf', colors: ['#ea580c', '#b45309', '#f59e0b', '#7c2d12'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#f59e0b'] },
  },
  winter: {
    name: 'Winter', says: 'Snow, frosted corners, icy sparkle, and no Christmas: for winter care and cold weather',
    when: 'From December 1 to March 10, when the video talks about winter, cold weather or a snow day',
    palette: ['#93c5fd', '#e0f2fe', '#ffffff', '#1e3a8a'], accent: '#2563eb', light: '#bfdbfe', saleColor: '#2563eb',
    window: (y) => [isoDay(y, 12, 1), isoDay(y + 1, 3, 10)],
    cues: /\b(this winter|winter (skin|skincare|essentials?|favorites?|vibes|must haves?|care|coat|staples?)|wintertime|cold weather|snow day|freezing (outside|cold)|dry winter)\b/,
    priority: 30,
    fall: { shape: 'snow', colors: ['#ffffff'] },
    edge: { hook: 'frost', end: 'frost', colors: ['#bfdbfe'] },
    sparkle: ['#e0f2fe', '#ffffff'],
  },
  boxingday: {
    name: 'Boxing Day', says: 'A gift ribbon and bow, gold sparkle, the sale on a badge when it is said, a coupon edge at the end',
    when: 'From December 20 to December 31, when the video talks about Boxing Day',
    palette: ['#b91c1c', '#f5c542', '#ffffff', '#141414'], accent: '#b91c1c', light: '#f5c542', saleColor: '#f5c542',
    window: (y) => [isoDay(y, 12, 20), isoDay(y, 12, 31)],
    cues: /\b(boxing day|boxing week)\b/,
    priority: 95, saleFirst: true,
    edge: { hook: 'ribbon', end: 'dash', colors: ['#b91c1c'] },
    sparkle: ['#fff3c4', '#f5c542'],
  },
  // THEMES ANY TIME OF YEAR (Seb, 2026-12-10: "seasons like spring and summer and vacation and travel, back to
  // school, all these things are themes that should be in the packs"): on when the video talks about them.
  travel: {
    name: 'Travel and Vacation', says: 'An airmail border on the hook and the end, a sunny glow, sparkle around the product',
    when: 'Any time of year, when the video talks about a trip, a vacation, a flight, packing or a hotel',
    palette: ['#d62839', '#ffffff', '#1d4ed8', '#facc15'], accent: '#1d4ed8', light: '#bfdbfe', saleColor: '#d62839',
    window: null,
    cues: /\b(vacation|vacay|travel|traveling|travelling|traveler|flight|flights|airport|carry on|suitcase|packing (list|for)|hotel|getaway|passport|road trip|girls trip|beach trip|family trip|jet lag)\b/,
    priority: 50,
    edge: { hook: 'stripe', end: 'stripe', colors: ['#d62839', '#ffffff', '#1d4ed8'] },
    edgeNames: { stripe: 'an airmail border' },
    sparkle: ['#fff3c4', '#ffffff'],
  },
  wedding: {
    name: 'Wedding', says: 'White and blush petals drifting down, flowers in the corners, gold sparkle',
    when: 'Any time of year, when the video talks about a wedding, a bride, an engagement or a honeymoon',
    palette: ['#ffffff', '#fbcfe8', '#f5d0a9', '#d4af37'], accent: '#be185d', light: '#fbcfe8', saleColor: '#d4af37',
    window: null,
    cues: /\b(wedding|weddings|bride|brides|bridal|bridesmaids?|engaged|engagement|honeymoon|bachelorette|save the date|maid of honor)\b/,
    priority: 76,
    fall: { shape: 'petal', colors: ['#ffffff', '#fbcfe8', '#fde2e4'] },
    edge: { hook: 'blooms', end: 'blooms', colors: ['#ffffff', '#fbcfe8', '#f5d0a9'] },
    sparkle: ['#fff3c4', '#ffffff'],
  },
  baby: {
    name: 'Baby', says: 'Soft bubbles floating up, pastel bunting, hearts in the corners',
    when: 'Any time of year, when the video talks about a baby shower, a newborn, a nursery or expecting',
    palette: ['#bae6fd', '#fbcfe8', '#fef08a', '#bbf7d0'], accent: '#0ea5e9', light: '#fef08a', saleColor: '#fbcfe8',
    window: null,
    cues: /\b(baby shower|newborn|newborns|nursery|gender reveal|mom to be|moms to be|expecting|pregnancy|pregnant|baby registry|for (your|my|the) baby|first time moms?)\b/,
    priority: 74,
    fall: { shape: 'bubble', colors: ['#ffffff'], dir: 'up' },
    garland: { kind: 'bunting', colors: ['#bae6fd', '#fbcfe8', '#fef08a', '#bbf7d0'] },
    edge: { hook: 'blooms', end: 'blooms', shape: 'heart', colors: ['#bae6fd', '#fbcfe8', '#fef08a'] },
  },
  pets: {
    name: 'Pets', says: 'Paw prints drifting down, bright bunting, a warm glow',
    when: 'Any time of year, when the video talks about a dog, a cat, a puppy or a kitten as the one it is for',
    palette: ['#f97316', '#0ea5e9', '#a16207', '#facc15'], accent: '#ea580c', light: '#fde68a', saleColor: '#f97316',
    window: null,
    cues: /\b(puppy|puppies|kitten|kittens|fur babies|fur baby|dog moms?|cat moms?|dog dads?|cat dads?|pet parents?|pet owners?|for (your|my) (dog|cat|pup|pet|dogs|cats|pets)|my (dog|cat|pup) (loves|is obsessed))\b/,
    priority: 72,
    fall: { shape: 'paw', colors: ['#a16207', '#f97316', '#78350f'] },
    garland: { kind: 'bunting', colors: ['#f97316', '#0ea5e9', '#facc15'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#f59e0b'] },
  },
  outdoors: {
    name: 'Outdoors and Camping', says: 'Green leaves drifting down, a forest green glow, sparkle around the product',
    when: 'Any time of year, when the video talks about camping, hiking, a campfire or the outdoors',
    palette: ['#166534', '#65a30d', '#a16207', '#0ea5e9'], accent: '#166534', light: '#bef264', saleColor: '#a16207',
    window: null,
    cues: /\b(camping|campfire|campsite|hiking|hike|hikes|backpacking|the outdoors|outdoorsy|tent|national park|trail run(ning)?)\b/,
    priority: 52,
    fall: { shape: 'leaf', colors: ['#166534', '#65a30d', '#4d7c0f'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#166534'] },
    sparkle: ['#fff3c4'],
  },
  selfcare: {
    name: 'Self Care', says: 'Bubbles floating up, a soft lavender glow, gentle sparkle around the product',
    when: 'Any time of year, when the video talks about self care, a spa day, a bubble bath or me time',
    palette: ['#c4b5fd', '#fbcfe8', '#ffffff', '#a7f3d0'], accent: '#7c3aed', light: '#e9d5ff', saleColor: '#c4b5fd',
    window: null,
    cues: /\b(self care|selfcare|spa day|spa night|pamper|pampering|me time|bubble bath|wind down routine|everything shower|reset day)\b/,
    priority: 48,
    fall: { shape: 'bubble', colors: ['#ffffff'], dir: 'up' },
    edge: { hook: 'glow', end: 'glow', colors: ['#c4b5fd'] },
    sparkle: ['#ffffff', '#f5f3ff'],
  },
  // HERITAGE AND REMEMBRANCE (Seb, 2026-12-10, approved by name). Calm pieces only: a glow, quiet sparkle, bunting
  // where the day is a celebration. No confetti, fireworks or party pieces on Memorial Day, Veterans Day,
  // Juneteenth or Black History Month.
  pride: {
    name: 'Pride Month', says: 'Rainbow bunting along the top, rainbow hearts floating up, sparkle around the product',
    when: 'In June, when the video talks about Pride, Pride Month or LGBTQ',
    palette: ['#e40303', '#ff8c00', '#ffed00', '#008026', '#004dff', '#750787'], accent: '#750787', light: '#ffed00', saleColor: '#ff8c00',
    window: (y) => [isoDay(y, 6, 1), isoDay(y, 6, 30)],
    cues: /\b(pride month|happy pride|pride parade|pride (collection|merch|edition)|lgbtq?|love is love|queer owned)\b/,
    priority: 83,
    fall: { shape: 'heart', colors: ['#e40303', '#ff8c00', '#ffed00', '#008026', '#004dff', '#750787'], dir: 'up' },
    garland: { kind: 'bunting', colors: ['#e40303', '#ff8c00', '#ffed00', '#008026', '#004dff', '#750787'] },
    sparkle: ['#ffffff', '#fff3c4'],
  },
  juneteenth: {
    name: 'Juneteenth', says: 'Red, gold and green bunting, a warm gold glow, quiet sparkle around the product',
    when: 'In the two weeks before June 19, when the video talks about Juneteenth',
    palette: ['#b91c1c', '#eab308', '#15803d', '#141414'], accent: '#b91c1c', light: '#fde047', saleColor: '#eab308',
    window: (y) => [isoDay(y, 6, 5), isoDay(y, 6, 19)],
    cues: /\b(juneteenth)\b/,
    priority: 88,
    garland: { kind: 'bunting', colors: ['#b91c1c', '#eab308', '#15803d', '#141414'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#eab308'] },
    sparkle: ['#fff3c4'],
  },
  blackhistory: {
    name: 'Black History Month', says: 'A warm gold glow at the edges and quiet gold sparkle around the product',
    when: 'In February, when the video talks about Black History Month or a Black owned brand',
    palette: ['#b91c1c', '#eab308', '#15803d', '#141414'], accent: '#a16207', light: '#fde047', saleColor: '#eab308',
    window: (y) => [isoDay(y, 2, 1), isoDay(y, 2, 28)],
    cues: /\b(black history month|black owned|black founded|black founders?|black women owned)\b/,
    priority: 87,
    edge: { hook: 'glow', end: 'glow', colors: ['#eab308'] },
    sparkle: ['#fff3c4', '#eab308'],
  },
  womenshistory: {
    name: 'Women\u2019s History Month', says: 'Flowers in the corners, a purple glow, sparkle around the product',
    when: 'In March, when the video talks about Women\u2019s History Month or a woman owned brand',
    palette: ['#7e22ce', '#16a34a', '#ffffff', '#f9a8d4'], accent: '#7e22ce', light: '#e9d5ff', saleColor: '#7e22ce',
    window: (y) => [isoDay(y, 3, 1), isoDay(y, 3, 31)],
    cues: /\b(womens history month|women owned|woman owned|female founded|female founders?|women led|women in business)\b/,
    priority: 82,
    edge: { hook: 'blooms', end: 'glow', colors: ['#c084fc', '#f9a8d4', '#ffffff'] },
    sparkle: ['#f5f3ff', '#ffffff'],
  },
  womensday: {
    name: 'International Women\u2019s Day', says: 'Purple flowers in the corners, purple bunting, sparkle around the product',
    when: 'From March 1 to March 8, when the video talks about International Women\u2019s Day',
    palette: ['#7e22ce', '#a855f7', '#ffffff', '#16a34a'], accent: '#7e22ce', light: '#e9d5ff', saleColor: '#a855f7',
    window: (y) => [isoDay(y, 3, 1), isoDay(y, 3, 8)],
    cues: /\b(international womens day|womens day|iwd)\b/,
    priority: 89,
    garland: { kind: 'bunting', colors: ['#7e22ce', '#a855f7', '#ffffff', '#16a34a'] },
    edge: { hook: 'blooms', end: 'blooms', colors: ['#a855f7', '#c084fc', '#ffffff'] },
    sparkle: ['#f5f3ff', '#ffffff'],
  },
  memorialday: {
    name: 'Memorial Day', says: 'Red, white and blue bunting and a navy glow, the sale on a badge when it is said; nothing festive',
    when: 'In the ten days before Memorial Day, when the video talks about Memorial Day or its sale',
    palette: ['#b91c1c', '#ffffff', '#1e3a8a'], accent: '#1e3a8a', light: '#bfdbfe', saleColor: '#b91c1c',
    window: (y) => [addDays(memorialDay(y), -10), memorialDay(y)],
    cues: /\b(memorial day|memorial day weekend)\b/,
    priority: 74, saleFirst: true,
    garland: { kind: 'bunting', colors: ['#b91c1c', '#ffffff', '#1e3a8a'] },
    edge: { hook: 'glow', end: 'dash', colors: ['#1e3a8a'] },
  },
  veteransday: {
    name: 'Veterans Day', says: 'Red, white and blue bunting and a navy glow, the sale on a badge when it is said; nothing festive',
    when: 'From November 1 to November 11, when the video talks about Veterans Day or veterans',
    palette: ['#b91c1c', '#ffffff', '#1e3a8a'], accent: '#1e3a8a', light: '#bfdbfe', saleColor: '#b91c1c',
    window: (y) => [isoDay(y, 11, 1), isoDay(y, 11, 11)],
    cues: /\b(veterans day|thank you veterans|for (our|all) veterans|military discount)\b/,
    priority: 76, saleFirst: true,
    garland: { kind: 'bunting', colors: ['#b91c1c', '#ffffff', '#1e3a8a'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#1e3a8a'] },
  },
  // MORE SALES, SEASONS AND THEMES (Seb, 2026-12-10, approved by name).
  mothersdaysale: {
    name: 'Mother\u2019s Day Sale', says: 'Pink petals and flowers, the sale on a badge when it is said, the code at the end, a coupon edge',
    when: 'In the week before Mother\u2019s Day, when the video talks about a Mother\u2019s Day sale or deal',
    palette: ['#ff8fab', '#ffd6e0', '#c084fc', '#ffffff'], accent: '#ec4899', light: '#ffd6e0', saleColor: '#ff8fab',
    window: (y) => [addDays(mothersDay(y), -7), mothersDay(y)],
    cues: /\b(mothers day (sale|deals?|discounts?|offer))\b/,
    priority: 90, saleFirst: true,
    fall: { shape: 'petal', colors: ['#ff8fab', '#ffd6e0', '#ffffff'] },
    edge: { hook: 'blooms', end: 'dash', colors: ['#ff8fab', '#c084fc', '#ffd6e0'] },
    sparkle: ['#ffe0ec', '#ffffff'],
  },
  smallbusiness: {
    name: 'Small Business Saturday', says: 'Kraft and teal bunting, a warm glow, sparkle around the product, the sale on a badge when it is said',
    when: 'In the week up to the Saturday after Thanksgiving, when the video talks about Small Business Saturday or shopping small',
    palette: ['#b08968', '#0f766e', '#f5ebe0', '#e76f51'], accent: '#0f766e', light: '#f5ebe0', saleColor: '#e76f51',
    window: (y) => [addDays(thanksgivingDay(y), -5), smallBusinessSaturday(y)],
    cues: /\b(small business saturday|shop small|support small business(es)?|small businesses?)\b/,
    priority: 102,
    garland: { kind: 'bunting', colors: ['#b08968', '#0f766e', '#f5ebe0', '#e76f51'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#e9c46a'] },
    sparkle: ['#fff3c4'],
  },
  weddingseason: {
    name: 'Wedding Season', says: 'Warm fairy lights along the top, white and blush petals, gold sparkle',
    when: 'From May to October, when the video talks about wedding season or being a wedding guest',
    palette: ['#ffffff', '#fbcfe8', '#f5d0a9', '#d4af37'], accent: '#be185d', light: '#fbcfe8', saleColor: '#d4af37',
    window: (y) => [isoDay(y, 5, 1), isoDay(y, 10, 31)],
    cues: /\b(wedding season|wedding guests?|wedding guest (dress|outfit|look)s?|summer wedding|fall wedding|wedding invites?)\b/,
    priority: 77,
    fall: { shape: 'petal', colors: ['#ffffff', '#fbcfe8', '#fde2e4'] },
    garland: { kind: 'bulbs', colors: ['#fff3c4', '#ffe8a3', '#ffffff'] },
    sparkle: ['#fff3c4', '#ffffff'],
  },
  dogday: {
    name: 'National Dog Day', says: 'Paw prints drifting down, bright bunting, sparkle around the product',
    when: 'In the week up to August 26, when the video talks about National Dog Day or a dog it is for',
    palette: ['#f97316', '#0ea5e9', '#a16207', '#facc15'], accent: '#ea580c', light: '#fde68a', saleColor: '#f97316',
    window: (y) => [isoDay(y, 8, 19), isoDay(y, 8, 26)],
    cues: /\b(national dog day|happy dog day|dog day|for (your|my) (dog|pup|puppy|dogs)|dog moms?|dog dads?)\b/,
    priority: 79,
    fall: { shape: 'paw', colors: ['#a16207', '#f97316', '#78350f'] },
    garland: { kind: 'bunting', colors: ['#f97316', '#0ea5e9', '#facc15'] },
    sparkle: ['#fff3c4'],
  },
  catday: {
    name: 'National Cat Day', says: 'Paw prints drifting down, purple and teal bunting, sparkle around the product',
    when: 'In the week up to October 29, when the video talks about National Cat Day or a cat it is for',
    palette: ['#7c3aed', '#14b8a6', '#f472b6', '#facc15'], accent: '#7c3aed', light: '#e9d5ff', saleColor: '#14b8a6',
    window: (y) => [isoDay(y, 10, 22), isoDay(y, 10, 29)],
    cues: /\b(national cat day|happy cat day|cat day|for (your|my) (cat|kitten|cats)|cat moms?|cat dads?)\b/,
    priority: 79,
    fall: { shape: 'paw', colors: ['#7c3aed', '#14b8a6', '#4c1d95'] },
    garland: { kind: 'bunting', colors: ['#7c3aed', '#14b8a6', '#f472b6'] },
    sparkle: ['#f5f3ff'],
  },
  fitness: {
    name: 'Fitness', says: 'Lightning bolts down the sides, a neon green glow, sparkle around the product',
    when: 'Any time of year, when the video talks about a workout, the gym, training or protein',
    palette: ['#a3e635', '#22d3ee', '#141414', '#facc15'], accent: '#65a30d', light: '#d9f99d', saleColor: '#a3e635',
    window: null,
    cues: /\b(workout|workouts|work out|gym|fitness|pre workout|post workout|protein shake|leg day|pilates|lifting|weightlifting|personal record|marathon|half marathon)\b/,
    priority: 46,
    fall: { shape: 'bolt', colors: ['#facc15', '#a3e635'], size: 0.9 },
    edge: { hook: 'glow', end: 'glow', colors: ['#a3e635'] },
    sparkle: ['#ecfccb', '#ffffff'],
  },
  newyearfitness: {
    name: 'New Year Workouts', says: 'Lightning bolts, gold string lights along the top, a neon glow, fireworks at the end',
    when: 'From December 26 to January 31, when the video talks about a workout or fitness goal for the new year',
    palette: ['#a3e635', '#f5c542', '#141414', '#22d3ee'], accent: '#65a30d', light: '#d9f99d', saleColor: '#f5c542',
    window: (y) => [isoDay(y, 12, 26), isoDay(y + 1, 1, 31)],
    cues: /\b((new year|new years|resolutions?|january)\b.{0,40}\b(workouts?|fitness|gym|exercise|training)|(workouts?|fitness|gym|exercise|training)\b.{0,40}\b(new year|new years|resolutions?|january)|fitness goals?)\b/,
    priority: 92,
    fall: { shape: 'bolt', colors: ['#facc15', '#a3e635'], size: 0.9 },
    garland: { kind: 'bulbs', colors: ['#f5c542', '#fff3c4'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#a3e635'] },
    fireworks: ['#f5c542', '#a3e635', '#ffffff'],
  },
  canadaday: {
    name: 'Canada Day', says: 'Red and white maple leaves drifting down, red and white bunting, fireworks at the end',
    when: 'From June 24 to July 1, when the video talks about Canada Day',
    palette: ['#d52b1e', '#ffffff'], accent: '#d52b1e', light: '#fecaca', saleColor: '#d52b1e',
    window: (y) => [isoDay(y, 6, 24), isoDay(y, 7, 1)],
    cues: /\b(canada day|happy canada day|oh canada)\b/,
    priority: 73,
    fall: { shape: 'leaf', colors: ['#d52b1e', '#ffffff', '#b91c1c'] }, fallWord: 'maple leaves',
    garland: { kind: 'bunting', colors: ['#d52b1e', '#ffffff'] },
    fireworks: ['#d52b1e', '#ffffff'],
  },
  // FAITH AND CULTURE (Seb, 2026-12-10: "yes add those"). Passover, Rosh Hashanah and Ramadan and Eid stay calm
  // (flowers, a glow, quiet sparkle). Diwali's fireworks, Holi's colour and the papel picado of Dia de los
  // Muertos and Cinco de Mayo are their own traditions; never skulls, costumes or any other stereotype.
  diwali: {
    name: 'Diwali', says: 'Warm gold string lights, marigold petals drifting down, gold sparkle, fireworks at the end',
    when: 'In the two weeks before Diwali, when the video talks about Diwali',
    palette: ['#f97316', '#f5c542', '#db2777', '#6b21a8'], accent: '#c2410c', light: '#fde68a', saleColor: '#f5c542',
    window: (y) => (DIWALI[y] ? [addDays(DIWALI[y], -14), addDays(DIWALI[y], 2)] : null),
    cues: /\b(diwali|deepavali|happy diwali|diya|diyas|rangoli)\b/,
    priority: 88,
    fall: { shape: 'petal', colors: ['#f97316', '#f5c542', '#fb923c'] }, fallWord: 'marigold petals',
    garland: { kind: 'bulbs', colors: ['#f5c542', '#fdba74', '#fff3c4'] },
    sparkle: ['#fff3c4', '#f5c542'], fireworks: ['#f5c542', '#f97316', '#db2777', '#ffffff'],
  },
  ramadan: {
    name: 'Ramadan and Eid', says: 'Gold crescent moons and stars hanging along the top, a deep teal glow, quiet gold sparkle',
    when: 'Through Ramadan to just after Eid al Fitr, and the week around Eid al Adha, when the video talks about Ramadan or Eid',
    palette: ['#0f766e', '#d4af37', '#1e3a8a', '#ffffff'], accent: '#0f766e', light: '#fde68a', saleColor: '#d4af37',
    window: (y) => (RAMADAN[y] ? [[addDays(RAMADAN[y].start, -7), addDays(RAMADAN[y].fitr, 3)], [addDays(RAMADAN[y].adha, -7), addDays(RAMADAN[y].adha, 3)]] : null),
    cues: /\b(ramadan|ramzan|ramadan mubarak|eid|eid mubarak|eid al fitr|eid al adha|iftar|suhoor|suhur)\b/,
    priority: 88,
    garland: { kind: 'moons', colors: ['#d4af37', '#f5d77a'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#0f766e'] },
    sparkle: ['#fff3c4'],
  },
  holi: {
    name: 'Holi', says: 'Clouds of bright colour in the corners, colourful confetti, bright bunting',
    when: 'In the ten days before Holi, when the video talks about Holi or the festival of colours',
    palette: ['#ec4899', '#facc15', '#22c55e', '#3b82f6', '#f97316', '#a855f7'], accent: '#db2777', light: '#fde68a', saleColor: '#ec4899',
    window: (y) => (HOLI[y] ? [addDays(HOLI[y], -10), addDays(HOLI[y], 1)] : null),
    cues: /\b(holi|happy holi|festival of colou?rs)\b/,
    priority: 88,
    fall: { shape: 'confetti', colors: ['#ec4899', '#facc15', '#22c55e', '#3b82f6', '#f97316', '#a855f7'] },
    garland: { kind: 'bunting', colors: ['#ec4899', '#facc15', '#22c55e', '#3b82f6', '#f97316'] },
    edge: { hook: 'powder', end: 'powder', colors: ['#ec4899', '#facc15', '#22c55e', '#3b82f6', '#f97316', '#a855f7'] },
  },
  passover: {
    name: 'Passover', says: 'Soft blue and white flowers in the corners, a gentle glow, quiet sparkle',
    when: 'In the two weeks before Passover and through it, when the video talks about Passover or a seder',
    palette: ['#1d4ed8', '#ffffff', '#d4af37', '#93c5fd'], accent: '#1d4ed8', light: '#bfdbfe', saleColor: '#d4af37',
    window: (y) => (PASSOVER[y] ? [addDays(PASSOVER[y], -14), addDays(PASSOVER[y], 7)] : null),
    cues: /\b(passover|pesach|seder|seder plate|matzah|matzo|chag sameach)\b/,
    priority: 88,
    edge: { hook: 'blooms', end: 'glow', colors: ['#93c5fd', '#ffffff', '#1d4ed8'] },
    sparkle: ['#ffffff', '#e0ecff'],
  },
  roshhashanah: {
    name: 'Rosh Hashanah', says: 'A warm honey gold glow, red and gold flowers on the hook, quiet gold sparkle',
    when: 'In the ten days before Rosh Hashanah, when the video talks about Rosh Hashanah or the Jewish New Year',
    palette: ['#b91c1c', '#d4a017', '#ffffff', '#7c2d12'], accent: '#b91c1c', light: '#fde68a', saleColor: '#d4a017',
    window: (y) => (ROSH_HASHANAH[y] ? [addDays(ROSH_HASHANAH[y], -10), addDays(ROSH_HASHANAH[y], 2)] : null),
    cues: /\b(rosh hashanah|rosh hashana|jewish new year|shana tova|shanah tovah|apples and honey)\b/,
    priority: 88,
    edge: { hook: 'blooms', end: 'glow', colors: ['#b91c1c', '#d4a017', '#fca5a5'] },
    sparkle: ['#fff3c4', '#d4a017'],
  },
  kwanzaa: {
    name: 'Kwanzaa', says: 'Red, black and green bunting, a warm glow, quiet gold sparkle',
    when: 'From December 19 to January 1, when the video talks about Kwanzaa',
    palette: ['#b91c1c', '#141414', '#15803d', '#d4a017'], accent: '#15803d', light: '#fde68a', saleColor: '#d4a017',
    window: (y) => [isoDay(y, 12, 19), isoDay(y + 1, 1, 1)],
    cues: /\b(kwanzaa|habari gani|kinara)\b/,
    priority: 91,
    garland: { kind: 'bunting', colors: ['#b91c1c', '#141414', '#15803d'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#d4a017'] },
    sparkle: ['#fff3c4'],
  },
  dayofthedead: {
    name: 'D\u00eda de los Muertos', says: 'Papel picado along the top, marigold petals drifting down, a warm glow',
    when: 'From October 20 to November 2, when the video talks about D\u00eda de los Muertos or an ofrenda',
    palette: ['#f97316', '#db2777', '#7c3aed', '#14b8a6', '#facc15'], accent: '#c2410c', light: '#fde68a', saleColor: '#f97316',
    window: (y) => [isoDay(y, 10, 20), isoDay(y, 11, 2)],
    cues: /\b(dia de los muertos|dia de muertos|day of the dead|ofrenda|cempasuchil)\b/,
    priority: 89,
    fall: { shape: 'petal', colors: ['#f97316', '#facc15', '#fb923c'] }, fallWord: 'marigold petals',
    garland: { kind: 'picado', colors: ['#f97316', '#db2777', '#7c3aed', '#14b8a6', '#facc15'] },
    edge: { hook: 'glow', end: 'glow', colors: ['#f97316'] },
  },
  cincodemayo: {
    name: 'Cinco de Mayo', says: 'Bright papel picado along the top, colourful confetti',
    when: 'From April 28 to May 5, when the video talks about Cinco de Mayo',
    palette: ['#16a34a', '#ffffff', '#dc2626', '#f97316', '#facc15', '#0ea5e9'], accent: '#16a34a', light: '#fde68a', saleColor: '#dc2626',
    window: (y) => [isoDay(y, 4, 28), isoDay(y, 5, 5)],
    cues: /\b(cinco de mayo)\b/,
    priority: 85,
    fall: { shape: 'confetti', colors: ['#16a34a', '#dc2626', '#facc15', '#0ea5e9', '#f97316'] },
    garland: { kind: 'picado', colors: ['#16a34a', '#dc2626', '#f97316', '#facc15', '#0ea5e9', '#ec4899'] },
  },
  // SALES NAMED FOR A COMPANY'S EVENT (Seb, 2026-12-10): plain names on the video; on only when the creator says them.
  dealdays: {
    name: 'Deal Days', says: 'The offer on a badge when it is said, the code at the end, sparkle, a coupon edge. Never a store\u2019s own name or look',
    when: 'In July and in October, when the video talks about Prime Day, Prime Big Deal Days or deal days',
    palette: ['#0d9488', '#facc15', '#ffffff', '#141414'], accent: '#0d9488', light: '#fde68a', saleColor: '#facc15',
    window: (y) => [[isoDay(y, 6, 25), isoDay(y, 7, 31)], [isoDay(y, 10, 1), isoDay(y, 10, 20)]],
    cues: /\b(prime day|prime big deal days|prime deal days|big deal days|deal days)\b/,
    priority: 96, saleFirst: true,
    edge: { hook: 'glow', end: 'dash', colors: ['#facc15'] },
    sparkle: ['#fff3c4', '#facc15'],
  },
  singlesday: {
    name: '11.11 Sale', says: 'Red and gold: the offer on a badge when it is said, the code at the end, gold sparkle, a coupon edge',
    when: 'From November 1 to November 11, when the video talks about Singles\u2019 Day or 11.11',
    palette: ['#dc2626', '#f5c542', '#ffffff', '#141414'], accent: '#dc2626', light: '#fde68a', saleColor: '#f5c542',
    window: (y) => [isoDay(y, 11, 1), isoDay(y, 11, 11)],
    cues: /\b(singles day|double 11|double eleven|11\.11|eleven eleven)\b/,
    priority: 97, saleFirst: true,
    edge: { hook: 'glow', end: 'dash', colors: ['#f5c542'] },
    sparkle: ['#fff3c4', '#f5c542'],
  },
}

/** What falls or floats, in a member's words. */
const FALL_WORDS: Record<FallShape, string> = { snow: 'snow', heart: 'hearts', petal: 'petals', leaf: 'leaves', shamrock: 'shamrocks', star: 'stars', twinkle: 'twinkles', confetti: 'confetti', bat: 'bats', blossom: 'blossom', bubble: 'bubbles', balloon: 'balloons', paw: 'paw prints', bolt: 'lightning bolts' }

/** How the look picker groups the packs. */
export const PACK_GROUPS: Array<{ name: string; ids: PackId[] }> = [
  { name: 'Holidays and events', ids: ['holiday', 'newyear', 'valentines', 'lunar', 'gameday', 'mardigras', 'stpatricks', 'easter', 'earthday', 'teacherweek', 'mothersday', 'graduation', 'fathersday', 'july4', 'canadaday', 'christmasjuly', 'dogday', 'grandparentsday', 'catday', 'halloween', 'thanksgiving'] },
  { name: 'Faith and culture', ids: ['ramadan', 'holi', 'passover', 'cincodemayo', 'roshhashanah', 'diwali', 'dayofthedead', 'kwanzaa'] },
  { name: 'Heritage and remembrance', ids: ['blackhistory', 'womensday', 'womenshistory', 'memorialday', 'pride', 'juneteenth', 'veteransday'] },
  { name: 'Seasons', ids: ['newyearfitness', 'winter', 'springbreak', 'spring', 'weddingseason', 'summer', 'backtoschool', 'fall'] },
  { name: 'Sales', ids: ['sale', 'presidentsday', 'mothersdaysale', 'dealdays', 'laborday', 'singlesday', 'blackfriday', 'smallbusiness', 'boxingday'] },
  { name: 'Themes, any time', ids: ['birthday', 'travel', 'wedding', 'baby', 'pets', 'fitness', 'outdoors', 'selfcare'] },
]

// ── THE WORDS ──
/** Words made plain for matching: lower case, apostrophes out, other marks a space ($ and % kept). */
export function plainWords(s: string): string {
  return ` ${String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9%$.]+/g, ' ').replace(/\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim()} `
}
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }
const ONES: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 }
const TEENS: Record<string, number> = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 }
/** "twenty five percent" read as "25 percent". */
export function spokenNumbers(s: string): string {
  return s
    .replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?: (one|two|three|four|five|six|seven|eight|nine))?\b/g, (_, t: string, o?: string) => String(TENS[t] + (o ? ONES[o] : 0)))
    .replace(/\b(ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)\b/g, (t: string) => String(TEENS[t]))
}

// ── A SALE, AS THE BRAND OR THE VIDEO SAYS IT ──
export interface Offer { text: string; from: string | null; to: string | null; where: string }
export interface SaleRules { noPrices?: boolean; noPercentOff?: boolean; neverSay?: string[] }
export interface SaleFacts {
  /** "30" and whether it is "up to 30". */
  percent: { n: string; upTo: boolean } | null
  code: string | null
  price: { was: string; now: string } | null
  /** "ENDS DEC 15", from a date the brand or the video gives (never "ends tonight"). */
  ends: string | null
  /** The sale's name: "BLACK FRIDAY", "FLASH SALE", "BUY ONE GET ONE", "SALE". */
  name: string | null
  /** When it is first said in the video, in seconds; null when only the brand's offer gives it. */
  saidAt: number | null
  /** The brand says sale words go only at the end. */
  endOnly: boolean
  /** Where it came from: the brand's offer, the video, or both. */
  source: 'offer' | 'words' | 'both'
  /** What was left out, and why. */
  left: string[]
}
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const MONTH_AT: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 }
const CODE_STOP = new Set(['BELOW', 'ABOVE', 'LINK', 'HERE', 'THE', 'AND', 'FOR', 'YOUR', 'MINE', 'MY', 'AT', 'IN', 'IS', 'IT', 'THIS', 'THAT', 'CHECKOUT', 'BIO'])
function percentIn(plain: string): { n: string; upTo: boolean } | null {
  const t = spokenNumbers(plain)
  const m = t.match(/\b(up to )?(\d{1,2}) ?(?:%|percent) off\b/) ?? t.match(/\bsave (up to )?(\d{1,2}) ?(?:%|percent)/)
  if (m) return { n: m[2], upTo: !!m[1] }
  if (/\bhalf off\b/.test(t)) return { n: '50', upTo: false }
  return null
}
function codeIn(raw: string): string | null {
  const re = /\b(?:promo |discount |coupon )?code\s*(?:is\s+|:\s*)?["“']?([A-Za-z0-9]{3,16})\b/gi
  for (const m of raw.matchAll(re)) {
    const c = m[1]
    const up = c.toUpperCase()
    if (CODE_STOP.has(up)) continue
    if (/\d/.test(c) || (c === up && /[A-Z]{3,}/.test(c))) return up
  }
  return null
}
function priceIn(raw: string): { was: string; now: string } | null {
  const P = '\\$\\s?(\\d{1,4}(?:\\.\\d{2})?)'
  const tries: Array<[RegExp, 'wasNow' | 'nowWas']> = [
    [new RegExp(`\\b(?:was|regularly|normally|originally|usually|reg\\.?)\\s*${P}[^$]{0,40}?${P}`, 'i'), 'wasNow'],
    [new RegExp(`\\bfrom\\s*${P}\\s*(?:down )?to\\s*${P}`, 'i'), 'wasNow'],
    [new RegExp(`${P}[^$]{0,30}?(?:instead of|down from|marked down from)\\s*${P}`, 'i'), 'nowWas'],
  ]
  for (const [re, order] of tries) {
    const m = raw.match(re)
    if (!m) continue
    const [a, b] = [Number(m[1]), Number(m[2])]
    const was = order === 'wasNow' ? a : b, now = order === 'wasNow' ? b : a
    if (was > now && now > 0) return { was: `$${order === 'wasNow' ? m[1] : m[2]}`, now: `$${order === 'wasNow' ? m[2] : m[1]}` }
  }
  return null
}
function endsFromDay(day: string, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < today) return null
  if (day === today) return 'ENDS TODAY'
  return `ENDS ${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`
}
function endsSaid(plain: string): string | null {
  const m = plain.match(/\b(?:ends?|ending|until|through|thru)\s+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b/)
  return m ? `ENDS ${MONTHS[MONTH_AT[m[1]]]} ${Number(m[2])}` : null
}
function nameIn(plain: string): string | null {
  const names: Array<[RegExp, string]> = [
    [/\bblack friday\b/, 'BLACK FRIDAY'], [/\bcyber monday\b/, 'CYBER MONDAY'], [/\bcyber week\b/, 'CYBER WEEK'],
    [/\bbuy one,? get one free\b/, 'BUY ONE GET ONE FREE'], [/\b(buy one,? get one|bogo)\b/, 'BUY ONE GET ONE'],
    [/\bflash sale\b/, 'FLASH SALE'], [/\bholiday sale\b/, 'HOLIDAY SALE'], [/\bchristmas sale\b/, 'CHRISTMAS SALE'],
    [/\bsummer sale\b/, 'SUMMER SALE'], [/\bclearance\b/, 'CLEARANCE'], [/\bsale\b/, 'SALE'],
  ]
  for (const [re, n] of names) if (re.test(plain)) return n
  return null
}
const SALE_SAID = /(\d{1,2} ?(%|percent) off|half off|\bsale\b|\bcode\b|\bdiscount|black friday|cyber monday|buy one get one|\bbogo\b|\$\d)/

/** The sale in a video, from the brand's offer (while it lasts) and the
 *  video's words, kept to what the brand's rules allow. Null when there is
 *  nothing to show. Pure. */
export function saleFacts(o: { words: Array<{ text: string; start: number }>; offer?: Offer | null; rules?: SaleRules; today: string }): SaleFacts | null {
  const left: string[] = []
  let offer = o.offer && o.offer.text?.trim() ? o.offer : null
  if (offer?.to && /^\d{4}-\d{2}-\d{2}$/.test(offer.to) && offer.to < o.today) {
    left.push(`the brand’s offer ended on ${offer.to}`)
    offer = null
  }
  const rawWords = o.words.map((w) => w.text).join(' ')
  const pw = plainWords(rawWords), po = plainWords(offer?.text ?? '')
  const fromOffer = { percent: percentIn(po), code: codeIn(offer?.text ?? ''), price: priceIn(offer?.text ?? ''), name: nameIn(po) }
  const fromWords = { percent: percentIn(pw), code: codeIn(rawWords), price: priceIn(rawWords), name: nameIn(pw) }
  let percent = fromOffer.percent ?? fromWords.percent
  let price = fromOffer.price ?? fromWords.price
  let code = fromOffer.code ?? fromWords.code
  let name = fromOffer.name ?? fromWords.name
  const ends = (offer?.to ? endsFromDay(offer.to, o.today) : null) ?? endsSaid(pw) ?? endsSaid(po)
  if (percent && o.rules?.noPercentOff) { left.push(`${percent.n}% off: the brand’s rules say no percent off`); percent = null }
  if (price && o.rules?.noPrices) { left.push(`${price.now}: the brand’s rules say no prices`); price = null }
  const banned = (o.rules?.neverSay ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean)
  const ok = (s: string | null) => !s || !banned.some((b) => s.toLowerCase().includes(b))
  if (!ok(name)) { left.push(`"${name}": a word the brand never wants said`); name = null }
  if (!ok(code)) { left.push(`code ${code}: a word the brand never wants said`); code = null }
  if (!percent && !price && !code && !name) return null
  // When it is first said: the shortest run of words that carries it, from its first word.
  let saidAt: number | null = null
  const plainEach = o.words.map((w) => plainWords(w.text).trim())
  const says = (a: number, b: number) => SALE_SAID.test(spokenNumbers(` ${plainEach.slice(a, b + 1).join(' ')} `))
  for (let i = 0; i < plainEach.length && saidAt == null; i++) {
    if (!says(i, i + 4)) continue
    let j = i
    while (j < i + 4 && !says(i, j)) j++
    let k = j
    while (k > i && !says(k, j)) k--
    saidAt = o.words[k]?.start ?? null
  }
  const inOffer = !!(fromOffer.percent || fromOffer.price || fromOffer.code || fromOffer.name)
  const inWords = !!(fromWords.percent || fromWords.price || fromWords.code || fromWords.name)
  return {
    percent, code, price, ends, name, saidAt: inWords ? saidAt : null,
    endOnly: !!offer && /\b(end|cta|call to action|last|final|outro|closing)\b/i.test(offer.where || ''),
    source: inOffer && inWords ? 'both' : inOffer ? 'offer' : 'words', left,
  }
}

// ── WHICH PACK ──
export interface PackPick { id: PackId; why: string; variant?: string }
function inWindow(def: PackDef, today: string): boolean {
  if (!def.window) return true
  const y = Number(today.slice(0, 4))
  return [y - 1, y].some((yy) => {
    const w = def.window!(yy)
    const spans: Array<[string, string]> = !w ? [] : Array.isArray(w[0]) ? (w as Array<[string, string]>) : [w as [string, string]]
    return spans.some(([a, b]) => a <= today && today <= b)
  })
}
/** The packs whose weeks today is in (for the look picker's preview). */
export function packsInSeason(today: string): PackId[] {
  return PACK_IDS.filter((id) => PACKS[id].window && inWindow(PACKS[id], today)).sort((a, b) => PACKS[b].priority - PACKS[a].priority)
}
const variantOf = (def: PackDef, text: string) => def.variants?.find((v) => v.cue.test(text))?.name

/** The pack a video gets: the member's choice, or (Auto) the event the video
 *  talks about in its weeks, else a sale it gives, else none. Pure. */
export function packFor(o: { choice: PackChoice; text: string; offerText?: string; today: string; sale: SaleFacts | null }): PackPick | null {
  if (o.choice === 'off') return null
  const plain = plainWords(`${o.text} ${o.offerText ?? ''}`)
  if (o.choice !== 'auto') return { id: o.choice, why: 'chosen for this set', ...(variantOf(PACKS[o.choice], plain) ? { variant: variantOf(PACKS[o.choice], plain) } : {}) }
  const fits = PACK_IDS.filter((id) => PACKS[id].cues && inWindow(PACKS[id], o.today))
    .map((id) => ({ id, m: plain.match(PACKS[id].cues!) }))
    .filter((x): x is { id: PackId; m: RegExpMatchArray } => !!x.m)
    .sort((a, b) => PACKS[b.id].priority - PACKS[a.id].priority)
  if (fits.length) {
    const { id, m } = fits[0]
    const v = variantOf(PACKS[id], plain)
    return { id, why: `the video says “${m[0].trim()}”`, ...(v ? { variant: v } : {}) }
  }
  if (o.sale) return { id: 'sale', why: o.sale.source === 'offer' ? 'the brand’s offer is on' : 'the video talks about a sale' }
  return null
}

// ── WHERE IT GOES ON ONE VIDEO ──
export interface SeasonPlan {
  pack: string
  edge?: Array<{ kind: EdgeKind; from: number; to: number; colors: string[]; shape?: 'heart'; low?: boolean }>
  fall?: Array<{ shape: FallShape; from: number; to: number; n: number; area?: 'edges'; dir?: 'up'; size?: number; colors: string[] }>
  garland?: Array<{ kind: GarlandKind; from: number; to: number; colors: string[] }>
  sparkle?: Array<{ x: number; y: number; w: number; h: number; from: number; to: number; n: number; colors: string[] }>
  bursts?: Array<{ x: number; y: number; at: number; colors: string[] }>
}
export interface PackTitle { style: 'badge' | 'sash' | 'ticket' | 'ends' | 'pricetag' | 'confetti'; text: string; sub?: string; from: number; to: number; x?: number; y?: number; size?: number; color?: string; rotate?: number }
export interface PackResult {
  id: PackId
  /** Its name as shown, with the variant when one ("Holiday (Hanukkah)"). */
  name: string
  why: string
  season: SeasonPlan | null
  titles: PackTitle[]
  accent: string
  light: string
  /** What went on and when, in a member's words. */
  notes: string[]
}
const r2 = (x: number) => Math.round(x * 100) / 100
const fmt = (s: number) => `${s.toFixed(1)} s`
const overlaps = (a: Box, b: Box) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]
/** The first spot of these that keeps off the face on screen then. */
function clearSpot(faces: FaceSample[], from: number, to: number, spots: Array<{ x: number; y: number; half: number }>): { x: number; y: number } {
  const face = faces.length ? boxDuring(faces, from, to, 'face') : null
  for (const s of spots) if (!face || !overlaps([s.x - s.half, s.y - s.half * 0.56, 2 * s.half, 2 * s.half * 0.56], face)) return { x: s.x, y: s.y }
  return { x: spots[0].x, y: spots[0].y }
}

/** A pack laid onto one video: its windows (the hook, the call to action,
 *  between), as bold as the video's look, the product found in the face map
 *  for the sparkle, the face kept clear of fireworks and the sale's badge.
 *  Pure. */
export function packPlan(pick: PackPick, facts: SaleFacts | null, o: { seconds: number; hookEnd?: number | null; ctaFrom?: number | null; level: PackLevel; faces?: FaceSample[] }): PackResult {
  const def = PACKS[pick.id]
  const v = pick.variant ? def.variants?.find((x) => x.name === pick.variant) : undefined
  const faces = o.faces ?? []
  const end = Math.max(1, o.seconds)
  const hookTo = r2(Math.max(1.5, Math.min(4.5, end, o.hookEnd ?? 3)))
  let ctaFrom = o.ctaFrom != null && o.ctaFrom < end - 0.8 ? o.ctaFrom : Math.max(hookTo, end - 2.5)
  if (ctaFrom < hookTo) ctaFrom = hookTo
  const H = { from: 0, to: hookTo }, Ewin = { from: r2(ctaFrom), to: r2(end + 0.5) }, B = { from: hookTo, to: r2(ctaFrom) }
  const whole = { from: 0, to: r2(end + 0.5) }
  const bodyLong = B.to - B.from > 2
  const L = o.level
  const season: SeasonPlan = { pack: pick.id }
  const parts: string[] = []
  const where = (ws: Array<{ from: number }>) => (ws.length === 1 && ws[0] === whole ? 'all through' : ws.map((w) => (w === H ? 'on the hook' : w === Ewin ? 'at the end' : 'down the sides in between')).join(', ').replace(/, ([^,]*)$/, ' and $1'))
  // What falls or floats.
  if (def.fall) {
    const f = def.fall
    const n = (k: number) => Math.round(k * (f.shape === 'bat' || f.shape === 'leaf' ? 0.6 : 1))
    const piece = (w: { from: number; to: number }, k: number, edges = false) => ({ shape: f.shape, from: w.from, to: w.to, n: n(k), colors: f.colors, ...(edges ? { area: 'edges' as const } : {}), ...(f.dir ? { dir: f.dir } : {}), ...(f.size ? { size: f.size } : {}) })
    const ws = L === 'clean' ? [H] : bodyLong ? [H, B, Ewin] : [H, Ewin]
    season.fall = ws.map((w) => piece(w, w === H ? (L === 'bold' ? 28 : L === 'story' ? 22 : 16) : w === B ? (L === 'bold' ? 14 : 10) : (L === 'bold' ? 24 : 18), w === B))
    parts.push(`${def.fallWord ?? FALL_WORDS[f.shape]} ${where(ws)}`)
  }
  // The garland along the top.
  if (def.garland) {
    const ws = L === 'bold' ? [whole] : [H, Ewin]
    season.garland = ws.map((w) => ({ kind: def.garland!.kind, from: w.from, to: w.to, colors: v?.garland ?? def.garland!.colors }))
    parts.push(`${({ bulbs: 'string lights', lanterns: 'lanterns', hearts: 'a string of hearts', bunting: 'bunting', moons: 'crescent moons and stars', picado: 'papel picado' } as Record<GarlandKind, string>)[def.garland.kind]} along the top ${where(ws)}`)
  }
  // The edge.
  if (def.edge) {
    const e = { ...def.edge, ...(v?.edge ?? {}) }
    const hookKind = L === 'clean' ? undefined : e.hook
    const endKind = e.end ?? e.hook
    const list: NonNullable<SeasonPlan['edge']> = []
    const say: string[] = []
    const word = (k: EdgeKind) => def.edgeNames?.[k] ?? ({ stripe: 'a candy stripe', glow: 'a glow at the edges', ribbon: 'a gift ribbon', dash: 'a coupon edge', notebook: 'a notebook spiral', web: 'cobwebs and a spider', blooms: def.edge?.shape === 'heart' ? 'hearts in the corners' : 'flowers in the corners', frost: 'frosted corners', powder: 'clouds of colour in the corners' }[k])
    const colors = v?.edgeColors ?? e.colors
    if (hookKind) list.push({ kind: hookKind, from: H.from, to: H.to, colors, ...(e.shape ? { shape: e.shape } : {}) })
    if (endKind) list.push({ kind: endKind, from: Ewin.from, to: Ewin.to, colors, ...(e.shape ? { shape: e.shape } : {}) })
    if (hookKind && hookKind === endKind) say.push(`${word(hookKind)} on the hook and at the end`)
    else {
      if (hookKind) say.push(`${word(hookKind)} on the hook`)
      if (endKind) say.push(`${word(endKind)} at the end`)
    }
    // Flowers or hearts in the corners sit under a garland hanging along the top at the same time.
    for (const x of list) if (x.kind === 'blooms' && (season.garland ?? []).some((g) => g.from < x.to && x.from < g.to)) x.low = true
    if (list.length) { season.edge = list; parts.push(say.join(', ')) }
  }
  // Sparkle around the product where it is held up (the face map), once at Story, twice at Bold.
  if (def.sparkle && L !== 'clean') {
    const shots = faces.filter((s) => s.product).sort((a, b) => a.t - b.t)
    const first = shots.find((s) => s.t >= H.to - 0.5) ?? shots[0]
    const list: NonNullable<SeasonPlan['sparkle']> = []
    const at = (t: number) => { const b = boxDuring(faces, t, t + 1.8, 'product'); if (b) list.push({ x: r2(b[0] + b[2] / 2), y: r2(b[1] + b[3] / 2), w: r2(Math.max(0.2, b[2])), h: r2(Math.max(0.12, b[3])), from: r2(t), to: r2(Math.min(end, t + 1.8)), n: L === 'bold' ? 12 : 9, colors: v?.sparkle ?? def.sparkle! }) }
    if (first) at(first.t)
    if (L === 'bold') { const last = shots.filter((s) => s.t >= Ewin.from).pop(); if (last && (!first || last.t > first.t + 3)) at(last.t) }
    if (list.length) { season.sparkle = list; parts.push(`sparkle around the product at ${list.map((s) => fmt(s.from)).join(' and ')}`) }
  }
  // Fireworks, clear of the face.
  if (def.fireworks && L !== 'clean') {
    const go = (t: number) => {
      const a = clearSpot(faces, t, t + 1.4, [{ x: 0.3, y: 0.2, half: 0.22 }, { x: 0.2, y: 0.14, half: 0.2 }, { x: 0.75, y: 0.18, half: 0.2 }])
      const b = clearSpot(faces, t, t + 1.4, [{ x: 0.72, y: 0.26, half: 0.22 }, { x: 0.82, y: 0.16, half: 0.2 }, { x: 0.25, y: 0.18, half: 0.2 }])
      return [{ x: a.x, y: a.y, at: r2(t), colors: def.fireworks! }, { x: b.x, y: b.y, at: r2(t + 0.35), colors: def.fireworks! }]
    }
    const bursts = [...(L === 'bold' && bodyLong ? go(Math.max(0.3, H.to - 0.4)) : []), ...go(Ewin.from + 0.2)].filter((b) => b.at < end)
    if (bursts.length) { season.bursts = bursts; parts.push(`fireworks at ${[...new Set(bursts.filter((_, i) => i % 2 === 0).map((b) => fmt(b.at)))].join(' and ')}`) }
  }
  // THE SALE'S PIECES: only what the facts hold.
  const titles: PackTitle[] = []
  const saleNotes: string[] = []
  if (facts) {
    const color = def.saleColor
    const garlandAt = (t: number) => (season.garland ?? []).some((g) => t >= g.from && t < g.to)
    const badgeText = (): { text: string; sub?: string } | null => (facts.percent ? { text: `${facts.percent.n}%\nOFF`, ...(facts.percent.upTo ? { sub: 'UP TO' } : {}) } : facts.name ? { text: facts.name.split(' ').length >= 2 ? `${facts.name.split(' ').slice(0, Math.ceil(facts.name.split(' ').length / 2)).join(' ')}\n${facts.name.split(' ').slice(Math.ceil(facts.name.split(' ').length / 2)).join(' ')}` : facts.name } : null)
    // When it is said (Story and Bold, or Clean for a pack about the sale), unless the brand keeps sale words to the end.
    const midOk = !facts.endOnly && facts.saidAt != null && facts.saidAt < Ewin.from - 1 && (L !== 'clean' || def.saleFirst)
    if (midOk) {
      // Said during the hook: it waits for the hook's title to finish, when there is room after it.
      const said = facts.saidAt! < hookTo && Ewin.from - hookTo >= 1.6 ? hookTo : facts.saidAt!
      const from = r2(Math.max(0.2, said)), to = r2(Math.min(from + 2.6, Ewin.from - 0.1))
      const y = garlandAt(from) ? 0.22 : 0.17
      const spot = clearSpot(faces, from, to, [{ x: 0.77, y, half: 0.15 }, { x: 0.23, y, half: 0.15 }, { x: 0.5, y: 0.62, half: 0.17 }])
      if (facts.price) { titles.push({ style: 'pricetag', text: facts.price.now, sub: facts.price.was, from, to, x: spot.x, y: spot.y, size: 0.4 }); saleNotes.push(`the price tag ${facts.price.was} to ${facts.price.now} at ${fmt(from)}`) }
      else { const b = badgeText(); if (b) { titles.push({ style: 'badge', ...b, from, to, x: spot.x, y: spot.y, size: 0.28, color }); saleNotes.push(`the ${b.sub ? `${b.sub} ` : ''}${b.text.replace('\n', ' ')} badge at ${fmt(from)}`) } }
      if (L === 'bold' || (def.saleFirst && L === 'story')) titles.push({ style: 'confetti', text: 'confetti', from, to: r2(Math.min(to, from + 1.6)), x: spot.x, y: spot.y })
    }
    // At the end: the code, the end date; else the offer itself.
    const from = r2(Ewin.from + 0.25), to = Ewin.to
    const down = garlandAt(from) ? 0.03 : 0
    if (to - from > 0.8) {
      if (facts.code) { titles.push({ style: 'ticket', text: facts.code, sub: 'USE CODE', from, to, x: 0.5, y: r2(0.2 + down), size: 0.62, color }); saleNotes.push(`code ${facts.code} at the end`) }
      if (facts.ends) { titles.push({ style: 'ends', text: facts.ends, from: r2(from + 0.3), to, x: 0.5, y: r2((facts.code ? 0.31 : 0.22) + down), size: 0.048 }); saleNotes.push(`${facts.ends} at the end`) }
      if (!facts.code && !facts.ends && !midOk) {
        if (facts.price) { titles.push({ style: 'pricetag', text: facts.price.now, sub: facts.price.was, from, to, x: 0.5, y: r2(0.22 + down), size: 0.46 }); saleNotes.push(`the price tag ${facts.price.was} to ${facts.price.now} at the end`) }
        else { const b = badgeText(); if (b) { titles.push({ style: 'badge', ...b, from, to, x: 0.5, y: r2(0.22 + down), size: 0.34, color }); saleNotes.push(`the ${b.sub ? `${b.sub} ` : ''}${b.text.replace('\n', ' ')} badge at the end`) } }
      }
    }
    // A sash on the hook at Bold, when nothing hangs along the top.
    if (L === 'bold' && facts.name && !facts.endOnly && !garlandAt(0.3) && hookTo > 1.6) { titles.push({ style: 'sash', text: facts.name, from: 0.3, to: hookTo, x: 0.2, color: def.accent === '#f5c542' ? '#141414' : def.accent }); saleNotes.push(`a ${facts.name} sash on the hook`) }
  }
  const name = v ? `${def.name} (${v.name})` : def.name
  const notes: string[] = []
  if (parts.length) notes.push(`${name} look (${pick.why}): ${parts.join('; ')}.`)
  else notes.push(`${name} look (${pick.why}).`)
  if (saleNotes.length) notes.push(`The sale, from ${facts!.source === 'offer' ? 'the brand’s offer' : facts!.source === 'words' ? 'what is said' : 'the brand’s offer and what is said'}: ${saleNotes.join(', ')}.`)
  else if (def.saleFirst && !facts) notes.push('No sale shown: neither the video nor the brand’s offer gives a percent, a code, a price or the word sale.')
  if (facts?.left.length) notes.push(`Left out: ${facts.left.join('; ')}.`)
  const hasSeason = !!(season.fall || season.garland || season.edge || season.sparkle || season.bursts)
  return { id: pick.id, name, why: pick.why, season: hasSeason ? season : null, titles, accent: v?.accent ?? def.accent, light: v?.light ?? def.light, notes }
}

/** The pack on a look kit plan: its layer under the titles, the sale's
 *  pieces among them, and its colours on the captions, the end cue and the
 *  titles that wore the look's own colour. Pure. */
export function withPack(plan: Record<string, unknown> | null, res: PackResult | null, lookColor?: string | null): Record<string, unknown> | null {
  if (!plan || !res) return plan
  const next: Record<string, unknown> = { ...plan }
  if (res.season) next.season = res.season
  const mine = (Array.isArray(plan.titles) ? (plan.titles as Array<Record<string, unknown>>) : []).map((t) => {
    if (!lookColor) return t
    const out = { ...t }
    if (t.color === lookColor) out.color = t.style === 'highlight' ? res.light : res.accent
    if (t.accent === lookColor) out.accent = res.accent
    return out
  })
  const room = Math.max(0, 16 - res.titles.length)
  if (mine.length || res.titles.length) next.titles = [...mine.slice(0, room), ...res.titles]
  if (plan.cta && typeof plan.cta === 'object') next.cta = { ...(plan.cta as Record<string, unknown>), color: res.accent }
  if (Array.isArray(plan.cues)) next.cues = (plan.cues as Array<Record<string, unknown>>).map((c) => ({ ...c, color: res.accent }))
  if (plan.captions && typeof plan.captions === 'object') {
    const c = plan.captions as Record<string, unknown>
    next.captions = { ...c, color: captionColor(String(c.style || ''), res) }
  }
  return next
}

/** How light a colour is, 0 to 1. Pure. */
export function lightness(hex: string): number {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16)
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
}
/** The pack's colour for each caption style, so the words always read: karaoke lights the spoken words on a
 *  dark box (a light colour); word box puts white words on the colour (a dark one, else near black); boxed and
 *  pop pick their own ink. Pure. */
export function captionColor(style: string, res: Pick<PackResult, 'accent' | 'light'>): string {
  if (style === 'karaoke') return res.light
  if (style === 'wordbox') return lightness(res.accent) < 0.55 ? res.accent : '#141414'
  return res.accent
}

/** What is kept on the video about its pack (review_edits.info.placed.kit.pack). */
export interface PackKept { id: PackId; name: string; why: string; notes: string[]; sale: number }
export const keepPack = (res: PackResult): PackKept => ({ id: res.id, name: res.name, why: res.why, notes: res.notes, sale: res.titles.filter((t) => t.style !== 'confetti').length })

/** The pack on a finished video, as the video server says it went: drawn and
 *  what, or left out and why. Empty without a pack. Pure. */
export function packSaid(kept: PackKept | null | undefined, back: { drawn?: boolean; season?: unknown } | null | undefined, asked: { season: boolean }): string {
  if (!kept) return ''
  if (!back || !back.drawn) return ''
  if (asked.season && !(Array.isArray(back.season) && back.season.length)) return ` The ${kept.name} look was not drawn: MVP’s video server is being updated. Make the video again later to add it.`
  return ` ${kept.notes.join(' ')}`
}

/** WHO GETS EVENT PACKS: wherever the look kit is (Pro, the team and TRYBE
 *  MVP Plus, lib/trybe-plan lookKitOpen), once their Labs switch is open to
 *  Pro (Seb, 2026-12-10: "Open the [packs] to Pro and Plus"); admin only
 *  before. Pure. */
export function packsOpen(lookKitOpen: boolean, tier: unknown): boolean {
  return lookKitOpen && (previewOpenToPro('event_packs') || canUsePreview('event_packs', tier))
}
