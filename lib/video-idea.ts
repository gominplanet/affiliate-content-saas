// YOUR IDEA FOR THIS VIDEO (Seb, 2026-12-13: "a little box of a prompt. If
// someone has an idea for a video, have MVP use that prompt to create the
// video as well with the shots").
//
// The creator writes, in their own words, what they want this video to be:
// "open on the close-up of the lid", "keep it under a minute", "the B-roll of
// it folding when I talk about storage", "title: worth it for $30?". It is kept
// on the video (review_edits.info.idea) and given to the planner that decides
// the cuts, where each B-roll shot goes, the slow zooms and the title
// (lib/review-edit-plan planEdit). The planner says back, in one or two
// sentences, what it did with the idea and what it could not do; the card
// shows that, so an idea MVP could not follow never looks like one it did.
//
// Pure: used by the page, the route and the planner.

/** The longest idea kept, in characters. */
export const IDEA_MAX = 600

/** The idea as typed, made safe to keep and to give the planner: text only,
 *  no control characters, spaces tidied, at most IDEA_MAX long. Null when
 *  nothing is left. Pure. */
export function cleanIdea(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n').map((l) => l.trim()).join('\n')
    .trim()
    .slice(0, IDEA_MAX)
    .trim()
  return t || null
}

/** The idea kept on a video, or null. Pure. */
export function ideaOf(info: { idea?: unknown } | null | undefined): string | null {
  return cleanIdea(info?.idea)
}

/** How the idea is put in front of the planner. Pure. */
export function ideaPart(idea: string | null | undefined): string {
  const t = cleanIdea(idea)
  return t ? `THE CREATOR'S IDEA FOR THIS VIDEO, in their own words:\n"""\n${t}\n"""\n\n` : ''
}

/** What the planner is told to do with an idea (added to its rules only when
 *  there is one, so a video without an idea is planned exactly as before). */
export const IDEA_RULES = [
  'THE CREATOR\'S IDEA: the creator wrote what they want this video to be. Follow it wherever this editor can:',
  'which lines to keep and which to cut (a length they ask for, a part to keep or to drop), which B-roll shot goes over which line and in what order,',
  'which lines get a slow zoom (keys), and the title (use theirs when they give one).',
  'It never changes what they actually said: never invent words, never keep a mistake or a restart because the idea asks for more length,',
  'and never put a B-roll shot over a line it does not fit. When the idea asks for something the footage does not have, do what the footage allows.',
  'This plan cannot add music, a voiceover, new footage or sound effects, and cannot reorder what was said. Captions, the logo and how the title looks are set in the creator\'s look, not here: say so if the idea asks for them.',
  'In "followed" (a field of the JSON reply), write one or two short plain sentences to the creator: what you did with their idea, and anything in it you could not do and why.',
  'Speak to them as "you". No dashes.',
].join(' ')

/** What the card says about a video's idea: the idea, and what MVP did with
 *  it, or that it is still to be read, or that MVP did not say. Pure. */
export function ideaWords(o: { idea: string | null; followed: string | null | undefined; read: boolean; reading: boolean }): { idea: string; result: string; said: boolean } | null {
  const idea = cleanIdea(o.idea)
  if (!idea) return null
  const followed = typeof o.followed === 'string' ? o.followed.trim() : ''
  if (o.reading || !o.read) return { idea, result: 'MVP uses it when it reads your takes and decides the cuts.', said: false }
  if (followed) return { idea, result: followed, said: true }
  return { idea, result: 'MVP read your idea with your takes, but did not say what it changed. Cut it again from the start to have it read once more.', said: false }
}
