// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// YOUR TRYBE WALLET, READ THROUGH SCOUT (lib/trybe-wallet): one GET from the
// creator's own TRYBE tab, the request TRYBE's own earnings page makes (read
// only; SCOUT 1.64.0 allows it). Kept 5 minutes in this tab. Never throws:
// an older SCOUT, or TRYBE not answering, is said, never shown as $0.
'use client'

import { useEffect, useState } from 'react'
import { requestTrybeApi } from '@/lib/extension-frame'
import { readWallet, WALLET_PATH, type Wallet } from '@/lib/trybe-wallet'

export type WalletRead =
  | { wallet: Wallet; why: 'ok' }
  | { wallet: null; why: 'update-scout' | 'failed'; status?: number }

let kept: { at: number; read: WalletRead } | null = null
const KEEP_MS = 5 * 60_000

export async function readTrybeWallet(fresh = false): Promise<WalletRead> {
  if (!fresh && kept && Date.now() - kept.at < KEEP_MS) return kept.read
  let read: WalletRead
  try {
    const r = await requestTrybeApi('GET', WALLET_PATH).catch(() => null)
    if (!r) read = { wallet: null, why: 'failed' }
    else if (!r.ok && r.error === 'not-allowed') read = { wallet: null, why: 'update-scout' }
    else if (!r.ok) read = { wallet: null, why: 'failed', status: r.status }
    else {
      const w = readWallet(r.json)
      read = w ? { wallet: w, why: 'ok' } : { wallet: null, why: 'failed', status: r.status }
    }
  } catch {
    read = { wallet: null, why: 'failed' }
  }
  if (read.why === 'ok') kept = { at: Date.now(), read }
  return read
}

/** The wallet for a page: null while reading or when SCOUT cannot read TRYBE.
 *  A new `again` reads TRYBE afresh (the home's Read again). */
export function useTrybeWallet(on: boolean, again = 0): WalletRead | null {
  const [read, setRead] = useState<WalletRead | null>(null)
  useEffect(() => {
    if (!on) return
    let gone = false
    if (again > 0) setRead(null)
    void readTrybeWallet(again > 0).then((r) => { if (!gone) setRead(r) })
    return () => { gone = true }
  }, [on, again])
  return read
}

/** Why the wallet is not shown, in a few words for a tile's line. */
export function walletWhyNot(r: WalletRead | null): string {
  if (!r) return 'Reading TRYBE'
  if (r.why === 'update-scout') return 'Comes with the newest SCOUT'
  if (r.why === 'failed') return `TRYBE did not answer${r.status ? ` (${r.status})` : ''}`
  return ''
}
