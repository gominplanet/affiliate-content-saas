// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Where a member is, as the tours name it (components/tour/TourHost): a page
// by its address, 'page:/clip-factory', its trailing slash and query left
// out. A page whose address carries an id or a section has one tour for all
// of them ('page:/tiktok-publish/[blogPostId]'). A page that is several
// places in one names its own ('trybe:deadlines').

/** Addresses with an id or a section in them, and the one place each is. */
const SHAPES: Array<[RegExp, string]> = [
  [/^\/area\/[^/]+$/, '/area/[section]'],
  [/^\/tiktok-publish\/video\/[^/]+$/, '/tiktok-publish/video/[videoId]'],
  [/^\/tiktok-publish\/[^/]+$/, '/tiktok-publish/[blogPostId]'],
]

/** The tour place of an address. Pure. */
export function placeOfPath(pathname: string): string {
  const path = (pathname.split(/[?#]/)[0] || '/').replace(/\/+$/, '') || '/'
  const shape = SHAPES.find(([re]) => re.test(path))
  return `page:${shape ? shape[1] : path}`
}
