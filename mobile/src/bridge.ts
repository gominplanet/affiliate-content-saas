// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE APP AS SCOUT. MVP's pages send SCOUT messages (lib/extension-frame.ts);
// inside the app they arrive here (lib/mvp-app.ts). The app answers the ones
// a TRYBE upload needs, in SCOUT's shapes, and refuses every other one with
// 'not-in-app', so a page that asks for something the app cannot do hears so.

import type { TrybeSession } from './trybe-session'
import { putFile, type PutFileInput } from './put-file'

type Msg = { type?: string; [k: string]: unknown }

export async function handleScoutMessage(msg: Msg, trybe: TrybeSession): Promise<unknown> {
  switch (msg?.type) {
    case 'MVP_TRYBE_ACCESS':
      // SCOUT asks Chrome for jointrybe.com; the app needs no such permission.
      return { granted: true }
    case 'MVP_TRYBE_TAB': {
      const p = await trybe.probe()
      return { open: true, signedIn: !!p?.signedIn, allowed: true }
    }
    case 'MVP_TRYBE_TAB_OPEN': {
      // "Open TRYBE" on a computer; here, the TRYBE screen to sign in.
      const signedIn = await trybe.ensureSignedIn(true)
      return { open: signedIn, opened: true }
    }
    case 'MVP_TRYBE_API':
      return trybe.api(msg.method, msg.path, msg.body)
    case 'MVP_TRYBE_PUT_FILE':
      if (!(await trybe.ensureSignedIn(true))) return { ok: false, error: 'not-signed-in' }
      return putFile(msg as PutFileInput)
    default:
      return { ok: false, error: 'not-in-app', outcome: 'failed' }
  }
}
