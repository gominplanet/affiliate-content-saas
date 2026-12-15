// ASK ABOUT ADS (Seb, 2026-12-15): a short message a creator sends a TRYBE
// brand when its videos never ran as ads, or ran and stopped: where should we
// focus, and could some ad spend go behind our content? It keeps the creator's
// name in front of the brand, which may be what wakes it up.
//
// The creator picks the version that is true for this brand ("tick what is
// true", the inbox's rule), it goes into the reply box, and nothing is sent
// until they press Send reply. Fixed words, so no AI and no plan needed.
// Never about pay or rates (TRYBE messages never talk rates), never a guess:
// no counts or dates MVP did not read.

export type AdNudgeId = 'both' | 'never' | 'stopped' | 'focus' | 'brief'

export interface AdNudge {
  id: AdNudgeId
  /** What has to be true to send it, said as the creator would. */
  label: string
  text: (brand: string) => string
}

/** "Hi Kings Loot team!", or "Hi there!" with no brand name to use. */
function hi(brand: string, tail = '!'): string {
  const b = brandWords(brand)
  return b ? `Hi ${b} team${tail}` : `Hi there${tail}`
}

/** A chat's name as the brand's name: "(group)" and spare spaces left out. */
export function brandWords(name: string | null | undefined): string {
  return String(name || '').replace(/\(group\)/gi, '').replace(/\s+/g, ' ').trim().slice(0, 60)
}

export const AD_NUDGES: AdNudge[] = [
  {
    id: 'both',
    label: 'Some never ran as ads, some stopped',
    // Seb's own words, two slips tidied.
    text: (b) => `${hi(b)} We would love to create more content for you, but we have noticed our ads have never run on some of our content, or have completely stopped. So we can create content that better aligns with you, we'd love to know where to put our focus, and to see if we can get some ad spend on our content. Appreciate the help. Speak soon!`,
  },
  {
    id: 'never',
    label: 'None have run as ads yet',
    text: (b) => `${hi(b)} We've really enjoyed making videos for you and want to keep going. We noticed none of our videos have run as ads yet. Is there anything we could change so they fit what you're looking for? Any pointers would help a lot, and we'd love the chance to have one tested with a little ad spend. Thanks so much!`,
  },
  {
    id: 'stopped',
    label: 'They ran as ads, then stopped',
    text: (b) => `${hi(b, ', hope all is well!')} Some of our videos ran as ads for a while and then stopped. Could you share what you saw in them, what worked and what didn't? We'd love to build our next videos around what performs best for you and get back into your ads. Thank you!`,
  },
  {
    id: 'focus',
    label: 'Ask where to focus next',
    text: (b) => `${hi(b)} Quick check in: we have more ideas for you and want to put our effort where it helps you most. Which product, angle or style should we focus on next? And is there anything that would help our content get picked up for your ads? Thanks!`,
  },
  {
    id: 'brief',
    label: 'Ask for a brief or a best seller',
    text: (b) => `${hi(b)} We'd love to make content that's an easy yes for your ads. Do you have a current brief, a best seller or an angle you want pushed right now? We're happy to adapt our style to your brand standards. Looking forward to it!`,
  },
]

export const adNudgeText = (id: AdNudgeId, brand: string): string => (AD_NUDGES.find((n) => n.id === id) ?? AD_NUDGES[0]).text(brand)
