'use client'

/**
 * /agency — Virtual Assistants management (the page is still mounted at
 * /agency since the API + DB tables are named agency_*; user-facing copy
 * everywhere says "Virtual Assistants").
 *
 *   - Invite a new VA by email + permission set + optional note
 *   - List pending invites with their age (revoke + re-invite)
 *   - List active VAs with their permissions (revoke + edit perms inline)
 *   - Show "N of M seats used" gauge (or "Unlimited" for admin)
 *
 * Non-Pro users get the paywall card — same pattern as /developers + /branding.
 *
 * WHERE THIS ACTUALLY STANDS (kept accurate deliberately — the comment said
 * "Phase 1, VAs don't inherit anything" while the banner on the page said
 * "Phase 2 live, full workspace sharing", and both cannot be true):
 *
 *   - Resource SHARING is live for content: migration 116 widened the SELECT
 *     policy on youtube_videos, blog_posts, brand_profiles and wordpress_sites
 *     so a VA sees the owner's workspace.
 *   - integrations is deliberately NOT shared (migration 320). It holds OAuth
 *     tokens and API keys, and a route block only hides a page: a VA is an
 *     authenticated user and could read the row straight from the browser.
 *     Routes that legitimately need the owner's credentials use the service
 *     role, so the key is used server-side and never sent to a client.
 *   - PERMISSIONS are only partly enforced. manage_newsletter gates the
 *     newsletter write routes via denyNewsletterWrite. The other five keys are
 *     stored and displayed but not checked anywhere, which the page now says
 *     out loud rather than presenting six switches that look equally real.
 *   - Owner-scoped WRITES are still thin: getOwnerUserId is wired into four
 *     routes, not every route that filters by user_id.
 */

import { useEffect, useState } from 'react'
import { VirtualAssistantsGuide } from '@/components/guide/tool-guides'
import Link from 'next/link'
import { toast } from 'sonner'
import { Users, Lock, Plus, Mail, Trash2, Clock, Shield, User as UserIcon, Check, X as XIcon } from 'lucide-react'
import { useConfirm } from '@/components/ui/useConfirm'
import FeatureLockedCard from '@/components/ui/FeatureLockedCard'
import { createBrowserClient } from '@/lib/supabase/client'
import { type Tier } from '@/lib/tier'
import { effectiveTier, VIEW_AS_EVENT } from '@/lib/view-as'
// Import from the client-safe file — '@/lib/agency' pulls in node:crypto
// (for invite-token generation) which can't bundle for the browser.
import {
  VA_PERMISSION_KEYS, VA_PERMISSION_META, DEFAULT_VA_PERMISSIONS,
  type VaPermissions, type VaPermissionKey,
} from '@/lib/agency-permissions'
import { ByLook } from '@/components/layout/teal-ui'
import PageHero from '@/components/layout/PageHero'

interface InviteRow {
  id: string
  email: string
  role: 'admin' | 'member'
  note: string | null
  permissions: VaPermissions | null
  created_at: string
}
interface MemberRow {
  id: string
  member_user_id: string
  role: 'admin' | 'member'
  permissions: VaPermissions | null
  created_at: string
}
interface AgencyState {
  tier: string
  seatCeiling: number | null
  seatCeilingUnbounded: boolean
  seatsUsed: number
  seatsRemaining: number | null
  members: MemberRow[]
  invites: InviteRow[]
}

export default function AgencyPage() {
  const { confirm, ConfirmHost } = useConfirm()
  const [loading, setLoading] = useState(true)
  const [state, setState] = useState<AgencyState | null>(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'admin' | 'member'>('member')
  const [note, setNote] = useState('')
  const [permissions, setPermissions] = useState<VaPermissions>({ ...DEFAULT_VA_PERMISSIONS })
  const [inviting, setInviting] = useState(false)
  // Set when the invite was saved but its email did not go out, so the owner
  // can copy the link to the assistant (overnight audit, 2026-12-20).
  const [unsentInvite, setUnsentInvite] = useState<{ email: string; acceptUrl: string } | null>(null)
  // Member id whose permissions panel is currently expanded for editing.
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null)
  const [memberDraftPerms, setMemberDraftPerms] = useState<VaPermissions | null>(null)
  const [savingMember, setSavingMember] = useState(false)

  // Tier restructure 2026-06-04: VAs are Pro-only (up to 3 with granular
  // perms). Trial / Creator / Studio all see the FeatureLockedCard. The
  // page used to read state.tier from /api/agency, but that returns admin's
  // real DB tier even for admin View-as Trial → gate never triggered.
  // previewTier lives separately and uses effectiveTier() so the upsell
  // shows for admins previewing as anything below Pro.
  const [previewTier, setPreviewTier] = useState<Tier | null>(null)
  useEffect(() => {
    let cancelled = false
    let realTier: string = 'trial'
    const apply = () => { if (!cancelled) setPreviewTier(effectiveTier(realTier)) }
    ;(async () => {
      try {
        const supabase = createBrowserClient()
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) { realTier = 'trial'; apply(); return }
        const { data } = await supabase
          .from('integrations').select('tier').eq('user_id', user.id).maybeSingle()
        realTier = (data as { tier?: string } | null)?.tier ?? 'trial'
        apply()
      } catch {
        realTier = 'trial'
        apply()
      }
    })()
    window.addEventListener(VIEW_AS_EVENT, apply)
    return () => { cancelled = true; window.removeEventListener(VIEW_AS_EVENT, apply) }
  }, [])

  useEffect(() => { void refresh() }, [])

  async function refresh() {
    try {
      const res = await fetch('/api/agency')
      if (!res.ok) {
        const body = await res.text().catch(() => '')
        toast.error(`Could not load your team${body ? `: ${body.slice(0, 120)}` : ''}`)
        return
      }
      const data = await res.json()
      setState(data)
    } catch (err) {
      // Network blip / response.json() throws — without this catch the
      // page sat on the paywall card even on Pro because state stayed null.
      toast.error(err instanceof Error ? err.message : 'Could not load your team')
    } finally {
      setLoading(false)
    }
  }

  function togglePermission(key: VaPermissionKey) {
    setPermissions(prev => ({ ...prev, [key]: !prev[key] }))
  }

  async function handleInvite() {
    if (!email.trim()) {
      toast.error('Enter an email')
      return
    }
    setInviting(true)
    try {
      const res = await fetch('/api/agency', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          role,
          note: note.trim() || undefined,
          permissions,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Failed to send invite')
        return
      }
      if (data.emailSent === false) {
        setUnsentInvite(typeof data.acceptUrl === 'string' ? { email: email.trim(), acceptUrl: data.acceptUrl } : null)
        toast.error(`The invite was saved but the email to ${email.trim()} did not go out. Copy the link below and send it to them yourself.`)
      } else {
        setUnsentInvite(null)
        toast.success(`Invite sent to ${email.trim()}`)
      }
      setEmail(''); setRole('member'); setNote('')
      setPermissions({ ...DEFAULT_VA_PERMISSIONS })
      void refresh()
    } catch {
      toast.error('Could not reach the server. The invite was not sent.')
    } finally {
      setInviting(false)
    }
  }

  async function handleRevokeInvite(id: string, email: string) {
    if (!(await confirm({
      title: 'Cancel this invite?',
      description: `The invite to "${email}" will be revoked and the link won't work anymore. You can re-invite the same email afterwards.`,
      confirmLabel: 'Cancel invite',
      destructive: true,
    }))) return
    const res = await fetch(`/api/agency/invites/${id}`, { method: 'DELETE' }).catch(() => null)
    if (!res?.ok) {
      toast.error('Failed to cancel invite')
      return
    }
    toast.success(`Cancelled invite to ${email}`)
    void refresh()
  }

  async function handleRevokeMember(id: string) {
    if (!(await confirm({
      title: 'Remove this VA from your team?',
      description: 'The VA will lose access to your account immediately. Their account stays open but is no longer linked to your workspace.',
      confirmLabel: 'Revoke access',
      destructive: true,
    }))) return
    const res = await fetch(`/api/agency/members/${id}`, { method: 'DELETE' }).catch(() => null)
    if (!res?.ok) {
      toast.error('Failed to revoke access')
      return
    }
    toast.success('Access revoked')
    void refresh()
  }

  function startEditMember(m: MemberRow) {
    setEditingMemberId(m.id)
    setMemberDraftPerms({ ...DEFAULT_VA_PERMISSIONS, ...(m.permissions || {}) })
  }

  function toggleMemberDraftPerm(key: VaPermissionKey) {
    setMemberDraftPerms(prev => prev ? { ...prev, [key]: !prev[key] } : prev)
  }

  async function saveMemberPermissions(id: string) {
    if (!memberDraftPerms) return
    setSavingMember(true)
    try {
      const res = await fetch(`/api/agency/members/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ permissions: memberDraftPerms }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Failed to update permissions')
        return
      }
      toast.success('Permissions updated')
      setEditingMemberId(null)
      setMemberDraftPerms(null)
      void refresh()
    } catch {
      toast.error('Could not reach the server. Permissions were not changed.')
    } finally {
      setSavingMember(false)
    }
  }

  // Tier gate — render the FeatureLockedCard BEFORE the loading spinner
  // so trial/creator/studio users (or admins View-as'ing them) don't see
  // a flash of "Loading…" before the lock. previewTier comes from
  // effectiveTier() so the View-as override is honored.
  if (previewTier !== null && previewTier !== 'pro' && previewTier !== 'admin') {
    return (
      <FeatureLockedCard
        icon={<Users size={28} strokeWidth={1.8} />}
        feature="Team"
        description="Invite VAs or contractors to your workspace. Each VA gets their own login on your single Pro subscription, and never sees your billing, brand profile, integrations, API keys, or this settings page."
        bullets={[
          'Up to 3 VA seats included with Pro',
          'Social publishing controlled per VA; other scopes recorded for each person',
          'VAs work under your account (single subscription, multiple logins)',
          'Revoke access instantly: no downtime',
          'Owner-only routes: billing, brand profile, integrations, WordPress, API keys',
        ]}
        requiredTier="pro"
        currentTier={previewTier}
      />
    )
  }

  if (loading) {
    return <div className="max-w-3xl mx-auto p-8 text-sm text-gray-500 dark:text-gray-400">Loading…</div>
  }

  // Defensive fallback: previewTier says Pro/Admin but the API
  // returned a non-Pro state.tier (drift between view-as and reality).
  // Should never happen for a real Pro user, but rather show the lock
  // than render the form with no seats.
  const isPro = state?.tier === 'pro' || state?.tier === 'admin'
  if (!isPro || !state) {
    return (
      <FeatureLockedCard
        icon={<Users size={28} strokeWidth={1.8} />}
        feature="Team"
        description="Invite VAs or contractors to your workspace. Each VA gets their own login on your single Pro subscription, and never sees your billing, integrations or API keys."
        bullets={[
          'Up to 3 VA seats included with Pro',
          'Social publishing controlled per VA; other scopes recorded for each person',
          'Revoke access instantly',
        ]}
        requiredTier="pro"
        currentTier={previewTier ?? 'trial'}
      />
    )
  }

  const canInvite = state.seatCeilingUnbounded || (state.seatsRemaining ?? 0) > 0
  const seatsCopy = state.seatCeilingUnbounded
    ? `${state.seatsUsed} active`
    : `${state.seatsUsed} of ${state.seatCeiling} seats used`

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-6">
      <ByLook
        teal={(
          <PageHero title="Team" subtitle={<>Invite VAs or contractors to work in your workspace. They get their own login on your single Pro subscription. <b>{seatsCopy}</b>.</>} guide={<VirtualAssistantsGuide />} />
        )}
        classic={(
          <>
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Users size={22} /> Team
              <VirtualAssistantsGuide />
            </h1>
            <p className="text-sm text-gray-500 mt-1 dark:text-gray-400">
              Invite VAs or contractors to work in your workspace. They get their own login on your
              single Pro subscription. <b>{seatsCopy}</b>.
              <span className="block mt-1 text-[12px]">Formerly Virtual Assistants.</span>
            </p>
          </div>
          </>
        )}
      />

      {/* What a VA can reach. Content sharing is real (migration 116 widened
          SELECT on the content tables). The credential row is deliberately not
          shared, and that is worth stating here rather than only in a
          migration nobody reads. */}
      <div data-tour="team-sharing" className="bg-emerald-50 dark:bg-emerald-900/25 border border-emerald-200 dark:border-emerald-500/30 rounded-lg p-3 text-xs text-emerald-900 dark:text-emerald-100">
        <b>Workspace sharing is live:</b> VAs you invite see your videos, posts, WordPress sites,
        brand voice and face library, so they can ship content. Everything they make counts in
        your Pro allowances and AI limit, Co-Pilot included, never in an allowance of their own.
        In TRYBE each VA stays on their own TRYBE plan. VAs cannot reach your brand profile editor, billing,
        integrations setup, or this page, and they can no longer read your stored API keys.
      </div>

      {/* Said plainly, because the toggles below look like six working switches
          and only one of them currently stops anything. A permission screen that
          overstates what it enforces is worse than no permission screen: an
          owner unticks "Publish to socials", believes their accounts are
          protected, and nothing changed. */}
      <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-500/30 rounded-lg p-3 text-xs text-amber-900 dark:text-amber-100">
        <b>What these permissions do today:</b> “Manage newsletter” and “Publish to socials” are enforced.
        A VA with “Publish to socials” posts and schedules through the accounts you connected, without
        ever needing your social logins; without it, they can see your queue but cannot post. Only you
        can connect or disconnect an account. The other four are recorded on the VA and shown here,
        but are not yet enforced at every route, so treat them as your intent for a VA rather
        than a lock. Invite people you trust with the workspace, and revoke to remove access.
      </div>

      {/* Invite form */}
      <div data-tour="team-invite" className="border rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
          Invite someone to your team
        </h2>
        <div className="space-y-3">
          <input
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="va@example.com"
            disabled={!canInvite}
            className="w-full px-3 py-2 border rounded-lg text-sm disabled:bg-gray-50 disabled:opacity-50"
          />
          <div className="flex items-center gap-3">
            <select
              value={role}
              onChange={e => setRole(e.target.value as 'admin' | 'member')}
              disabled={!canInvite}
              className="px-3 py-2 border rounded-lg text-sm disabled:opacity-50"
            >
              <option value="member">Member: can use granted permissions</option>
              <option value="admin">Admin: can also manage other VAs</option>
            </select>
          </div>
          <textarea
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder='Personal note (optional, e.g. "welcome aboard Sarah!")'
            maxLength={280}
            rows={2}
            disabled={!canInvite}
            className="w-full px-3 py-2 border rounded-lg text-sm disabled:bg-gray-50 disabled:opacity-50"
          />

          {/* Permissions grid */}
          <div data-tour="team-perms" className="border border-gray-200 rounded-lg p-3 space-y-2">
            <p className="text-xs font-semibold text-gray-700 uppercase tracking-wider dark:text-gray-300">
              What this VA can do
            </p>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              VAs can NEVER access: billing, brand profile, integrations, WordPress settings,
              blog customization, API keys, or this page. Those are owner-only.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              {VA_PERMISSION_KEYS.map(key => {
                const meta = VA_PERMISSION_META[key]
                return (
                  <label key={key} className="flex items-start gap-2 cursor-pointer p-2 rounded hover:bg-gray-50">
                    <input
                      type="checkbox"
                      checked={permissions[key]}
                      onChange={() => togglePermission(key)}
                      disabled={!canInvite}
                      className="accent-[#7C3AED] mt-0.5"
                    />
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs font-medium text-[#1d1d1f] dark:text-[#f5f5f7]">{meta.label}</span>
                      <span className="block text-[11px] text-gray-500 leading-tight dark:text-gray-400">{meta.help}</span>
                    </span>
                  </label>
                )
              })}
            </div>
          </div>

          <button
            onClick={handleInvite}
            disabled={inviting || !canInvite || !email.trim()}
            className="px-4 py-2 rounded-lg font-semibold text-white text-sm inline-flex items-center gap-1.5 disabled:opacity-50"
            style={{ background: 'var(--accent)' }}
          >
            <Plus size={14} /> {inviting ? 'Sending…' : 'Send invite'}
          </button>
          {unsentInvite && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
              <p className="font-semibold">The invite email to {unsentInvite.email} did not go out.</p>
              <p className="mt-1">The invite is saved. Send them this link yourself so they can accept it:</p>
              <div className="mt-2 flex items-center gap-2">
                <input
                  readOnly
                  value={unsentInvite.acceptUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 min-w-0 rounded border border-amber-300 bg-white px-2 py-1 font-mono text-[11px] text-[#1d1d1f] dark:border-amber-700 dark:bg-transparent dark:text-[#f5f5f7]"
                />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(unsentInvite.acceptUrl).then(
                      () => toast.success('Invite link copied'),
                      () => toast.error('Could not copy. Select the link and copy it by hand.'),
                    )
                  }}
                  className="shrink-0 rounded border border-amber-400 px-2 py-1 font-semibold"
                >
                  Copy link
                </button>
                <button type="button" onClick={() => setUnsentInvite(null)} className="shrink-0 px-1" aria-label="Dismiss">
                  <XIcon size={14} />
                </button>
              </div>
            </div>
          )}
          {!canInvite && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              All seats used. Revoke a VA or cancel a pending invite to add someone new.
            </p>
          )}
        </div>
      </div>

      {/* Active VAs */}
      <div data-tour="team-active" className="border rounded-xl p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-500 mb-3 dark:text-gray-400">
          Active VAs ({state.members.length})
        </h2>
        {state.members.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            No active VAs yet. Invite someone above. They'll appear here once they accept.
          </p>
        ) : (
          <ul className="divide-y">
            {state.members.map(m => {
              const editing = editingMemberId === m.id
              const memberPerms = m.permissions || DEFAULT_VA_PERMISSIONS
              const grantedCount = VA_PERMISSION_KEYS.filter(k => memberPerms[k]).length
              return (
                <li key={m.id} className="py-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center dark:bg-white/10">
                      {m.role === 'admin' ? <Shield size={16} className="text-amber-600 dark:text-amber-400" /> : <UserIcon size={16} className="text-gray-500 dark:text-gray-400" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-mono text-gray-500 truncate dark:text-gray-400">{m.member_user_id.slice(0, 8)}…</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">
                        {m.role === 'admin' ? 'Admin' : 'Member'} · joined {new Date(m.created_at).toLocaleDateString()}
                        {' · '}
                        <button
                          onClick={() => editing ? setEditingMemberId(null) : startEditMember(m)}
                          className="text-[#7C3AED] hover:underline"
                        >
                          {grantedCount} of {VA_PERMISSION_KEYS.length} permissions {editing ? '(close)' : '(edit)'}
                        </button>
                      </div>
                    </div>
                    <button
                      onClick={() => void handleRevokeMember(m.id)}
                      className="text-red-600 hover:bg-red-50 rounded p-1.5"
                      title="Revoke access"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  {editing && memberDraftPerms && (
                    <div className="mt-3 ml-12 border border-gray-200 rounded-lg p-3 bg-gray-50 space-y-2 dark:border-white/10 dark:bg-white/5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                        {VA_PERMISSION_KEYS.map(key => {
                          const meta = VA_PERMISSION_META[key]
                          return (
                            <label key={key} className="flex items-start gap-2 cursor-pointer p-1.5 rounded hover:bg-white dark:hover:bg-white/10">
                              <input
                                type="checkbox"
                                checked={memberDraftPerms[key]}
                                onChange={() => toggleMemberDraftPerm(key)}
                                className="accent-[#7C3AED] mt-0.5"
                              />
                              <span className="text-xs text-gray-800 dark:text-gray-100">{meta.label}</span>
                            </label>
                          )
                        })}
                      </div>
                      <div className="flex items-center gap-2 pt-2">
                        <button
                          onClick={() => void saveMemberPermissions(m.id)}
                          disabled={savingMember}
                          className="px-3 py-1.5 text-xs font-semibold text-white rounded inline-flex items-center gap-1 disabled:opacity-50"
                          style={{ background: 'var(--accent)' }}
                        >
                          <Check size={11} /> {savingMember ? 'Saving…' : 'Save'}
                        </button>
                        <button
                          onClick={() => { setEditingMemberId(null); setMemberDraftPerms(null) }}
                          className="px-3 py-1.5 text-xs text-gray-600 hover:text-gray-900 rounded inline-flex items-center gap-1 dark:text-gray-400 dark:hover:text-gray-100"
                        >
                          <XIcon size={11} /> Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {/* Pending invites */}
      <div data-tour="team-pending" className="border rounded-xl p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-gray-500 mb-3 dark:text-gray-400">
          Pending invites ({state.invites.length})
        </h2>
        {state.invites.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">No pending invites.</p>
        ) : (
          <ul className="divide-y">
            {state.invites.map(inv => {
              const invPerms = inv.permissions || DEFAULT_VA_PERMISSIONS
              const grantedCount = VA_PERMISSION_KEYS.filter(k => invPerms[k]).length
              return (
                <li key={inv.id} className="py-3 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center dark:bg-white/10">
                    <Mail size={16} className="text-gray-500 dark:text-gray-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold truncate">{inv.email}</div>
                    <div className="text-xs text-gray-500 inline-flex items-center gap-1.5 dark:text-gray-400">
                      <Clock size={11} /> Sent {new Date(inv.created_at).toLocaleDateString()} ·{' '}
                      {inv.role === 'admin' ? 'Admin' : 'Member'} · {grantedCount} permission{grantedCount === 1 ? '' : 's'}
                    </div>
                    {inv.note && <div className="text-xs text-gray-500 italic mt-0.5 dark:text-gray-400">"{inv.note}"</div>}
                  </div>
                  <button
                    onClick={() => void handleRevokeInvite(inv.id, inv.email)}
                    className="text-red-600 hover:bg-red-50 rounded p-1.5"
                    title="Cancel invite"
                  >
                    <Trash2 size={16} />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <ConfirmHost />
    </div>
  )
}
