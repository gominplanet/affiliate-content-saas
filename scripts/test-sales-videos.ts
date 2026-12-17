// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WATCH IT WORK ON THE SALES PAGE (components/landing/islands SalesVideosSection;
// Seb, 2026-10-17: "change the mvp affiliate sales page to add some youtube
// videos in there so people have more knowledge of what is being offered").
//
// What it holds: the walkthrough first, then one video per feature, each a
// real MVP Affiliate channel video; nothing from YouTube loads until a visitor
// presses play; the captions are ours, plain, with no dashes or year; the
// section is on the page and in its navigation.
import { existsSync, readFileSync } from 'node:fs'
import { SALES_VIDEOS } from '../components/landing/islands'

const fails: string[] = []
const check = (name: string, ok: boolean | undefined, detail?: unknown) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (f: string) => readFileSync(f, 'utf8')

check('the walkthrough first, then six feature videos', SALES_VIDEOS.length === 7 && SALES_VIDEOS[0].tag === 'Start here' && /walkthrough/i.test(SALES_VIDEOS[0].caption))
check('every video is a YouTube id, used once', SALES_VIDEOS.every(v => /^[A-Za-z0-9_-]{11}$/.test(v.id)) && new Set(SALES_VIDEOS.map(v => v.id)).size === SALES_VIDEOS.length)
// Read on 2026-12-17 (vidIQ transcripts): what plays from the page never
// shows editing clips by hand, the old Studio tier, or a free tier without a card.
const byTag = (t: string) => SALES_VIDEOS.find((v) => v.tag === t)
check('Bulk Amazon upload starts at Liftoff, after the Premiere editing', byTag('Bulk Amazon upload')?.start === 386)
check('the walkthrough starts at the dashboard, after it calls Pro the top of several tiers', (byTag('Start here')?.start ?? 0) >= 227 && (byTag('Start here')?.start ?? 999) <= 232)
check('Social Launch Kit and MVP Finder stop before the old tiers', (byTag('Social Launch Kit')?.end ?? 0) > 0 && (byTag('Social Launch Kit')?.end ?? 999) <= 495 && (byTag('MVP Finder')?.end ?? 0) > 0 && (byTag('MVP Finder')?.end ?? 9999) <= 1210)
check('the player passes start and end to YouTube', /\$\{start \? `&start=\$\{start\}` : ''\}\$\{end \? `&end=\$\{end\}` : ''\}/.test(readFileSync('components/landing/islands.tsx', 'utf8')))
check('captions and tags are plain words: no dashes, no year', SALES_VIDEOS.every(v => !/[–—|]| - /.test(v.caption + v.tag) && !/\b20\d\d\b/.test(v.caption)))
const ISL = read('components/landing/islands.tsx')
const SEC = ISL.slice(ISL.indexOf('/** WATCH IT WORK'))
check('nothing from YouTube loads until play is pressed, then from youtube-nocookie', /\{playing \? \(\s*<iframe/.test(SEC) && /youtube-nocookie\.com\/embed\/\$\{id\}/.test(SEC) && /'lazy'/.test(SEC))
const PAGE = read('app/page.tsx')
check('the section is on the sales page, after the features, and in its navigation', PAGE.indexOf('<SalesVideosSection />') > PAGE.indexOf('<FeaturesGridCondensed />') && PAGE.indexOf('<FeaturesGridCondensed />') > 0 && /\{ label: 'Videos', href: '#videos' \}/.test(PAGE) && /id="videos"/.test(SEC))
// The walkthrough moved to the hero (Seb, 2026-10-18), so the section below
// holds the six feature videos and does not show it a second time.
// THE HERO TOUR (Seb, 2026-12-07): the 68 second tour in the hero, the
// walkthrough one press away, and the walkthrough again from the price change
// on, because the tour's last line is the price lock.
check('the hero plays the short tour, wide and upright, only the cover loading until play',
  /<source src=\{`\$\{HERO_TOUR\}-wide\.mp4`\}/.test(ISL) && /<source src=\{`\$\{HERO_TOUR\}-tall\.mp4`\}/.test(ISL)
    && (ISL.match(/preload="none" poster=\{`\$\{HERO_TOUR\}-(wide|tall)\.jpg`\}/g) || []).length === 2 && /<HeroVideo \/>/.test(PAGE)
    && ['wide', 'tall'].every((k) => ['mp4', 'jpg'].every((x) => existsSync(`public/videos/mvp-tour-${k}.${x}`))))
check('the walkthrough is one press away, says it is a YouTube video, and plays without a second press',
  /onClick=\{\(\) => setWalkthrough\(true\)\}/.test(ISL) && /Watch the full walkthrough instead \(a YouTube video\)/.test(ISL)
    && /startPlaying=\{walkthrough\}/.test(ISL) && /useState\(!!startPlaying\)/.test(ISL) && /loading=\{eager \? 'eager' : 'lazy'\}/.test(ISL))
// The tour's ending says Pro's price: $199 and the March 15 lock until 2026-12-16 (the walkthrough stood in
// for a day once the rise was cancelled), $99 since 2026-12-17, so it plays while Pro is $99.
check('the hero tour plays while Pro is $99, as its ending says; otherwise the walkthrough',
  /if \(!PRO_99_LIVE \|\| walkthrough\) return <SalesVideo \{\.\.\.SALES_VIDEOS\[0\]\} big eager/.test(ISL) && /import \{ PRO_99_LIVE \} from '@\/lib\/price-schedule'/.test(ISL))
check('and the section below does not repeat it', /const rest = SALES_VIDEOS\.slice\(1\)/.test(SEC) && !/SALES_VIDEOS\[0\]\} big \/>|\{\.\.\.first\} big/.test(SEC.slice(SEC.indexOf('export function SalesVideosSection'))))
check('a link to the whole channel', /https:\/\/www\.youtube\.com\/@MVPaffiliate\/videos/.test(SEC) && /More on the MVP Affiliate channel/.test(SEC))

if (fails.length) { console.error('sales-videos failed:\n - ' + fails.join('\n - ')); process.exit(1) }
console.log('✅ sales-videos: the MVP tour in the hero with the walkthrough one press away, six feature videos below, click to play, nothing from YouTube loaded before')
