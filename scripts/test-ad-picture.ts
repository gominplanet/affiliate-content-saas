/**
 * AD WATCH PICTURE MATCH (Seb, 2026-12-17: "Automatic picture match").
 *
 *  1. lib/ad-picture: the distance on sure bits, the match rules (close,
 *     clearly closest, one ID one video, one video one ID), what is said.
 *     The fixtures are fingerprints SCOUT's own code made in Chromium from
 *     MVP's public thumbnails (public/png/mvp-tn*.png, a tall tour frame):
 *     a crop and a recompression of one picture match it, the others do not.
 *  2. SCOUT's real fingerprint code from extension/background.js, run in
 *     Node on a fake canvas: the bit order, the mask, a flat picture.
 *  3. lib/ad-watch: the fingerprints as inputs, and the view: a picture
 *     match is amber ("its picture is one of your videos"), never green;
 *     one that agrees with the start of the video id proves the rule;
 *     several that differ, with none agreeing, say the rule is wrong and the
 *     guesses stop counting as known IDs.
 *  4. The wiring: SCOUT 1.74.0 asks for Facebook's image server in its own
 *     window, reads pictures with a deadline and no cookies, sends only
 *     fingerprints, and never after Meta stopped the browser; MVP saves the
 *     matches before the scan so the matched ads keep their picture.
 *
 * Run: npx tsx scripts/test-ad-picture.ts
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import vm from 'vm'
import {
  bitsApart, sureApart, picDistance, cleanPicHash, pictureMatches, pictureLine, cleanPicReport,
  PICTURE_MATCH, PICTURE_MARGIN, PICTURE_NEAR, PICTURE_RULE_MIN, type PicHash, type PicReport,
} from '../lib/ad-picture'
import { adWatchView, idCheckLine, pictureInputs, type AdRow, type BrandRow, type MyVideo, type AdCardIn } from '../lib/ad-watch'
import { metaLine } from '../lib/paid-link'
import { SCOUT_AD_PICTURES_MIN_VERSION, SCOUT_LATEST_VERSION, scoutAtLeast as scoutAtLeastV } from '../lib/scout-version'

let failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) console.log(`  ✓ ${name}`)
  else { failed++; console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail).slice(0, 600)}` : ''}`) }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
const DASH = /[\u2013\u2014]|\s-\s/

// Fingerprints made by SCOUT's adPicHashBitmap in Chromium (2026-12-17).
const FX: Record<string, PicHash> = {
  tn1: { f: '024e68e969f369a1795749a74dc7298367bb6bbb592975ab6939523a4d1a7d1b', fm: '0000ffdffffffffffffdfbbfffffffffefffffeffdffe7eff7fffbffffff9a8e', s: '422565e969aa698a25a649aa49e429d517d555dbe58ff1afb52fcc2d322ff22f', sm: '0000ffbfffffffff3ffd9fffffbffffff7f7efbf7fcd9ff9fdffbddfbffbfed1', ar: 1.67, flat: false },
  tn2: { f: '2f356b974bbe42216a192a13271176115ed35ed31cd37c837c8566aa154b3349', fm: '8001bfddbfdff7ffbfffffffffff9fffffffffffcdffffffefdff9ffdfffbdfd', s: '4fae668e6eadee2d6c272cb62d160d9618b628e658e2a8c258921c9389918b31', sm: '0040fff7f7dddffffffaffdfffdfdfffefffbfffdfffffff7fe73effff7fffff', ar: 1.711, flat: false },
  tn3: { f: '02732875c5618ca115e125b135e3c6a141a11ca107b17f376b472b472b276c35', fm: '80dffffffffffeffeffffffdffffb7fffefffdf7afeffeffffffffdfbecf00cd', s: '8d324556513a554d4b4c374ccbfa3e5c01dcd6cddf8cdd1a2d302d30ad0c380c', sm: '00ffdffffffffffefffffdfffdb5fdfffffbffffbffff9ebffffffdff7ff00bf', ar: 1.69, flat: false },
  tn4: { f: '7995628d62a9472f7b6773917719611931bb329d705d713d32df68b758bf3db7', fm: 'e003fbdffff9d9fbdfb7bff339fd4ffddd55dffdefddfeffffffeffbdff7d3f1', s: '458512854acd5b4a4f9a86c683032193878fc8c390b3c19b86e7c0c4e0dfb3df', sm: '0000fb9fefeffa5ffb4fe7becb6f7dffffffffff3fff3effbfff5ff7ffadef34', ar: 1.725, flat: false },
  tall: { f: '6c0738077b1f7587b6e23b8798c698ce98ce984e95e00fff0ff80ff804b803b8', fm: 'fc00b000a5f8df00721fff1edff77fff6ffdce7de761c0030000000019d80020', s: '6585f0e2260b3b8bd2d698c618ceb9ce88ce984e984e956085e00fff1fff0ff8', sm: '8d00800fee17fd96800f7ff77ff7dee97fffffd96ffdfe61e761400380000000', ar: 0.563, flat: false },
  // Meta-like copies: tn1 cut to a square, the tall frame cut to 4:5, tn2 half size at low quality.
  ad_tn1_sq: { f: '04f265e969aa698aa5a649aa49e429d517d555dbe58fb1afb52f8c2d322ff22f', fm: '0000ffbffffffffffffdbfffffbffffff7f7efefffed9ffbffffbdffbffbfef1', s: '04f265e969aa698aa5a649aa49e429d517d555dbe58fb1afb52f8c2d322ff22f', sm: '0000ffbffffffffffffdbfffffbffffff7f7efefffed9ffbffffbdffbffbfef1', ar: 1, flat: false },
  ad_tall_45: { f: '191f7587d40636033b8298c698c698ce88ce984e984e85e01ff70ff30ff00ff0', fm: '95f8ef00800bee177d9ed6e57ff7defd7ffdff7dde7de7614003000000000000', s: '6585f002360b3b8b90c698c698ceb9ce88ce984e984e95e08de01ff70ff70ff0', sm: '8d00800fee1ffd9e800f7ff77ff7dee97ffdff797f7df661f761400380000000', ar: 0.8, flat: false },
  ad_tn2_small: { f: '2f312b974bbe4a212a192a13271176115ed35ed31cd37c836c85668a154b3349', fm: '8101bfdd9f5ffeffbfffffffffffdfffffffffffcdfffffffffff9dfffffbdfd', s: '4fae668e6e8dee2d6c272cb62d162d9618b628e658e2a8c258929c9389918b31', sm: '0000fffff7dfffffbffeffdfffdfdfffcfffbfffdfffffffffef7effff7fffff', ar: 1.711, flat: false },
}

function main() {
  console.log('\n1. The match rules on real fingerprints')
  check('bits apart counts differing bits', bitsApart('00', 'ff') === 8 && bitsApart('0f', '0e') === 1 && bitsApart('a', 'a') === 0)
  check('only bits sure in both count, as a share of them', sureApart('f'.repeat(64), 'f'.repeat(64), '0'.repeat(64), 'f'.repeat(64)) === 1
    && sureApart('f'.repeat(64), '0'.repeat(32) + 'f'.repeat(32), '0'.repeat(32) + 'f'.repeat(32), 'f'.repeat(64)) === 0
    && sureApart('f'.repeat(64), 'f'.repeat(4) + '0'.repeat(60), '0'.repeat(64), 'f'.repeat(64)) === 1, 'too few sure bits: all 256 count')
  const d = (a: string, b: string) => Math.round(picDistance(FX[a], FX[b]) * 256)
  check('a square crop, a 4:5 crop and a half-size low quality copy are 0 apart from the picture', d('ad_tn1_sq', 'tn1') === 0 && d('ad_tall_45', 'tall') === 0 && d('ad_tn2_small', 'tn2') === 0, [d('ad_tn1_sq', 'tn1'), d('ad_tall_45', 'tall'), d('ad_tn2_small', 'tn2')])
  const others = ['tn1', 'tn2', 'tn3', 'tn4', 'tall'].flatMap((a) => ['tn1', 'tn2', 'tn3', 'tn4', 'tall'].filter((b) => b > a).map((b) => d(a, b)))
  check('different thumbnails in the same bold style are far apart (over 90 of 256)', Math.min(...others) > 90, others)
  check('the cutoffs sit far under the look-alikes', PICTURE_MATCH <= 0.06 && PICTURE_MARGIN >= 0.05 && PICTURE_NEAR < 0.2 && PICTURE_RULE_MIN === 3)
  const vids = ['tn1', 'tn2', 'tn3', 'tn4', 'tall'].map((k) => ({ submissionId: `sub-${k}`, h: FX[k] }))
  const r = pictureMatches([
    { libraryId: '1000000000001', trybeId: 'a1a1a1a1', h: FX.ad_tn1_sq },
    { libraryId: '1000000000002', trybeId: 'a1a1a1a1', h: FX.ad_tn1_sq },
    { libraryId: '1000000000003', trybeId: 'b2b2b2b2', h: FX.ad_tall_45 },
    { libraryId: '1000000000004', trybeId: 'c3c3c3c3', h: FX.ad_tn2_small },
  ], vids)
  check('each copy is matched to its own video, by ID, with all its ads', JSON.stringify(r.matches.map((m) => [m.trybeId, m.submissionId, m.ads.length])) === JSON.stringify([['a1a1a1a1', 'sub-tn1', 2], ['b2b2b2b2', 'sub-tall', 1], ['c3c3c3c3', 'sub-tn2', 1]]) && r.compared === 4 && r.conflicts === 0, r)
  check('an ad that is none of the videos matches nothing', pictureMatches([{ libraryId: '1000000000005', trybeId: 'd4d4d4d4', h: FX.tn4 }], vids.filter((v) => v.submissionId !== 'sub-tn4')).matches.length === 0)
  const twin = pictureMatches([{ libraryId: '1000000000006', trybeId: 'e5e5e5e5', h: FX.ad_tn1_sq }], [{ submissionId: 'x1', h: FX.tn1 }, { submissionId: 'x2', h: FX.tn1 }])
  check('two of your videos with the same thumbnail: close, but not said', twin.matches.length === 0 && twin.near === 1, twin)
  const split = pictureMatches([{ libraryId: '1000000000007', trybeId: 'f6f6f6f6', h: FX.ad_tn1_sq }, { libraryId: '1000000000008', trybeId: 'f6f6f6f6', h: FX.ad_tall_45 }], vids)
  check('one ID whose ads point at two videos is left out', split.matches.length === 0 && split.conflicts === 1, split)
  const two = pictureMatches([{ libraryId: '1000000000009', trybeId: '0a0a0a0a', h: FX.ad_tn1_sq }, { libraryId: '1000000000010', trybeId: '0b0b0b0b', h: FX.tn1 }], vids)
  check('one video two IDs point at: both left out', two.matches.length === 0 && two.conflicts === 2, two)
  const flat: PicHash = { ...FX.tn1, flat: true }
  const fl = pictureMatches([{ libraryId: '1000000000011', trybeId: '0c0c0c0c', h: flat }, { libraryId: '1000000000012', trybeId: 'nothexid', h: FX.ad_tn1_sq }], vids)
  check('a one colour picture and a malformed ID are never compared', fl.matches.length === 0 && fl.flat === 1 && fl.compared === 0, fl)
  check('a fingerprint from SCOUT is checked: bad hex out, missing masks count every bit', cleanPicHash({ f: 'zz', s: FX.tn1.s, ar: 1 }) === null && cleanPicHash({ ...FX.tn1, ar: 0 }) === null
    && cleanPicHash({ f: FX.tn1.f, s: FX.tn1.s, ar: 1.67 })?.fm === 'f'.repeat(64) && cleanPicHash(FX.tn1)?.sm === FX.tn1.sm)

  console.log('\n2. What is said after a brand\'s pictures')
  const rep = (o: Partial<PicReport>): PicReport => ({ adsTried: 25, adsRead: 25, thumbsTried: 33, thumbsRead: 33, notAllowed: false, hostsMissing: [], failed: {}, cut: false, ...o })
  const L = (o: Parameters<typeof pictureLine>[1]) => pictureLine("Gamblin' Golf", o)
  check('nothing to compare: nothing said', pictureLine('X', { report: rep({ adsTried: 0 }), result: null, thumbsKnown: 3, saved: null }) === null && pictureLine('X', { report: null, result: null, thumbsKnown: 3, saved: null }) === null)
  const lines = [
    L({ report: rep({}), result: null, thumbsKnown: 0, saved: null }),
    L({ report: rep({ notAllowed: true, adsRead: 0, thumbsRead: 0 }), result: null, thumbsKnown: 33, saved: null }),
    L({ report: rep({ hostsMissing: ['thumbs.example.net'], thumbsRead: 0, adsRead: 0 }), result: null, thumbsKnown: 33, saved: null }),
    L({ report: rep({ thumbsRead: 0, failed: { expired: 33 } }), result: null, thumbsKnown: 33, saved: null }),
    L({ report: rep({ adsRead: 23, failed: { 'too slow': 2 } }), result: { matches: [{ trybeId: 'a1a1a1a1', submissionId: 's', distance: 0, ads: ['1'] }], compared: 23, near: 2, conflicts: 1, flat: 0 }, thumbsKnown: 33, saved: 1 }),
    L({ report: rep({}), result: { matches: [], compared: 25, near: 0, conflicts: 0, flat: 0 }, thumbsKnown: 33, saved: null }),
    L({ report: rep({}), result: { matches: [{ trybeId: 'a1a1a1a1', submissionId: 's', distance: 0, ads: ['1'] }], compared: 25, near: 0, conflicts: 0, flat: 0 }, thumbsKnown: 33, saved: null, saveError: 'MVP could not be reached' }),
  ]
  check('no thumbnails from TRYBE is said as that', /TRYBE gave MVP no thumbnails of your videos here, so no picture was compared/.test(lines[0]?.text ?? ''), lines[0])
  check('Chrome not allowed is said, with what to do', /Chrome was not allowed.*Press Scan again and allow it/.test(lines[1]?.text ?? ''), lines[1])
  check('a thumbnail server SCOUT cannot read is named (the host only)', /kept on thumbs\.example\.net, which SCOUT cannot read pictures from yet/.test(lines[2]?.text ?? ''), lines[2])
  check('pictures that could not be read are never "no match"', /pictures were not compared\. SCOUT read 25 of 25 ad pictures and 0 of 33 thumbnails \(not read: 33 expired\)/.test(lines[3]?.text ?? '') && !/none is clearly/.test(lines[3]?.text ?? ''), lines[3])
  check('a compared brand says matched, close, left out and unread apart', /compared 23 brand-page ad pictures with 33 of your TRYBE thumbnails; 1 Trybe ID is on ads whose picture is one of your videos; 2 were close to one but not close enough to say; 1 left out because its pictures pointed at different videos; 2 pictures not read \(2 too slow\)\./.test(lines[4]?.text ?? '') && lines[4]?.tone === 'ok', lines[4])
  check('no match is said plainly', /none is clearly one of your videos\.$/.test(lines[5]?.text ?? '') && lines[5]?.tone === 'info', lines[5])
  check('matches that were not saved are said in red', /The matches were not saved: MVP could not be reached\./.test(lines[6]?.text ?? '') && lines[6]?.tone === 'bad', lines[6])
  check('no dashes in anything said', lines.every((l) => !l || !DASH.test(l.text)), lines.map((l) => l?.text))
  const cr = cleanPicReport({ adsTried: 3, adsRead: 2.4, thumbsTried: -1, failed: { expired: 2, bad: 'x' }, hostsMissing: ['ok.example.com', 'https://x/y'], notAllowed: true })
  check('SCOUT\'s report is checked', !!cr && cr.adsRead === 2 && cr.thumbsTried === 0 && cr.failed.expired === 2 && !('bad' in cr.failed) && cr.hostsMissing.join() === 'ok.example.com' && cr.notAllowed, cr)

  console.log('\n3. SCOUT\'s own fingerprint code, on a fake canvas')
  const B = read('extension/background.js')
  const start = B.indexOf('function adPicHashBitmap(bmp) {')
  const end = B.indexOf('\n// One picture read and fingerprinted', start)
  check('SCOUT has the fingerprint code', start > 0 && end > start)
  type Img = { width: number; height: number; px: Float64Array }
  class FakeCanvas implements Img {
    width: number; height: number; px: Float64Array
    constructor(w: number, h: number) { this.width = w; this.height = h; this.px = new Float64Array(w * h * 4) }
    getContext() {
      const self = this
      return {
        imageSmoothingEnabled: true, imageSmoothingQuality: 'high',
        clearRect() { self.px.fill(0) },
        drawImage(src: Img, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) {
          const N = 4
          for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
            const acc = [0, 0, 0, 0]
            for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
              const X = Math.min(src.width - 1, Math.floor(sx + ((x + (i + 0.5) / N) * sw) / dw))
              const Y = Math.min(src.height - 1, Math.floor(sy + ((y + (j + 0.5) / N) * sh) / dh))
              for (let c = 0; c < 4; c++) acc[c] += src.px[(Y * src.width + X) * 4 + c]
            }
            for (let c = 0; c < 4; c++) self.px[((dy + y) * self.width + dx + x) * 4 + c] = acc[c] / (N * N)
          }
        },
        getImageData(x: number, y: number, w: number, h: number) { return { data: Uint8ClampedArray.from(self.px.slice(0, w * h * 4)) } },
      }
    }
  }
  const ctx = vm.createContext({ OffscreenCanvas: FakeCanvas, Math })
  vm.runInContext(B.slice(start, end), ctx)
  const hashOf = (ctx as unknown as { adPicHashBitmap: (b: Img) => (PicHash & { fm: string; sm: string }) | null }).adPicHashBitmap
  const img = (w: number, h: number, grey: (x: number, y: number) => number): Img => {
    const px = new Float64Array(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = grey(x, y); const o = (y * w + x) * 4; px[o] = px[o + 1] = px[o + 2] = v; px[o + 3] = 255 }
    return { width: w, height: h, px }
  }
  const up = hashOf(img(170, 160, (x) => x * 1.5))
  check('brighter to the right: every bit set, every bit sure', up?.f === 'f'.repeat(64) && up?.fm === 'f'.repeat(64) && up?.flat === false, up)
  const down = hashOf(img(170, 160, (x) => 255 - x * 1.5))
  check('darker to the right: no bit set, every bit sure', down?.f === '0'.repeat(64) && down?.fm === 'f'.repeat(64), down)
  const step = hashOf(img(170, 160, (x) => (x < 10 ? 0 : 200)))
  check('one step after the first column: the first bit of each row, and only it sure (bit order)', step?.f === '8000'.repeat(16) && step?.fm === '8000'.repeat(16), step)
  const flatImg = hashOf(img(170, 160, () => 120))
  check('one colour is flat, and no bit is sure', flatImg?.flat === true && flatImg?.fm === '0'.repeat(64), flatImg)
  const tall = hashOf(img(540, 960, (x, y) => (y * 0.2 + x * 0.3) % 255))
  check('a tall picture keeps its shape, and is shrunk in halves first', tall?.ar === 0.563 && /^[0-9a-f]{64}$/.test(tall?.s ?? '') && /^[0-9a-f]{64}$/.test(tall?.sm ?? ''), tall)
  check('no picture size at all: no fingerprint', hashOf({ width: 0, height: 10, px: new Float64Array(0) }) === null)

  console.log('\n4. The fingerprints into Ad Watch, and the view')
  const cards: AdCardIn[] = [
    { id: '111111111111111', header: 'NOBL', started: null, links: ['https://nobltravel.com/?trybe=a1a1a1a1'], text: null, cta: null, media: 'https://scontent.xx.fbcdn.net/a.jpg', grouped: null, via: 'page', pageHref: null },
    { id: '222222222222222', header: 'Someone with NOBL', started: null, links: ['https://nobltravel.com/?trybe=b2b2b2b2'], text: null, cta: null, media: null, grouped: null, via: 'page', pageHref: null },
    { id: '333333333333333', header: 'NOBL', started: null, links: ['https://nobltravel.com/'], text: null, cta: null, media: null, grouped: null, via: 'page', pageHref: null },
  ]
  const raw = { ads: [{ id: '111111111111111', h: FX.ad_tn1_sq }, { id: '222222222222222', h: FX.ad_tn1_sq }, { id: '333333333333333', h: FX.ad_tn1_sq }, { id: '999999999999999', h: FX.ad_tn1_sq }, { id: '111111111111111', h: { f: 'bad' } }], thumbs: [{ sid: 'sub-1', h: FX.tn1 }, { sid: '', h: FX.tn2 }, { sid: 'sub-2', h: null }] }
  const inp = pictureInputs(raw, cards, ['Gomin Planet'])
  check('only the brand\'s own ads with a Trybe ID, once each, and only good thumbnails', inp.ads.length === 1 && inp.ads[0].trybeId === 'a1a1a1a1' && inp.videos.length === 1 && inp.videos[0].submissionId === 'sub-1', inp)

  const now = Date.parse('2026-12-17T12:00:00Z')
  const brand: BrandRow = { brandKey: 't:nobl', brandId: 'nobl', name: 'NOBL', pageIds: ['1'], lastScannedAt: '2026-12-17T10:00:00Z', prevScannedAt: null, read: 100, expected: null, complete: true, incompleteWhy: null, creatorAds: 50, creatorAdsWithId: 50, paysOnSpend: false, notConnected: false, otherAdvertisers: [] }
  const ad = (id: string, trybe: string, kind: AdRow['kind'] = 'brand-only'): AdRow => ({ libraryId: id, brandKey: 't:nobl', brandName: 'NOBL', pageId: '1', header: kind === 'brand-only' ? 'NOBL' : 'Gomin Planet with NOBL', kind, startedOn: '2026-12-01', firstSeenAt: '2026-12-17T10:00:00Z', lastSeenAt: '2026-12-17T10:00:00Z', stoppedOn: null, landingUrl: `https://nobltravel.com/?trybe=${trybe}`, landingDomain: 'nobltravel.com', trybeVideoId: trybe, adText: null, cta: null, mediaUrl: 'https://scontent.xx.fbcdn.net/a.jpg', foundBy: 'page', grouped: null })
  const vid = (trybeId: string, from: MyVideo['from'], sub: string): MyVideo => ({ trybeId, from, submissionId: sub, brandId: 'nobl', brandName: 'NOBL', product: 'Carry-on', thumbnail: null })
  // Three videos known only by the start of their id; one ad matched by picture whose ID is not that start.
  const guesses = [vid('5d1c2b3a', 'id-start', '5d1c2b3a-1111-4000-8000-000000000001'), vid('6e2d3c4b', 'id-start', '6e2d3c4b-2222-4000-8000-000000000002'), vid('7f3e4d5c', 'id-start', '7f3e4d5c-3333-4000-8000-000000000003')]
  const one = adWatchView([ad('100000000000001', 'a1a1a1a1'), ad('100000000000002', 'ffff0000')], [brand], [...guesses, vid('a1a1a1a1', 'picture', '5d1c2b3a-1111-4000-8000-000000000001')], { memberNames: ['Gomin Planet'], now })
  const shown = one.ads.find((a) => a.libraryId === '100000000000001')
  check('an ad matched by picture is yours, in amber, never green', shown?.rule === 'trybe-id' && shown?.idState === 'picture' && one.totals.pictured === 1 && one.totals.withMyId === 0, shown)
  check('the brand line and the alert say it was matched by picture, not confirmed', /whose picture is one of your videos, so its Trybe ID is taken as yours, which TRYBE has not confirmed/.test(one.brands[0].note) && one.alerts.some((a) => a.kind === 'brand-page' && /because its picture is one of your videos; TRYBE has not confirmed its ID/.test(a.next)), [one.brands[0].note, one.alerts.map((a) => a.next)])
  check('an ad matched by picture is never counted as missing your ID', one.totals.active === 1 && one.totals.active - one.totals.withMyId - one.totals.learned - one.totals.pictured - one.totals.hidden === 0)
  check('guesses are counted apart from the IDs known', one.totals.guessedIds === 3 && one.totals.picturedIds === 1 && one.totals.myVideoIds === 1, one.totals)
  check('the Paid link check line counts it as unsure, not unpaid', metaLine({ active: 1, withMyId: 0, pictured: 1, scanned: true }, 'NOBL').tone === 'none' && /brand.s own ad whose picture is one of your videos/.test(metaLine({ active: 1, withMyId: 0, pictured: 1, scanned: true }, 'NOBL').text))
  check('one picture match that differs from the guess is not enough to call the rule wrong', one.idCheck.ruleWrong === false && one.idCheck.pictureDiffer === 1 && /MVP knows 1 of your Trybe IDs by picture/.test(idCheckLine(one.idCheck)?.text ?? ''), [one.idCheck, idCheckLine(one.idCheck)])
  const wrongVids = [...guesses, vid('a1a1a1a1', 'picture', guesses[0].submissionId), vid('b2b2b2b2', 'picture', guesses[1].submissionId), vid('c3c3c3c3', 'picture', guesses[2].submissionId)]
  const wrong = adWatchView([ad('100000000000001', 'a1a1a1a1'), ad('100000000000003', 'b2b2b2b2'), ad('100000000000004', 'c3c3c3c3')], [brand], wrongVids, { memberNames: ['Gomin Planet'], now })
  const wl = idCheckLine(wrong.idCheck)
  check(`${PICTURE_RULE_MIN} picture matches that differ, none agreeing: the start of the id is not the link, and the guesses stop counting`, wrong.idCheck.ruleWrong === true && wrong.totals.guessedIds === 0 && wrong.totals.myVideoIds === 3 && /3 brand-page ads whose pictures are your videos carry Trybe IDs that are not the start of those videos' TRYBE ids/.test(wl?.text ?? '') && wl?.ok === false, [wrong.idCheck, wrong.totals, wl])
  const agree = adWatchView([ad('100000000000005', '5d1c2b3a')], [brand], [...guesses.slice(1), vid('5d1c2b3a', 'picture', guesses[0].submissionId)], { memberNames: ['Gomin Planet'], now })
  const al = idCheckLine(agree.idCheck)
  check('a picture match whose ID is the start of that video\'s id proves the rule', agree.idCheck.provenBy === 'picture' && agree.idCheck.proven === true && agree.totals.guessedIds === 0 && /Your Trybe link IDs are proven\. A brand-page ad whose picture is one of your videos carries the first 8 characters of that video's TRYBE id/.test(al?.text ?? '') && al?.ok === true, [agree.idCheck, al])
  check('a picture match never makes a brand firm, so no other ID turns red', adWatchView([ad('100000000000006', 'a1a1a1a1'), ad('100000000000007', '0f0f0f0f', 'partnership-mine')], [brand], [vid('a1a1a1a1', 'picture', 's1')], { memberNames: ['Gomin Planet'], now }).ads.find((a) => a.libraryId === '100000000000007')?.idState !== 'other')
  check('nothing said in the view has a dash', [one.brands[0].note, ...one.alerts.map((a) => a.next), wl?.text, al?.text].every((t) => !t || !DASH.test(t)))

  console.log('\n5. The wiring')
  const MF = JSON.parse(read('extension/manifest.json')) as { version: string; optional_host_permissions: string[]; host_permissions: string[]; permissions: string[] }
  check('SCOUT 1.74.0 or newer everywhere, and pictures need 1.74.0', SCOUT_LATEST_VERSION === MF.version && scoutAtLeastV(MF.version, '1.74.0') && SCOUT_AD_PICTURES_MIN_VERSION === '1.74.0')
  check('Facebook\'s image server is optional, asked for, never assumed', MF.optional_host_permissions.includes('https://*.fbcdn.net/*') && !MF.host_permissions.some((h) => /fbcdn/.test(h)) && !MF.permissions.includes('<all_urls>'))
  const PA = read('extension/pics-allow.js')
  check('the allow window asks only for hosts the manifest lists as optional, on a click', /optional_host_permissions/.test(PA) && /LISTED\.indexOf\(o\) >= 0/.test(PA) && /chrome\.permissions\.request\(\{ origins: ORIGINS \}/.test(PA) && /SCOUT_PICS_ALLOW_RESULT/.test(PA) && /pics-allow\.html/.test(B))
  check('the allow window says no picture is sent or kept', /No picture is sent to MVP or kept/.test(read('extension/pics-allow.html')))
  check('each picture is read with a deadline, no cookies and no referrer', /const timer = setTimeout\(\(\) => ctl\.abort\(\), AD_PIC_FETCH_MS\)/.test(B) && /credentials: 'omit', referrerPolicy: 'no-referrer'/.test(B) && /AD_PIC_MS = 4 \* 60000/.test(B))
  check('only the brand\'s own cards with a Trybe link are read, partnerships never', /c\.links\.some\(\(l\) => trybeRe\.test\(String\(l \|\| ''\)\)\) && !\/\\swith\\s\/i\.test\(String\(c\.header \|\| ''\)\)/.test(B))
  check('only fingerprints go back to MVP, never a picture or its address', /p\.ads\.push\(\{ id: c\.id, h: r\.h \}\)/.test(B) && /p\.thumbs\.push\(\{ sid: t\.sid\.slice\(0, 80\), h: r\.h \}\)/.test(B) && !/p\.ads\.push\(\{[^}]*media/.test(B))
  check('pictures are never read after Meta stopped the browser, or once MVP\'s page has gone', /if \(!stop\(\) && Array\.isArray\(brand && brand\.pictures\) && brand\.pictures\.length\)/.test(B))
  check('a refusal is remembered for six hours, so a scan does not ask at every brand', /AD_PIC_ASK_AGAIN_MS = 6 \* 3600000/.test(B) && /if \(!granted\) _adPicDeclinedAt = Date\.now\(\)/.test(B))
  const C = read('components/labs/TrybeAdWatch.tsx')
  check('MVP saves the matches before the scan, so the matched ads keep their picture', C.indexOf('const pictures = await keepPictures(t, res, cards, thumbs)') > 0 && C.indexOf('const pictures = await keepPictures(t, res, cards, thumbs)') < C.indexOf("const saved = await sendScan"), 'order')
  check('the matches are saved as picture IDs with their video', /from: 'picture', submissionId: m\.submissionId/.test(C) && /action: 'thumbs', brandId: t\.brandId, name: t\.name/.test(C))
  check('an older SCOUT is said once, and no picture is sent to it', /does not compare pictures yet/.test(C) && /picturesReady \? brand : \{ name: brand\.name, pageIds: brand\.pageIds, findPage: brand\.findPage \}/.test(read('lib/extension-frame.ts')))
  const AR = read('app/api/ad-watch/route.ts')
  check('the route keeps picture IDs below links, above guesses, and never moves an ID to another video', /rank = \{ link: 0, 'short-id': 1, picture: 2, 'id-start': 3, ad: 4 \}/.test(AR) && /!\(r\.id_from === 'picture' && keptSub\.get\(r\.trybe_id\) && keptSub\.get\(r\.trybe_id\) !== r\.submission_id\)/.test(AR) && /v\.id_from === 'picture' \? v\.id_from/.test(AR))
  check('the thumbnails action hands back one per video, at most 400, by brand', /if \(action === 'thumbs'\)/.test(AR) && /thumbs\.length >= 400/.test(AR) && /seen\.has\(r\.submission_id\)/.test(AR))
  check('a video\'s thumbnail as TRYBE gave it on the latest read comes before one a picture match saved', /const fresh = \(r: \{ id_from: string \}\) => \(r\.id_from === 'picture' \|\| r\.id_from === 'ad' \? 1 : 0\)/.test(AR) && /for \(const r of \[\.\.\.v\.rows\]\.sort\(\(x, y\) => fresh\(x\) - fresh\(y\)\)\)/.test(AR))
  check('TRYBE\'s image server (cdn.jointrybe.com) is covered by the TRYBE access SCOUT already asks for, so only Facebook\'s needs a new OK', MF.optional_host_permissions.includes('https://*.jointrybe.com/*'))
  check('the store notes say what 1.74.0 reads and that no picture leaves the browser', /(Latest release|Previous): \*\*1\.74\.0\*\*/.test(read('extension/CHROME-WEB-STORE.md')) && /no picture leaves the browser and none is kept/.test(read('extension/CHROME-WEB-STORE.md')))

  if (failed) { console.log(`\n❌ ad-picture: ${failed} failed`); process.exit(1) }
  console.log('\n✅ ad-picture: SCOUT fingerprints pictures in the browser, a copy of one of your videos matches it and nothing else does, and a picture match is amber, never confirmed')
}

main()
