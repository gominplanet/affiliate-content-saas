// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// ONE VIDEO, OR ONE PART OF IT, FROM MVP TO TRYBE'S UPLOAD LINK. The app's
// MVP_TRYBE_PUT_FILE, the same job as SCOUT's trybePutFile: fetch the bytes
// from MVP's storage (a range of them for one part of a big file), then PUT
// them to the link TRYBE gave. Done by iOS itself, not in a web page, so the
// transfer carries on when the creator switches apps, and the screen stays
// on while it runs. Answers { ok, status, etag, bytes, error }, SCOUT's shape;
// the etag is what TRYBE needs back for each part.

import { File, Paths, UploadType } from 'expo-file-system'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'

export interface PutFileInput { fileUrl?: unknown; uploadUrl?: unknown; contentType?: unknown; start?: unknown; end?: unknown }
export interface PutFileResult { ok: boolean; status?: number; etag?: string | null; bytes?: number; error?: string | null; detail?: string }

const KEEP_AWAKE = 'trybe-upload'

function tempFile(tag: string): File {
  return new File(Paths.cache, `trybe-${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.bin`)
}

function drop(f: File | null) {
  try { if (f && f.exists) f.delete() } catch { /* the cache is cleared by iOS anyway */ }
}

function headerValue(headers: Record<string, string> | undefined, name: string): string | null {
  if (!headers) return null
  const k = Object.keys(headers).find((h) => h.toLowerCase() === name.toLowerCase())
  return k ? headers[k] : null
}

export async function putFile(o: PutFileInput): Promise<PutFileResult> {
  const fileUrl = String(o.fileUrl || '')
  const uploadUrl = String(o.uploadUrl || '')
  if (!/^https:\/\//.test(fileUrl)) return { ok: false, error: 'bad-file-url' }
  if (!/^https:\/\//.test(uploadUrl)) return { ok: false, error: 'bad-upload-url' }
  const contentType = String(o.contentType || 'video/mp4').slice(0, 80)
  const start = typeof o.start === 'number' ? o.start : null
  const end = typeof o.end === 'number' ? o.end : null
  const ranged = start != null && end != null && end > start

  let whole: File | null = null
  let part: File | null = null
  await activateKeepAwakeAsync(KEEP_AWAKE).catch(() => {})
  try {
    // 1. The bytes, from MVP's storage.
    try {
      whole = await File.downloadFileAsync(fileUrl, tempFile('src'), {
        headers: ranged ? { Range: `bytes=${start}-${(end as number) - 1}` } : {},
        idempotent: true,
      })
    } catch (e) {
      return { ok: false, error: 'file-fetch-failed', detail: e instanceof Error ? e.message : String(e) }
    }
    let send: File = whole
    if (ranged) {
      const want = (end as number) - (start as number)
      const got = whole.size ?? 0
      if (got !== want) {
        // A store that sent the whole file for a range: the part is cut here.
        if (got < (end as number)) return { ok: false, error: 'file-size-mismatch', detail: `${got} of ${want} bytes` }
        const h = whole.open()
        try {
          h.offset = start as number
          const bytes = await h.readBytes(want)
          if (bytes.length !== want) return { ok: false, error: 'file-size-mismatch', detail: `${bytes.length} of ${want} bytes` }
          part = tempFile('part')
          part.create()
          part.write(bytes)
        } finally { h.close() }
        send = part
      }
    }
    // 2. To TRYBE's upload link, by iOS, carrying on in the background.
    const res = await send.upload(uploadUrl, {
      httpMethod: 'PUT',
      uploadType: UploadType.BINARY_CONTENT,
      headers: { 'Content-Type': contentType },
      sessionType: 'background',
    })
    const ok = res.status >= 200 && res.status < 300
    return { ok, status: res.status, etag: headerValue(res.headers, 'etag'), bytes: send.size ?? undefined, error: ok ? null : `put-${res.status}` }
  } catch (e) {
    return { ok: false, error: 'upload-failed', detail: e instanceof Error ? e.message : String(e) }
  } finally {
    drop(part); drop(whole)
    deactivateKeepAwake(KEEP_AWAKE)
  }
}
