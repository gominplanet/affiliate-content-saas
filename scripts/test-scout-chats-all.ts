// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// SCOUT 1.70.0 READS EVERY CHAT IN MESSAGES (Seb, 2026-12-11: Amazon's brand list behind Messages gave 40
// brands the morning after Reconnect sent to 330, every one of which landed). SCOUT's in-page read is run
// here against a pretend Amazon: 100 chats a page, each answer carrying the next page token, until none.
// Also: the brands of those chats join "Every brand in my Amazon messages" only when their ids agree with
// Amazon's own brand list.
import { readFileSync } from 'fs'
import { join } from 'path'
import { mergeChatBrands } from '../lib/reconnect'
import { SCOUT_LATEST_VERSION, SCOUT_CC_CHATS_ALL_MIN_VERSION, scoutAtLeast } from '../lib/scout-version'
import { SCOUT_RELEASES } from '../lib/scout-news'

const fails: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) fails.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail)}` : ''}`) }
const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8')
const BG = read('extension/background.js')

/** SCOUT's in-page function, cut out of background.js as it ships. */
function scoutFunction(name: string): string {
  const at = BG.indexOf(`function ${name}(`)
  const end = BG.indexOf('\n}\n', at)
  return BG.slice(at, end + 2)
}

type ReadOut = { ok: boolean; chats: Array<{ brand: string; lastMsgTs: number; gcorId?: string }>; pages: number; more: boolean; stalled?: boolean; diag?: { tokenAt?: string; sent?: string[] }; error?: string }
type Entry = { actorType: string; actorName: string; lastMsgTimeStamp: string; channelId?: string }
function entry(i: number): Entry {
  return { actorType: 'BRAND', actorName: `Brand ${i}`, lastMsgTimeStamp: String(1765000000000 - i * 60000), channelId: `amzn1.creator.test#${100000 + i}#ENTITY${i}#GENERAL#` }
}

/** Runs the read against pages of chats; `where` says where each answer carries its token. */
async function runRead(pages: Entry[][], where: 'top' | 'response' | 'none', opts?: Record<string, unknown>, ignoreToken = false) {
  const asked: string[] = []
  const fakeFetch = async (url: string, init: { method?: string }) => {
    asked.push(`${init.method || 'GET'} ${url}`)
    const u = new URL(url, 'https://affiliate-program.amazon.com')
    const tok = ignoreToken ? null : u.searchParams.get('nextToken')
    const i = tok ? Number(tok.replace('tok/', '')) : 0
    const book = pages[i] ?? []
    const next = i + 1 < pages.length ? `tok/${i + 1}` : null
    const body: Record<string, unknown> = { responses: [{ addresses: [{ actorId: 'amzn1.creator.test', actorName: 'Tester', addressBook: book }], ...(where === 'response' && next ? { nextToken: next } : {}) }] }
    if (where === 'top' && next) body.nextToken = next
    return { ok: true, status: 200, json: async () => body }
  }
  const doc = { body: { innerText: '' }, documentElement: { innerHTML: '' } }
  const fn = new Function('fetch', 'document', `${scoutFunction('fetchAllChatsInPage')}; return fetchAllChatsInPage`)(fakeFetch, doc) as (o?: unknown) => Promise<ReadOut>
  const out = await fn(opts ?? { maxPages: 80, budgetMs: 100000 })
  return { out, asked }
}

async function main() {
  const three = [Array.from({ length: 100 }, (_, i) => entry(i)), Array.from({ length: 100 }, (_, i) => entry(100 + i)), Array.from({ length: 37 }, (_, i) => entry(200 + i))]
  const a = await runRead(three, 'top')
  check('every page is read until Amazon gives no next token', a.out.ok && a.out.pages === 3 && a.out.chats.length === 237 && a.out.more === false, { pages: a.out.pages, n: a.out.chats.length, more: a.out.more })
  check('the next page asks with the token the last answer gave, 100 at a time', /nextToken=tok%2F1/.test(a.asked[1]) && /nextToken=tok%2F2/.test(a.asked[2]) && a.asked.every((x) => /maxSize=100/.test(x)) && !/nextToken/.test(a.asked[0]), a.asked)
  check('read only: every request is a GET to chat/get', a.asked.every((x) => /^GET \/connect\/api\/chat\/get\?/.test(x)), a.asked)
  check('each chat keeps its brand, its last message and the brand id from its channel', a.out.chats[5].brand === 'Brand 5' && a.out.chats[5].lastMsgTs === 1765000000000 - 5 * 60000 && a.out.chats[5].gcorId === '100005', a.out.chats[5])
  check('the creator id rides on the later pages, as the Messages page sends it', /actorId=amzn1\.creator\.test/.test(a.asked[1]))
  const b = await runRead(three, 'response')
  check('a token inside the response is found too', b.out.pages === 3 && b.out.chats.length === 237)
  const c = await runRead(three, 'top', { maxPages: 2, budgetMs: 100000 })
  check('stopping early says there are more', c.out.pages === 2 && c.out.more === true && c.out.chats.length === 200, { pages: c.out.pages, more: c.out.more })
  const d = await runRead([three[0]], 'none')
  check('a full page with no token says the list may go on', d.out.pages === 1 && d.out.more === true)
  const e = await runRead([three[2]], 'none')
  check('a short page with no token is the end', e.out.pages === 1 && e.out.more === false)

  // ── 1.71.0 (Seb, 2026-12-11: 1.70.0 read 100 chats and called it every one) ──
  const asPage = await runRead(three, 'top', { maxPages: 80, budgetMs: 100000, storeId: 'test0-20', creatorId: 'amzn1.creator.aaaa-bbbb', creatorName: 'Tester' })
  check('every read asks as the Messages page does: storeId, maxSize, actorId, nextToken, actorName, in that order', /\?storeId=test0-20&maxSize=100&actorId=amzn1\.creator\.aaaa-bbbb&actorName=Tester$/.test(asPage.asked[0]) && /\?storeId=test0-20&maxSize=100&actorId=amzn1\.creator\.aaaa-bbbb&nextToken=tok%2F1&actorName=Tester$/.test(asPage.asked[1]) && asPage.out.chats.length === 237, asPage.asked.slice(0, 2))
  check('it says where the token was and what it sent, names only', asPage.out.diag?.tokenAt === 'nextToken' && JSON.stringify(asPage.out.diag?.sent) === JSON.stringify(['storeId', 'maxSize', 'actorId', 'nextToken', 'actorName']))
  const same = await runRead(three, 'top', undefined, true)
  check('Amazon sending the first page again is said as stalled with more to read, never as every one', same.out.stalled === true && same.out.more === true && same.out.pages === 2 && same.out.chats.length === 100, { stalled: same.out.stalled, more: same.out.more, pages: same.out.pages })
  check('a clean read is not stalled', a.out.stalled === false && e.out.stalled === false)

  // ── SCOUT's side ──
  check('SCOUT answers MVP_CC_CHATS_ALL with the paged read, and keeps the newest 100 read for the other pages', /msg\.type === 'MVP_CC_CHATS_ALL'/.test(BG) && /func: fetchAllChatsInPage, args: \[\{ maxPages: 80, budgetMs: 110000, storeId, creatorId: _ccCreatorId \|\| '', creatorName: _ccCreatorName \|\| '' \}\]/.test(BG) && /fetch\('\/connect\/api\/chat\/get\?maxSize=100'/.test(BG))
  check('paced between pages', /await new Promise\(\(res\) => setTimeout\(res, 350\)\)/.test(scoutFunction('fetchAllChatsInPage')))
  check('the new read carries no member\u2019s ids: it reads the store and creator ids from the page', !/[a-z0-9]+-20\b|amzn1\.creator\.[a-f0-9]{8}-/i.test(scoutFunction('fetchAllChatsInPage')))
  const manifest = JSON.parse(read('extension/manifest.json')) as { version: string }
  check('SCOUT 1.70.0 ships with a note', manifest.version === SCOUT_LATEST_VERSION && scoutAtLeast(SCOUT_LATEST_VERSION, '1.70.0') && SCOUT_CC_CHATS_ALL_MIN_VERSION === '1.70.0' && !!SCOUT_RELEASES.find((r) => r.version === '1.70.0'))

  // ── The brands of the chats join Amazon's list only when the ids agree ──
  const listed = [{ gcorId: '100001', brand: 'Brand 1' }, { gcorId: '100002', brand: 'Brand 2' }, { gcorId: '100003', brand: 'Brand 3' }]
  const chats = a.out.chats
  const m = mergeChatBrands(listed, chats)
  check('ids that agree add every other brand of the chats, once each', m.idsAgree && m.added === 234 && m.brands.length === 237 && new Set(m.brands.map((x) => x.gcorId)).size === 237, { added: m.added })
  const wrong = mergeChatBrands([{ gcorId: '9', brand: 'Brand 1' }, { gcorId: '8', brand: 'Brand 2' }, { gcorId: '7', brand: 'Brand 3' }], chats)
  check('ids that disagree leave Amazon’s list as it was', !wrong.idsAgree && wrong.added === 0 && wrong.brands.length === 3)
  const thin = mergeChatBrands(listed.slice(0, 2), chats)
  check('fewer than three to compare leaves the list as it was', !thin.idsAgree && thin.added === 0)
  const noIds = mergeChatBrands(listed, chats.map((x) => ({ brand: x.brand, lastMsgTs: x.lastMsgTs })))
  check('chats without ids add nothing', !noIds.idsAgree && noIds.added === 0)

  // ── The page ──
  const P = read('components/campaigns/ReconnectBrands.tsx')
  check('the page reads every chat with SCOUT 1.70.0, the newest 100 with an older one', /if \(scoutAtLeast\(s\.version, SCOUT_CC_CHATS_ALL_MIN_VERSION\)\) \{\s*const r = await requestAllBrandChats\(\)/.test(P) && /const r = await requestBrandChats\(\)/.test(P))
  check('the page says when Amazon brought nothing new, and works that out from a 1.70.0 read too', /const stalled = !!r\.stalled \|\| \(\(r\.pages \?\? 1\) > 1 && \(r\.chats\?\.length \?\? 0\) <= 100 \* \(\(r\.pages \?\? 1\) - 1\)\)/.test(P) && /nothing new came back, so there may be more/.test(P))
  check('the page says whether it read every chat, ran out of time, or only the newest', /chats in your Amazon messages, every one, read by SCOUT/.test(P) && /before its two minutes ran out \(there are more\)/.test(P) && /newest chats SCOUT read in your Amazon messages \(SCOUT \$\{SCOUT_CC_CHATS_ALL_MIN_VERSION\} reads them all\)/.test(P))
  check('the counts and Start use the merged list and the chats read', /void api\(\{ action: 'counts', skipDays, inbox: inboxOut, \.\.\.\(msgBrands\?\.length \? \{ brands: msgBrands \} : \{\}\) \}\)/.test(P) && /skipDays, inbox: chats, \.\.\.\(audience === 'chats' \? \{ brands: msgBrands \} : \{\}\) \}\)/.test(P))
  check('the server takes every chat read, not the first 2,000', /for \(const c of inbox\.slice\(0, 20_000\)\)/.test(read('app/api/cc/reconnect/route.ts')))
}

void main().then(() => {
  if (fails.length) { console.error(`scout chats all: ${fails.length} failed\n  ${fails.join('\n  ')}`); process.exit(1) }
  console.log('scout chats all: every chat in Messages, page after page with Amazon’s token, read only and paced; more said when it stops early; chat brands join the list only when their ids agree')
})
