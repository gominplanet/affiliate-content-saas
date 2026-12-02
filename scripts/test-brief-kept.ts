// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A BRIEF MVP READ IS NEVER ASKED FOR AGAIN (Seb, 2026-12-02, on the phone:
// "there's no brief already associated with it. Although MVP has read the
// brief for zip string ... the feature here is asking me to paste the brief,
// but it shouldn't be asking me this since you already know the answers or
// the brief"). Script writer, the Video Builder, batch scripts and This week
// read a brand's brief through one loader (loadBrandPage) and kept none of
// it; the phone looked only at the brand info kept under the set's own id.

import { readFileSync } from 'node:fs'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

const IDEAS = read('components/labs/TrybeVideoIdeas.tsx')
const loader = IDEAS.slice(IDEAS.indexOf('async function loadBrandPageInner('), IDEAS.indexOf('const esc = '))
check('every brief the loader reads is kept: the brief on TRYBE, and its document once read', /action: 'remember', brandId/.test(loader) && /if \(c\.brief\) \{ keep\(null\); return/.test(loader) && /if \(text\) keep\(text\)/.test(loader) && /briefDoc: doc/.test(loader))
check('every page that reads a brand reads it through that loader', ['components/labs/TrybeCreate.tsx', 'components/labs/TrybeStudio.tsx', 'components/labs/TrybeWeek.tsx', 'components/labs/TrybeBatchScripts.tsx'].every((f) => /loadBrandPage\(/.test(read(f))))

const API = read('app/api/labs/trybe-studio/route.ts')
const rem = API.slice(API.indexOf("if (action === 'remember')"), API.indexOf("if (action === 'adopt')"))
check('remember keeps a document already read without reading it again', /if \(briefUrl && briefDoc\) add\(\{ id: 'brief_link'/.test(rem))
check('the brand’s TRYBE brief is kept for every creator (as a brief document is), never the chat or what was added', /key: `trybebrief:\$\{brandId\}`, value: safeJson\(\{ name: brandName \|\| null, text: brief \|\| null, url: briefUrl \|\| null, doc: briefDoc \|\| null, at: now \}\)/.test(rem))
check('a brief alone never touches the chat messages kept', /const r = chat \? await keepChat\(true, chat\.messages\) : \{ nothing: true, spend: null \}/.test(rem))
const ad = API.slice(API.indexOf("if (action === 'adopt')"), API.indexOf("if (action === 'file')"))
check('adopt: kept already, else the creator’s info for the same brand by name, the shared TRYBE brief and brief document, and Messages', /if \(readable\(sources\)\) return NextResponse\.json\(\{ \.\.\.out\(row\), found: 'kept' \}\)/.test(ad) && /keyOf\(x\.brand_name\) === nameKey/.test(ad) && /\.eq\('user_id', g\.userId\)\.neq\('brand_id', brandId\)/.test(ad) && /`trybebrief:\$\{brandId\}`/.test(ad) && /`brief:\$\{brandId\}`/.test(ad) && /keepChat\(false, null\)/.test(ad))
check('names match with spaces and signs aside', /replace\(\/\[\^a-z0-9\]\+\/g, ''\)/.test(ad))
check('Messages documents never replace chat messages already kept', /if \(!sources\.some\(\(x\) => x\.id === 'chat' && x\.text\)\)/.test(ad))
check('where it was found is said', /found: from\.join\(', '\)/.test(ad) && /found: null/.test(ad))

const PHONE = read('components/labs/TrybePhone.tsx')
check('the phone looks wherever MVP keeps briefs before it asks for one', /if \(r\.ok && !j\.sheet && !known\(f\)\) \{\s*const a = await post\('\/api\/labs\/trybe-studio', \{ action: 'adopt', brandId: set\.brandId, brandName: set\.brandName \}/.test(PHONE))
check('it says where it found it, or that it looked and found none, and how to fix that', /MVP found what \$\{brand\} asked for: \$\{found\}\./.test(PHONE) && /MVP looked everywhere it keeps briefs and has none for \$\{brand\} yet/.test(PHONE) && /MVP keeps every brief it reads/.test(PHONE))

if (failures.length) { console.error(`brief kept: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('brief kept: every brief MVP reads is kept, and the phone finds it wherever MVP holds it before asking to paste')
