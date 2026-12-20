/**
 * /threads-deletion-confirmed: where Meta sends someone who removed MVP from
 * their Threads account and asked for their data to be deleted.
 *
 * app/api/auth/threads/delete-data does the deletion when Meta calls it, and
 * returns this address with a confirmation code. The code ends in what
 * actually happened ('removed', 'none' or 'unknown'), so this page says that
 * and nothing it cannot know. Public (middleware publicPaths): the person
 * reading it and Meta's reviewers have no MVP session.
 */
import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Threads data deletion | MVP Affiliate',
  robots: { index: false, follow: false },
}

type Outcome = 'removed' | 'none' | 'unknown' | 'failed'

/** The outcome the delete-data route put at the end of the code. Codes made
 *  before it did (mvp_<id>_<time>) say only that the request was received. */
function outcomeOf(code: string): Outcome | 'received' {
  const last = code.split('_').pop() || ''
  if (last === 'removed' || last === 'none' || last === 'unknown' || last === 'failed') return last
  return 'received'
}

const COPY: Record<Outcome | 'received', { title: string; body: string[] }> = {
  removed: {
    title: 'Your Threads data was deleted from MVP',
    body: [
      'When you removed MVP from your Threads account, Threads told MVP, and MVP deleted what it kept for that account: the access token that let MVP post for you, your Threads account ID and your Threads username.',
      'MVP can no longer post to your Threads account or read it.',
      'Posts MVP already published are on Threads, not in MVP, so they stay there. Delete them in the Threads app if you want them gone. MVP keeps its own note of which of your blog posts it shared to Threads, so your post history in MVP still shows them.',
    ],
  },
  none: {
    title: 'MVP had no Threads data to delete',
    body: [
      'Threads asked MVP to delete the data for this Threads account, but no MVP account was connected to it, so MVP held nothing for it and nothing was deleted.',
    ],
  },
  unknown: {
    title: 'MVP could not tell which account this was for',
    body: [
      'Threads sent the request without naming a Threads account, so MVP could not match it to any data and deleted nothing.',
      'If you connected Threads to MVP, you can remove the connection yourself on the Connect socials page in MVP.',
    ],
  },
  failed: {
    title: 'MVP could not finish deleting your Threads data',
    body: [
      'Threads told MVP to delete the data it keeps for this Threads account, but MVP\u2019s database did not complete the deletion, so some of it may still be there.',
      'Remove the connection yourself on the Connect socials page in MVP, or write to MVP support and the team will delete it by hand.',
    ],
  },
  received: {
    title: 'MVP received your Threads deletion request',
    body: [
      'MVP deletes the access token, account ID and username it keeps for a Threads account as soon as Threads sends the request.',
      'If you connected Threads to MVP, you can check the connection is gone on the Connect socials page in MVP.',
    ],
  },
}

export default async function ThreadsDeletionConfirmedPage({ searchParams }: { searchParams: Promise<{ id?: string | string[] }> }) {
  const raw = (await searchParams).id
  const code = (Array.isArray(raw) ? raw[0] : raw || '').trim().slice(0, 120)
  const copy = COPY[code ? outcomeOf(code) : 'unknown']
  return (
    <div className="min-h-screen bg-[#f5f5f7] dark:bg-[#000] flex items-center justify-center px-4 py-16">
      <div className="max-w-md w-full bg-white dark:bg-[#1c1c1e] rounded-2xl shadow-sm p-8">
        <h1 className="text-xl font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-3">{copy.title}</h1>
        {copy.body.map((p) => (
          <p key={p} className="text-sm text-[#3a3a3c] dark:text-[#ebebf0] leading-relaxed mb-3">{p}</p>
        ))}
        {code && (
          <p className="text-xs text-[#6e6e73] dark:text-[#a1a1a6] mt-4 break-all">
            Confirmation code: <span className="font-mono">{code}</span>
          </p>
        )}
        <div className="flex flex-wrap gap-x-4 gap-y-2 mt-6 text-sm">
          <Link href="/connect-socials" className="font-semibold text-[#7C3AED] hover:underline">Open Connect socials in MVP</Link>
          <Link href="/privacy" className="font-semibold text-[#7C3AED] hover:underline">Read MVP&apos;s privacy policy</Link>
        </div>
      </div>
    </div>
  )
}
