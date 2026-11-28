// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE ACCENTS DRAWN (lib/accents): each as a transparent PNG the video
// server lays at its moment. Text is drawn with the fonts MVP ships
// (lib/title-looks), so nothing depends on fonts the server may not have;
// the circle and the card are plain shapes.

import { drawTitle } from '@/lib/title-looks'
import type { TitleColor, TitleLook } from '@/lib/review-edit'
import { circleSvg, type Accent } from './accents'

export async function drawAccent(a: Accent, look: { titleLook: TitleLook; titleColor: TitleColor }, o: { big?: boolean; small?: boolean } = {}): Promise<{ png: Buffer; width: number } | null> {
  const { default: sharp } = await import('sharp')
  // A viewer check that found a title too big for the frame draws them a size smaller; one that found the offer hard to read, the offer bolder.
  const title = (text: string, l: TitleLook, c: TitleColor, size: 'small' | 'medium' | 'large' = 'large') => drawTitle(text, { look: o.big && a.kind === 'offer' ? 'highlight' : l, color: o.big && a.kind === 'offer' ? 'yellow' : c, size: o.small && size === 'large' ? 'medium' : size, position: 'top' })
  try {
    if (a.kind === 'circle') {
      const png = await sharp(Buffer.from(circleSvg())).png().toBuffer()
      return { png, width: 620 }
    }
    if (a.kind === 'strike') {
      const t = await title(a.text, 'caps', 'white')
      const line = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${t.width}" height="${t.height}"><line x1="6" y1="${t.height * 0.58}" x2="${t.width - 6}" y2="${t.height * 0.44}" stroke="#E11D48" stroke-width="${Math.max(10, Math.round(t.height * 0.12))}" stroke-linecap="round"/></svg>`)
      return { png: await sharp(t.png).composite([{ input: line }]).png().toBuffer(), width: t.width }
    }
    if (a.kind === 'bar') {
      // BEFORE / ONE APPLICATION / AFTER, the step now lit.
      const labels = ['BEFORE', 'ONE APPLICATION', 'AFTER']
      const drawn = await Promise.all(labels.map((l, k) => title(l, k === a.step ? 'highlight' : 'clean', k === a.step ? 'yellow' : 'white', 'small')))
      const gap = 24
      const w = drawn.reduce((t, d) => t + d.width, 0) + gap * (drawn.length - 1)
      const h = Math.max(...drawn.map((d) => d.height))
      let x = 0
      const layers = drawn.map((d) => { const l = { input: d.png, left: x, top: Math.round((h - d.height) / 2) }; x += d.width + gap; return l })
      const png = await sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(layers).png().toBuffer()
      return { png, width: w }
    }
    if (a.kind === 'offer' && (a.extra === 'comment' || a.extra === 'paper')) {
      // A comment card (white, an avatar dot) or a typed paper strip.
      const t = await title(a.text, a.extra === 'comment' ? 'clean' : 'tech', 'black', 'medium')
      const padX = 48, padY = 34, av = a.extra === 'comment' ? 64 : 0
      const w = t.width + padX * 2 + (av ? av + 24 : 0), h = Math.max(t.height, av) + padY * 2
      const card = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="0" y="0" width="${w}" height="${h}" rx="${a.extra === 'comment' ? 36 : 4}" fill="${a.extra === 'comment' ? '#FFFFFF' : '#F7F1E3'}"/>${av ? `<circle cx="${padX + av / 2}" cy="${h / 2}" r="${av / 2}" fill="#C7CDD6"/>` : ''}</svg>`)
      const png = await sharp(card).composite([{ input: t.png, left: padX + (av ? av + 24 : 0), top: Math.round((h - t.height) / 2) }]).png().toBuffer()
      return { png, width: w }
    }
    if (a.kind === 'highlight' || (a.kind === 'offer' && a.extra === 'highlight')) {
      const t = await title(a.text, 'highlight', 'yellow')
      return { png: t.png, width: t.width }
    }
    if (a.kind === 'counter') { const t = await title(a.text, 'bold', 'yellow'); return { png: t.png, width: t.width } }
    // A demo word, or the offer in the look's own title style, in two rising lines when long.
    const t = await title(a.text, look.titleLook, look.titleColor)
    return { png: t.png, width: t.width }
  } catch {
    return null
  }
}
