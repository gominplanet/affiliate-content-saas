// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// COPY FROM THE AUDIT OF 2026-12-21. Plans are named as they are sold (Pro,
// TRYBE MVP Plus, TRYBE MVP Free; no Amazon plan, no "free plan", no credit
// packs, no yearly Plus), the quarter allowance is the monthly plan's only,
// nothing sells video editing while it is off, links name where they go, and
// the public pages and emails carry no dashes.
import { readFileSync } from 'node:fs'

const fails: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) fails.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')
const flat = (p: string) => read(p).replace(/\s+/g, ' ')

check('Passport names Pro, not an Amazon plan', !/Amazon and Pro plans/.test(read('app/(dashboard)/passport/page.tsx') + read('app/(dashboard)/brand/page.tsx')) && /come with MVP Affiliate Pro/.test(read('app/(dashboard)/passport/page.tsx')))
const T = flat('app/terms/page.tsx')
check('the Terms sell no credit packs and no yearly Plus', !/credit pack/.test(T) && !/yearly TRYBE MVP Plus/.test(T) && /TRYBE MVP Plus is sold monthly only\./.test(T))
check('the quarter allowance is the monthly plan\u2019s only', /On the monthly plan, each monthly allowance runs at a quarter/.test(T) && /The yearly plan has the full month from day 1\./.test(T)
  && /A yearly member has the full month from day 1\./.test(flat('components/tour/tour-content.tsx'))
  && (flat('lib/assistant-features-doc.ts').match(/A yearly member has the full month from day 1/g) || []).length === 2)
check('no page calls anything the free plan', !/the free plan/.test(read('app/(dashboard)/deal-radar/page.tsx') + read('components/guide/tool-guides.tsx')))
check('Pro-only tools say Pro, not any paid plan', !/any paid plan|every paid plan|Any paid plan|any <b>paid plan<\/b>|on <strong>paid plans<\/strong>/.test(['app/api/ltk/generate/route.ts', 'app/api/ltk/peek/route.ts', 'app/(dashboard)/ltk/page.tsx', 'components/guide/tool-guides.tsx', 'components/launch-kit/LaunchKit.tsx', 'components/integrations/ExternalNetworksCards.tsx', 'components/brand/LinkStyleTiles.tsx'].map(read).join('\n')))
const RE = read('app/(dashboard)/review-editor/page.tsx')
check('the Review Editor sells no editing while it is off', /return VIDEO_EDITING_OFF\s*\?\s*<div[^>]*><VideoEditingOff feature="The Review Editor" \/><\/div>\s*:\s*<ProUpgradePanel/.test(RE))
check('the assistant lists no Review Editor to open', !/Make videos: Video Scripts, Scriptwriter, Review Editor/.test(read('lib/assistant-features-doc.ts')))
check('Amazon buttons say Amazon', /<span className="truncate">Amazon<\/span>/.test(read('app/(dashboard)/saved-campaigns/page.tsx')) && /See it on Amazon<\/a>/.test(read('app/(dashboard)/wayward/page.tsx')) && !/> Visit<\/a>/.test(read('app/(dashboard)/wayward/page.tsx')))
check('YouTube and blog links say so', /See it on YouTube/.test(read('components/labs/OnSale.tsx')) && /Pin it in YouTube Studio/.test(read('components/labs/OnSale.tsx')) && /Watch my video on YouTube/.test(read('app/shop/[handle]/[asin]/page.tsx')) && /Read my full review on my blog/.test(read('app/shop/[handle]/[asin]/page.tsx')))
const DASH = / — | – |—|–/
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/<!--[\s\S]*?-->/g, '')
for (const f of ['app/newsletter-unsubscribed/page.tsx', 'app/newsletter-confirmed/page.tsx', 'lib/sales-paused.ts']) check(`${f}: no dashes`, !DASH.test(strip(read(f))))
check('the newsletter emails carry no dashes', !/One last step —|ignore this email —|<span style="color:#6e6e73;"> —|— Worth your time this week —/.test(read('lib/newsletter.ts') + read('lib/newsletter-html.ts')))
check('the signup email carries no dashes in what it says', !DASH.test(read('supabase/email-templates/confirm-signup.html').split('-->').slice(1).join('-->')))
check('the WordPress tagline and photo names carry no dashes', /\$\{brandName\}: in-depth product reviews/.test(read('app/api/wordpress/setup-site/route.ts')) && /\$\{brandName\}: in-depth product reviews/.test(read('app/api/wordpress/connect-and-setup/route.ts')) && /, photo \$\{i \+ 1\}`/.test(read('app/api/blog/refresh-images/route.ts')))
check('no year in the guide prompt', !/for 2026" buying guide/.test(read('app/api/buying-guides/route.ts')))

if (fails.length) { console.error(`audit copy: ${fails.length} failed\n - ${fails.join('\n - ')}`); process.exit(1) }
console.log('audit copy: plans named as sold, the yearly plan\u2019s full first month, no editing sold, links named, no dashes in public pages and emails')
