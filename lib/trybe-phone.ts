// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// TRYBE ON A PHONE (Seb, 2026-12-01): SCOUT is a Chrome extension for a
// computer, and phones and tablets cannot add one (Chrome on Android and iOS
// takes no extensions; Safari on an iPhone or iPad only takes ones shipped in
// an App Store app). On those, TRYBE opens as the phone companion
// (components/labs/TrybePhone) instead of a page whose every button needs SCOUT.

/** The member asked for the full TRYBE page on this phone, for this visit. */
export const TRYBE_FULL_PAGE_KEY = 'trybe-full-page'

/** A phone or tablet, where SCOUT cannot run. An iPad says it is a Mac, so a
 *  "Mac" with a touch screen counts; a small touch screen counts whatever it
 *  says it is. Pure. */
export function isPhoneDevice(o: { ua: string; touchPoints?: number; platform?: string; narrowTouch?: boolean }): boolean {
  if (/Mobi|Android|iPhone|iPod|iPad|Silk|Kindle/i.test(o.ua)) return true
  if (/Mac/i.test(o.platform || '') && (o.touchPoints ?? 0) > 1) return true
  return !!o.narrowTouch
}
