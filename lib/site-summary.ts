// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHAT A BRAND'S WEBSITE SAYS, READY TO SHOW. MVP keeps a brand's home page
// as one block written for its AI ("Title: ...\nDescription: ...\nHeadings:
// ...\nText: ..."; lib/trybe-research pageSummary). Shown as it was, a brand
// page showed that block whole, with &ndash; left in it (Seb, 2026-12-16,
// I'd Rather Be Naked). This splits it back into its parts and decodes the
// entities, so the page leads with the site's own description. Pure, and
// safe for the browser (no fetch, no server imports).

const NAMED: Record<string, string> = {
  amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ',
  ndash: '–', mdash: '—', hellip: '…', bull: '•', middot: '·',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
  reg: '®', trade: '™', copy: '©', deg: '°', times: '×', frac12: '½',
  eacute: 'é', egrave: 'è', aacute: 'á', agrave: 'à', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä',
}

/** HTML entities in text, decoded: named ones a store page uses, and numeric
 *  ones (&#8217; and &#x2019;). An unknown name is left as it was. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,10});/gi, (all, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' '
    }
    return NAMED[code.toLowerCase()] ?? all
  })
}

export interface SiteSummaryParts { title: string | null; description: string | null; headings: string[]; text: string | null }

/** The kept summary split into its parts, each decoded. A summary kept in
 *  another shape is all text. */
export function readSiteSummary(summary: string | null | undefined): SiteSummaryParts {
  const out: SiteSummaryParts = { title: null, description: null, headings: [], text: null }
  const s = String(summary || '').trim()
  if (!s) return out
  const tidy = (v: string) => decodeEntities(v).replace(/\s+/g, ' ').trim()
  const lines = s.split('\n')
  let known = false
  for (const line of lines) {
    const m = line.match(/^(Title|Description|Headings|Text):\s*([\s\S]*)$/)
    if (!m) { if (known && out.text != null) out.text = tidy(`${out.text} ${line}`); continue }
    known = true
    const v = tidy(m[2])
    if (!v) continue
    if (m[1] === 'Title') out.title = v
    else if (m[1] === 'Description') out.description = v
    else if (m[1] === 'Headings') out.headings = v.split(/\s*\|\s*/).filter(Boolean)
    else out.text = v
  }
  if (!known) out.text = tidy(s)
  return out
}

/** The one or two sentences a brand page leads with: the site's own
 *  description, else the start of its text, else its title. */
export function siteLead(p: SiteSummaryParts, max = 320): string | null {
  if (p.description && p.description.length >= 20) return p.description.slice(0, max)
  if (p.text) {
    const sentences = p.text.match(/[^.!?]+[.!?]+/g) || [p.text]
    let lead = ''
    for (const x of sentences) { if ((lead + x).length > max) break; lead += x }
    return (lead || p.text.slice(0, max)).trim()
  }
  return p.description || p.title || null
}
