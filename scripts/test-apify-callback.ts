// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE APIFY KEY NEVER RIDES IN A CALLBACK ADDRESS (2026-12-21). The storefront
// sync's callback carried APIFY_TOKEN as its ?secret when no
// APIFY_WEBHOOK_SECRET was set. Now a password worked out from the key goes in
// the address, the callback checks it in constant time, and a run started
// before the change (carrying the key) still lands.
import { readFileSync } from 'node:fs'
import { callbackSecret, callbackSecretMatches } from '../lib/creator-sync'

const fails: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) fails.push(name) }

const KEY = 'apify_api_test_key_not_real'
delete process.env.APIFY_WEBHOOK_SECRET
process.env.APIFY_TOKEN = KEY
const derived = callbackSecret()
check('with no own secret, the password is worked out from the key', !!derived && /^[0-9a-f]{64}$/.test(derived))
check('the password is never the key and never holds it', derived !== KEY && !String(derived).includes(KEY))
check('the same key always gives the same password', callbackSecret() === derived)
check('the callback takes the password', callbackSecretMatches(String(derived)))
check('a run started before the change, carrying the key, still lands', callbackSecretMatches(KEY))
check('anything else is refused', !callbackSecretMatches('') && !callbackSecretMatches('wrong') && !callbackSecretMatches(String(derived).slice(1)))
process.env.APIFY_WEBHOOK_SECRET = 'own-secret-value'
check('an own APIFY_WEBHOOK_SECRET is used when set', callbackSecret() === 'own-secret-value' && callbackSecretMatches('own-secret-value'))
delete process.env.APIFY_WEBHOOK_SECRET
delete process.env.APIFY_TOKEN
check('no Apify set up: no password, nothing accepted', callbackSecret() === null && !callbackSecretMatches('') && !callbackSecretMatches(KEY))

const L = readFileSync('lib/creator-sync.ts', 'utf8')
const R = readFileSync('app/api/creator/sync/callback/route.ts', 'utf8')
check('the run start puts the password, not the key, in the address', /const secret = callbackSecret\(\)/.test(L) && !/APIFY_WEBHOOK_SECRET \|\| token/.test(L))
check('the callback checks through callbackSecretMatches only', /callbackSecretMatches\(secret\)/.test(R) && !/process\.env\.APIFY_TOKEN/.test(R))

if (fails.length) { console.error(`apify callback: ${fails.length} failed\n - ${fails.join('\n - ')}`); process.exit(1) }
console.log('apify callback: a password worked out from the key rides in the address, never the key itself')
