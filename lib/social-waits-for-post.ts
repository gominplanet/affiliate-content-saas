// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A SCHEDULED SOCIAL POST WAITS FOR ITS BLOG POST.
//
// A social row fires at the post's time plus its offset, whether or not the
// post went live. When the draft-flip publish row failed, or WordPress's own
// scheduler ran late (a quiet blog: lib/missed-schedule-heal waits 30 minutes
// before it steps in), the social went out with a link to a draft or a future
// post, a page nobody can open, and Facebook or LinkedIn kept the empty preview
// card. So app/api/cron/process-scheduled asks WordPress for the post's status
// first, and a social whose post is not published waits, checked again every
// NOT_LIVE_RECHECK_MIN, until the post is live or NOT_LIVE_GIVE_UP_MS after the
// post's own time, and then fails saying why. Pure, so it is tested
// (scripts/test-social-waits-for-post.ts).

export const NOT_LIVE_RECHECK_MIN = 10
export const NOT_LIVE_GIVE_UP_MS = 2 * 60 * 60_000

/** Thrown by the cron's social path when WordPress reports the post as
 *  anything but published. Nothing was posted. */
export class PostNotLiveError extends Error {
  readonly wpStatus: string
  readonly postScheduledFor: string | null
  constructor(wpStatus: string, postScheduledFor: string | null) {
    super(`The blog post is not live (WordPress has it as ${wpStatus})`)
    this.name = 'PostNotLiveError'
    this.wpStatus = wpStatus
    this.postScheduledFor = postScheduledFor
  }
}

/** WordPress's word for a post status, said for a person. */
export function wpStatusWords(status: string): string {
  const words: Record<string, string> = { draft: 'a draft', future: 'scheduled', pending: 'pending review', private: 'private', trash: 'in the trash' }
  return words[status] ?? status
}

export type NotLiveOutcome = { wait: true; at: Date; message: string } | { wait: false; message: string }

/** Wait for the post, or give up and say so. */
export function notLiveOutcome(err: Pick<PostNotLiveError, 'wpStatus' | 'postScheduledFor'>, nowMs: number): NotLiveOutcome {
  const status = wpStatusWords(err.wpStatus)
  const postAt = err.postScheduledFor ? Date.parse(err.postScheduledFor) : NaN
  if (!Number.isFinite(postAt)) {
    // Not live and no publish time coming: waiting would never end.
    return { wait: false, message: `Not posted: the blog post is not live (WordPress has it as ${status}) and has no publish time, so this would have linked to a page nobody can open. Publish the post, then send this again.` }
  }
  if (nowMs >= postAt + NOT_LIVE_GIVE_UP_MS) {
    return { wait: false, message: `Not posted: the blog post never went live (WordPress still has it as ${status} two hours after its publish time), so this would have linked to a page nobody can open. Publish the post, then send this again.` }
  }
  const at = new Date(nowMs + NOT_LIVE_RECHECK_MIN * 60_000)
  return { wait: true, at, message: `Waiting: the blog post is not live yet (WordPress has it as ${status}), so this goes out once it is. Checking again at ${at.toISOString().slice(11, 16)} UTC.` }
}
