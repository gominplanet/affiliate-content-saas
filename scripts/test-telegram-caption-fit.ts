// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A Telegram caption is fitted to what Telegram counts, never cut raw.
//
// sendPhoto used to send discloseSocialPost(caption).slice(0, 1024). Telegram
// counts 1024 characters AFTER MarkdownV2 is parsed, while the raw text carries
// a backslash for every escape and the address of every link, so a caption
// Telegram would have taken was cut in the middle of its last link and the
// whole post failed with "can't parse entities". With Link settings on (the
// affiliate link and the blog link), an ordinary caption reached it.
import { readFileSync } from 'node:fs'
import { escapeMarkdownV2, fitMarkdownV2, markdownV2VisibleLength, TG_CAPTION_MAX } from '@/services/telegram'
import { discloseSocialPost, ensureDisclaimer, AFFILIATE_DISCLAIMER_DEFAULT } from '@/lib/social-disclaimer'
import { capSocialText } from '@/lib/social-cap'
import { shortPostLinks } from '@/lib/social-link-mode'

const failures: string[] = []
const check = (name: string, cond: boolean, detail?: string) => { if (!cond) failures.push(`${name}${detail ? `: ${detail}` : ''}`) }

// ── what Telegram counts ────────────────────────────────────────────────────
check('an escape counts once and a link counts its label',
  markdownV2VisibleLength('a\\.b [x\\.y](https://a\\.b/c)') === 7,
  String(markdownV2VisibleLength('a\\.b [x\\.y](https://a\\.b/c)')))

// ── the caption that used to fail ───────────────────────────────────────────
// An 800 character body (the route's budget), the affiliate link and a blog
// link on a long permalink: 1036 raw characters.
const sentence = 'This cordless vacuum (the V12-style one) picked up pet hair fast. Battery: 45 min! Filter is washable. 🐶 '
let body = ''
while (body.length < 760) body += sentence
const withDisc = ensureDisclaimer(body, AFFILIATE_DISCLAIMER_DEFAULT)
const captionText = withDisc.length > 800 ? capSocialText(body, 800, `\n\n${AFFILIATE_DISCLAIMER_DEFAULT}`) : withDisc
const links = shortPostLinks({ product: true, content: 'blog' }, {
  blogUrl: 'https://www.mypetgearreviews.com/best-cordless-vacuum-for-pet-hair-2-in-1-stick-review/',
  videoUrl: null, affiliateLink: 'https://mvpl.ink/Ab3xYz9', amazonDestination: true,
})
const linkLines = links.map((l) => `[${escapeMarkdownV2(l.kind === 'blog' ? 'Read the full review on my blog' : l.label)}](${escapeMarkdownV2(l.url)})`)
const caption = discloseSocialPost(`${escapeMarkdownV2(captionText)}\n\n${linkLines.join('\n')}`, 'telegram')
check('the test caption is past 1024 raw characters', caption.length > TG_CAPTION_MAX, String(caption.length))

const fitted = fitMarkdownV2(caption, TG_CAPTION_MAX)
check('it fits what Telegram counts', fitted.fits && markdownV2VisibleLength(fitted.text) <= TG_CAPTION_MAX, String(markdownV2VisibleLength(fitted.text)))
for (const line of linkLines) check(`the link ${line.slice(0, 40)}… is whole`, fitted.text.includes(line))
check('the disclosure line is whole', fitted.text.includes(escapeMarkdownV2('As an Amazon Associate I earn from qualifying purchases.')))
check('the words were shortened, with an ellipsis', fitted.text.includes('…'))
check('no escape is left open before the ellipsis', !/\\…/.test(fitted.text))
check('no half of an emoji is left', !/[\ud800-\udbff](?![\udc00-\udfff])/.test(fitted.text) && !/(?<![\ud800-\udbff])[\udc00-\udfff]/.test(fitted.text))
// Every [ opens a whole link or is escaped.
check('every link is closed', !/(?<!\\)\[(?:\\.|[^\]\\])*$/.test(fitted.text))

// ── a caption that fits is left exactly as it was ────────────────────────────
const short = `Short and sweet\\.\n\n${linkLines[0]}`
check('a short caption is unchanged', fitMarkdownV2(short, TG_CAPTION_MAX).text === short)

// ── nothing left to shorten: said, not sent broken ───────────────────────────
const onlyLinks = Array.from({ length: 20 }, (_, i) => `[${'Read the full review on my blog number '.repeat(2)}${i}](https://example\\.com/${i})`).join('\n')
check('a caption of links alone that cannot fit says so', fitMarkdownV2(onlyLinks, TG_CAPTION_MAX).fits === false)

// ── the service uses it, on both sends ───────────────────────────────────────
const svc = readFileSync('services/telegram.ts', 'utf8')
check('sendPhoto no longer cuts the raw caption', !/discloseSocialPost\(caption, 'telegram'\)\.slice\(/.test(svc))
check('sendMessage no longer cuts the raw text', !/discloseSocialPost\(text, 'telegram'\)\.slice\(/.test(svc))
check('sendPhoto fits the caption', /fitMarkdownV2\(discloseSocialPost\(caption, 'telegram'\), TG_CAPTION_MAX\)/.test(svc))
check('a caption that cannot fit goes as text and says so', /if \(!fitted\.fits\)[\s\S]{0,200}sendMessage\([\s\S]{0,200}note:/.test(svc))

if (failures.length) {
  console.error(`\n❌ telegram-caption-fit: ${failures.length} failure(s)\n`)
  for (const f of failures) console.error(`   • ${f}`)
  process.exit(1)
}
console.log('✅ telegram-caption-fit: captions fit what Telegram counts, and no link is ever cut')
