// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// YOUTUBE'S "INCLUDES PAID PROMOTION" BOX, AS IT ENDED UP (Seb, 2026-12-10:
// members got YouTube's notice that it "detected undeclared promotional
// material" and "automatically applied a viewer disclosure label"). MVP now
// ticks the box in the upload itself (services/youtube paidPromotion) and
// reads it back; this says what the creator should know when YouTube did not
// keep it, so a missing disclosure never looks like a done one.

/** A line for the result when the paid promotion box is not confirmed; null when all is well. Pure. */
export function paidPromotionNote(asked: boolean, kept: boolean | null): string | null {
  if (!asked) return null
  if (kept === true) return null
  if (kept === false) return 'YouTube did not keep the Includes paid promotion box on this video. Tick it in YouTube Studio (Details, Show more, Paid promotion) so YouTube does not label it for you.'
  return 'MVP could not read back whether YouTube kept the Includes paid promotion box. Check it in YouTube Studio (Details, Show more, Paid promotion).'
}
