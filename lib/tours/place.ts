// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Where a member is, as the tours name it (components/tour/TourHost): a page
// by its address, 'page:/clip-factory', its trailing slash and query left
// out. A page that is several places in one names its own ('trybe:deadlines').

/** The tour place of an address. Pure. */
export function placeOfPath(pathname: string): string {
  const path = (pathname.split(/[?#]/)[0] || '/').replace(/\/+$/, '') || '/'
  return `page:${path}`
}
