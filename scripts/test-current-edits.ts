// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// CURRENT EDITS (Seb, 2026-12-02: "I just finished creating on the phone all
// of my talking head and B-roll ... why would I have to click on Video Builder
// and then the brand and then the product all over again if I've already done
// that on the phone? ... a submenu says current edits, maybe with a little
// notification number. Maybe if I have one video waiting or one brand waiting
// or two brand waitings").

import { readFileSync } from 'node:fs'
import { currentEdits, editWords, editWhen, type ProjectLite } from '../lib/current-edits'
import type { CutJob } from '../lib/voice-split'
import { GROUPS_V3 } from '../components/labs/TrybeNav'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

const NOW = Date.UTC(2026, 11, 2, 20)
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString()
const P1 = '11111111-1111-1111-1111-111111111111', P2 = '22222222-2222-2222-2222-222222222222', P3 = '33333333-3333-3333-3333-333333333333'
const projects: ProjectLite[] = [
  { id: P1, brand_id: 'vincero1', brand_name: 'Vincero', product: 'Birthstone Bracelet', video_type: 'talking', scripts: { hooks: [] }, updated_at: ago(1) },
  { id: P2, brand_id: 'chefp001', brand_name: 'Chef Preserve', product: 'Vacuum Sealer', video_type: 'voiceover', scripts: null, updated_at: ago(3) },
]
const job = (projectId: string, h: number, kinds: string[], extra: Partial<CutJob> = {}): { id: string; job: CutJob } => ({
  id: `${projectId}-${h}-${kinds.join('')}`,
  job: { userId: 'u', projectId, state: 'done', at: ago(h), own: '', missing: [], words: '', phone: true, parts: kinds.map((k, i) => ({ label: `${k[0].toUpperCase()}${i + 1}`, kind: k as 'hook', heard: '', start: 0, end: 1, url: 'https://x/y.mp4' })), ...extra },
})
const jobs = [
  job(P1, 2, ['hook', 'hook', 'body', 'body', 'cta', 'cta'], { recorded: true }),
  job(P1, 1, ['broll', 'broll', 'broll']),
  job(P2, 5, ['hook', 'body', 'cta']),
  job(P2, 0.5, [], { state: 'cutting' }),
  job(P1, 3, ['hook'], { used: true }),
  job(P1, 4, ['hook'], { state: 'failed' }),
  // Cutting for 2 hours: the server lost it, so it is not waiting.
  job(P2, 2, [], { state: 'cutting' }),
  job(P1, 24 * 8, ['hook']),
  job(P3, 1, ['hook']),
  job(P1, 1, ['hook'], { phone: false }),
]
const list = currentEdits(jobs, projects, NOW)
check('one line per set with something from the phone, the latest first; a set not yours is left out', list.map((e) => e.brandName).join() === 'Chef Preserve,Vincero', list.map((e) => e.brandName))
const v = list.find((e) => e.projectId === P1)!
check('what waits is counted: hooks, bodies, CTAs and B-roll, from every take not yet used', v.hooks === 2 && v.bodies === 2 && v.ctas === 2 && v.broll === 3 && v.takes === 2, v)
check('used, failed, older than 7 days and not from the phone are not counted', v.takes === 2)
const c = list.find((e) => e.projectId === P2)!
check('a take still being cut is said; one cut for more than 45 minutes is a failure, not waiting', c.cutting && c.takes === 2 && c.hooks === 1, c)
check('how it was filmed and whether it has its script come from the set', v.videoType === 'talking' && v.hasScript && c.videoType === 'voiceover' && !c.hasScript)
check('kept until 7 days after the oldest waiting thing', v.keepUntil === new Date(Date.parse(ago(2)) + 7 * 86_400_000).toISOString(), v.keepUntil)
check('what waits, in words', editWords(v) === '2 hooks, 2 bodies, 2 CTAs and 3 B-roll clips from your phone' && editWords(c) === '1 hook, 1 body and 1 CTA from your phone, and a take MVP is still cutting into parts', [editWords(v), editWords(c)])
check('when it came and how long it is kept, in words', editWhen(v, NOW) === 'Sent an hour ago. Kept until Dec 9.', editWhen(v, NOW))
check('nothing from the phone gives an empty list', currentEdits([], projects, NOW).length === 0)

// ── WIRED ──
const videos = GROUPS_V3.find((g) => g.id === 'videos')!
check('Current edits is first under Videos, with its number', videos.items[0].label === 'Current edits' && videos.items[0].tabs.join() === 'edits' && videos.items[0].count === 'edits')
const NAV = read('components/labs/TrybeNav.tsx')
check('the number shows on the page button and on Videos, only where the Video Builder is open', /it\.count === 'edits' && studio( && !editingOff)? \? edits : 0/.test(NAV) && /studio( && !editingOff)? && g\.items\.some\(\(it\) => it\.count === 'edits'\) && edits > 0 && <UnreadDot n=\{edits\} what="edits" \/>/.test(NAV) && /!it\.tabs\.includes\('studio'\) && !it\.tabs\.includes\('edits'\)/.test(NAV))
const API = read('app/api/labs/trybe-studio/route.ts')
check('the server lists only this creator’s phone takes, and their own sets', /if \(action === 'current_edits'\)/.test(API) && /\.eq\('value->>userId', g\.userId\)\.eq\('value->>phone', 'true'\)/.test(API) && /from\('studio_projects'\)\.select\('id, brand_id, brand_name, product, video_type, scripts, updated_at'\)\.eq\('user_id', g\.userId\)\.in\('id', ids\)/.test(API))
const OUT = read('components/labs/TrybeOutreach.tsx')
check('the page opens a set in the Video Builder at Make; the number is read on opening and every 3 minutes', /setStudioStart\(\(p\) => \(\{ brandId: e\.brandId, brand: e\.brandName, product: e\.product, n: \(p\?\.n \?\? 0\) \+ 1, step: 'make', takePhone: true \}\)\); go\('studio'\)/.test(OUT) && /edits=\{editsWaiting\}/.test(OUT) && /window\.setInterval\(read, 180_000\)/.test(OUT) && /<TrybeCurrentEdits onCount=\{setEditsWaiting\}/.test(OUT))
const ST = read('components/labs/TrybeStudio.tsx')
check('the Video Builder opens the set at Make and takes in what the phone sent', /if \(ok && start\.step\) \{ setFromPhone\(!!start\.takePhone\); setStep\(start\.step\) \}/.test(ST) && /<TrybeStudioVideos takeAll=\{fromPhone\}/.test(ST) && /<StudioMixer key=\{voiceover \? 'voiceover' : 'talking'\} takeAll=\{takeAll\}/.test(read('components/labs/TrybeStudioVideos.tsx')))
const MIX = read('components/labs/StudioMixer.tsx')
check('the mixer puts every ready take into its columns at once, said in one line; one still cutting stays offered', /const ready = phoneTakes\.filter\(\(t\) => t\.state === 'done' && t\.parts\.some\(\(p\) => p\.url\)\)/.test(MIX) && /for \(const t of ready\) void takePhone\(t, true, true\)/.test(MIX) && /Everything your phone sent is in its columns/.test(MIX))
const PAGE = read('components/labs/TrybeCurrentEdits.tsx')
check('the page says what waits, how it was filmed, its script, when, and nothing waiting plainly', /editWords\(e\)/.test(PAGE) && /editWhen\(e\)/.test(PAGE) && /Make the videos/.test(PAGE) && /Nothing from your phone is waiting/.test(PAGE) && /MVP could not read what your phone sent/.test(PAGE))
const PHONE = read('components/labs/TrybePhone.tsx')
check('the phone points to Current edits on the computer', /open <b>Videos, Current edits<\/b>/.test(PHONE) && /open Videos, Current edits there and press Make the videos/.test(PHONE) && /Then Current edits on your computer/.test(PHONE))

for (const f of ['lib/current-edits.ts', 'components/labs/TrybeCurrentEdits.tsx']) {
  const code = read(f).split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')
  check(`${f}: no long dashes in what members read`, !/[–—]/.test(code))
}

if (failures.length) { console.error(`current edits: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('current edits: every set the phone sent under Videos with its number, one press to Make with everything in its columns')
