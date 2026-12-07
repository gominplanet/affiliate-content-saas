// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// NO CHECK SEES A SECRET (2026-12-07). Vercel's build has the real keys and a
// laptop has none, so a check that reached a real service passed or failed on
// that service's answer: five of the day's eleven deploys failed on trees that
// passed every check elsewhere. scripts/run-checks.mjs leaves every secret out
// of the checks' environment, the same on every machine.
//
// Run: npx tsx scripts/test-checks-no-secrets.ts
import { readFileSync } from 'node:fs'

const R = readFileSync('scripts/run-checks.mjs', 'utf8')
const fails: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) fails.push(name) }

const m = R.match(/const SECRET_NAME = (\/.+\/)\n/)
// eslint-disable-next-line no-eval
const re: RegExp | null = m ? eval(m[1]) : null
const held = (k: string) => !!re && re.test(k) && !k.startsWith('NEXT_PUBLIC_')
check('the runner names what a secret is', !!re)
for (const k of ['KEEPA_API_KEY', 'AMAZON_CREATORS_CLIENT_SECRET', 'SUPABASE_SERVICE_ROLE_KEY', 'STRIPE_SECRET_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'FAL_KEY', 'MVP_CRYPTO_KEY', 'CRON_SECRET', 'TELEGRAM_BOT_TOKEN', 'LABS_PASSWORD', 'VERCEL_OIDC_TOKEN']) check(`${k} is held back from the checks`, held(k))
for (const k of ['PATH', 'NODE_ENV', 'STRIPE_PRICE_TRYBE', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'NEXT_PUBLIC_IG_DM_ENABLED', 'CC_ENRICH_MIN_TOKENS', 'SUPABASE_URL']) check(`${k} stays`, !held(k))
check('held-back names are deleted from the environment every check gets', /for \(const k of heldBack\) delete env\[k\]/.test(R) && /spawn\(job\.cmd, \{ shell: true, env,/.test(R))
check('the log says how many were held back, by name, never a value', /held back from the checks \(names only: \$\{heldBack\.sort\(\)\.join\(', '\)\}\)/.test(R) && !/process\.env\[k\]\}/.test(R))

if (fails.length) { console.error('checks-no-secrets failed:\n - ' + fails.join('\n - ')); process.exit(1) }
console.log('✅ checks-no-secrets: every check runs without the real keys, on Vercel exactly as on a laptop')
