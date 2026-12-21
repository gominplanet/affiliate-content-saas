// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A STORAGE PATH THE MEMBER MAY HAND THE SERVER (audit, 2026-12-21). Routes
// that download or sign a file with the service key take its path from the
// browser. A check on the start alone ("starts with my id") let a path like
// "<me>/studio-doc-x/../../../<bucket>/<someone>/a.png" through, and the
// storage client resolves the dots, so the service key fetched another
// member's file. A path passes only when it starts with one of the given ids,
// has no dot segments, no backslash, no percent sign and no empty segment.
// No imports.

export function ownStoragePath(path: unknown, ids: Array<string | null | undefined>): path is string {
  if (typeof path !== 'string' || !path || path.length > 400) return false
  if (path.includes('\\') || path.includes('%') || path.includes('//') || path.startsWith('/')) return false
  const parts = path.split('/')
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return false
  return ids.some((id) => !!id && parts.length > 1 && parts[0] === id)
}
