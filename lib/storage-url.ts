// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
/**
 * Extract the object key from a Supabase Storage PUBLIC url, so it can be passed
 * to `storage.from(bucket).remove([key])`. Returns null if the url isn't a
 * public object url for that bucket (e.g. an external/CDN url we don't own).
 *
 *   https://<proj>.supabase.co/storage/v1/object/public/instagram-videos/uid/x.mp4
 *     → "uid/x.mp4"
 */
export function storagePathFromPublicUrl(url: string | null | undefined, bucket: string): string | null {
  if (!url) return null
  const marker = `/storage/v1/object/public/${bucket}/`
  const i = url.indexOf(marker)
  if (i === -1) return null
  const raw = url.slice(i + marker.length).split('?')[0]
  try { return decodeURIComponent(raw) } catch { return raw }
}

/** The same public file, served as a download with its own name (Supabase's
 *  ?download=), so a creator can keep a copy of what they recorded or filmed
 *  (Seb, 2026-12-02: "users also need the option to be able to download it
 *  back to keep"). A link's own download attribute is ignored across sites. */
export function downloadHref(url: string, name: string): string {
  const clean = String(name || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'file'
  return `${url}${url.includes('?') ? '&' : '?'}download=${encodeURIComponent(clean)}`
}

/** A file ending: a dot, then 2 to 4 letters or digits with at least one letter
 *  (".wav", ".mp4"; never the ".05" of a time). */
export const FILE_END = /\.(?=[a-z0-9]*[a-z])[a-z0-9]{2,4}$/i

/** The name a downloaded file is saved under: the name it has in MVP, with the
 *  ending of the file actually stored (a part cut from a .wav recording can be
 *  an .m4a), so it opens in the right app. Pure. */
export function downloadName(name: string, url: string): string {
  const ext = (String(url).split('?')[0].match(/\.([a-z0-9]{2,4})$/i)?.[1] ?? '').toLowerCase()
  const base = String(name || 'file').replace(FILE_END, '').trim() || 'file'
  return ext ? `${base}.${ext}` : base
}
