// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A WHOLE VIDEO IN ONE TAKE, ADDED ON A VIDEO BUILDER SET'S PAGE (Seb,
// 2026-12-03: "I added the talking head and then some broll and then nothing
// else happens and the broll even disappears"). The set's page lists its own
// videos (?project=), but the one-take upload sent only the brand: the video
// was uploaded and made, and listed under no set. Now both uploads (this
// computer, Google Drive) send the set, and a brand with just that one set
// takes back its videos added without one in the last week.

import { readFileSync } from 'node:fs'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')
const PAGE = read('components/labs/TrybeStudioVideos.tsx'), PC = read('components/review-editor/ComputerBatch.tsx'), DR = read('components/review-editor/DriveBatch.tsx'), API = read('app/api/review-edit/route.ts')

check('the set’s page lists the set’s videos', /\/api\/review-edit\?studio=\$\{encodeURIComponent\(brand\.id\)\}\$\{project \? `&project=/.test(PAGE))
check('both one-take uploads on the page are given the set', (PAGE.match(/studio=\{\{ brandId: brand\.id, projectId: project\?\.id \?\? null \}\}/g) || []).length === 2)
for (const [name, src] of [['this computer', PC], ['Google Drive', DR]] as const) {
  check(`the upload from ${name} sends the set with the brand`, /studio: \{ brandId: studio\.brandId, \.\.\.\(studio\.projectId \? \{ projectId: studio\.projectId \} : \{\}\) \}/.test(src) && /studio\?: \{ brandId: string; projectId\?: string \| null \} \| null/.test(src))
}
check('the add action keeps the set it is given', /projectId: typeof pid === 'string' && \/\^\[0-9a-f-\]\{36\}\$\/i\.test\(pid\) \? pid : null/.test(API) && /studio_project_id: studio\.projectId/.test(API))
check('videos added without a set are taken back by their brand’s only set, from the last week, never a clip or a put-together video', /if \(sets\?\.length === 1 && sets\[0\]\.id === forProject\)/.test(API) && /\.is\('studio_project_id', null\)\.is\('studio_role', null\)\.gte\('created_at'/.test(API) && /const ADOPT_DAYS = 7/.test(API))
check('taken back before the list is read, so they show on that same load', API.indexOf("if (sets?.length === 1 && sets[0].id === forProject)") < API.indexOf('let { data, error } = await listQ(plainList)'))

if (failures.length) { console.error(`studio one take: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('studio one take: a whole video added on a set’s page lands in that set (from this computer or Drive), and the brand’s only set takes back the week’s videos added without one')
