// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GUIDED TOURS FOR THE LAST PAGES: the area hubs (/area/[section], one tour
// for every area), Writing voice (/learn), /tutorials, /support, /seo/guide,
// /pro-tour (its body is components/tour/tour-content, shared with the public
// /tour), the two TikTok post screens (/tiktok-publish/[blogPostId] and
// /tiktok-publish/video/[videoId]) and TRYBE's What changed tab (TrybeHome
// with view 'market', then TrybeChanges). Each step lights the data-tour
// name, id or aria-label it lists on that page's own components, and a step
// whose target is not on the page is left out.
//
// Not here, on purpose: /developers answers notFound(), and /labs-unlock is
// the retired Labs password screen (middleware no longer sends anyone there),
// a single password box with nothing to walk through.

import type { Tour } from '@/lib/spotlight-tour'

export const TOURS: Record<string, Tour> = {
  // app/(dashboard)/area/[section]: area-card is on unlocked cards only, so
  // the pin step always lights a card that has a pin.
  'page:/area/[section]': {
    id: 'area-section-v1',
    steps: [
      { title: 'This part of MVP', body: 'Every tool in this part of MVP, each on a card that says what it does. Next and Back move through it, and Skip tour closes it.' },
      { target: ['area-tools'], title: 'Every tool you can open', body: 'The same tools your menu lists here, each with a line on what it does. Press a card to open that tool. A card marked Pro comes with Pro.' },
      { target: ['area-card'], title: 'Pin it to your Dashboard', body: "Press the pin in a card's corner to put that tool at the top of your Dashboard. Press it again to unpin. You can pin up to 12." },
    ],
  },

  'page:/learn': {
    id: 'learn-v1',
    steps: [
      { title: 'Welcome to Writing voice', body: 'Teach the blog writer to sound like you. MVP reads every field here each time it writes a post, so the more specific you are, the better.' },
      { target: ['lrn-gaps'], title: 'Let MVP fill in the gaps', body: 'Once you have published a few posts, MVP can read them and suggest answers for the fields you left empty. Your own answers are never overwritten.' },
      { target: ['lrn-learned', 'lrn-scan'], title: 'Your voice, from your videos', body: 'MVP learns how you sound from your own YouTube videos and gets sharper as you publish. Press the button here to read your newest videos now.' },
      { target: ['lrn-basics'], title: 'About you and your reader', body: 'Who you are, who you write for, a sample of writing that sounds exactly like you, and words to avoid, one per line, which are taken out of every post.' },
      { target: ['lrn-calibrate'], title: 'Voice calibration', body: 'Answer in your own words. The writer avoids whatever you call fake, weak or cringe, and leans into what you call intelligent or trustworthy.' },
      { target: ['lrn-style'], title: 'How you talk and think', body: 'Pick a side on each pair, or leave it neutral, and press a picked side again to clear it. Below, choose your speech habits and how you reason.' },
      { target: ['lrn-save'], title: 'Save your answers', body: 'Nothing on this page is kept until you press Save. From then on, MVP reads your answers on every post it writes.' },
    ],
  },

  // tut-soon shows while the step by step videos are paused
  // (lib/tutorial-videos), tut-grid once they are back; one of the two is lit.
  'page:/tutorials': {
    id: 'tutorials-v1',
    steps: [
      { title: 'Welcome to Tutorials', body: 'Video guides to help you get the most out of MVP, and where to find new ones as they come out.' },
      { target: ['tut-subscribe'], title: 'Subscribe on YouTube', body: "Opens MVP Affiliate's YouTube channel, with tips for Amazon Influencers, Amazon Associates and affiliate marketing, plus deep dives on MVP's features." },
      { target: ['section[aria-label="Latest video"]'], title: 'The latest video', body: 'The newest MVP video, pinned here. Play it on this page, or press Watch on YouTube to open it on YouTube.' },
      { target: ['tut-soon'], title: 'New tutorials on the way', body: 'Step by step tutorials for the latest features are being recorded and will appear here. If you get stuck before then, open Ask MVP.' },
      { target: ['tut-grid'], title: 'Step by step tutorials', body: 'Video guides in order, from setting up MVP to your first blog post and Social Push. Play any of them right here.' },
    ],
  },

  'page:/support': {
    id: 'support-v1',
    steps: [
      { title: 'Welcome to Help and Support', body: 'Stuck on something? Start a ticket and MVP Support answers right here in MVP, with no email needed. Every reply stays in the thread.' },
      { target: ['sup-new'], title: 'Start a new ticket', body: 'Give it a subject and say what is happening, what you expected and what you tried. Add a screenshot if it helps, then press Send ticket.' },
      { target: ['sup-ticket', 'sup-empty'], title: 'Your tickets', body: 'Every ticket you send shows here with its status, Waiting for reply, Answered or Closed, and the whole conversation with MVP Support.' },
      { target: ['sup-reply'], title: 'Reply in the thread', body: 'Write back, attach a screenshot if you like, and press Reply. A reply to a closed ticket opens it again.' },
    ],
  },

  // app/(dashboard)/seo/guide: the guide's own section ids and its contents nav.
  'page:/seo/guide': {
    id: 'seo-guide-v1',
    steps: [
      { title: 'Welcome to the SEO guide', body: 'Everything on the SEO & Indexing page, explained from the start: what to do first, a weekly routine, and what each stage and word means.' },
      { target: ['nav[aria-label="In this guide"]'], title: 'Jump to any part', body: 'Every part of this guide, in order. Press one to go straight to it.' },
      { target: ['#first'], title: 'Your first 15 minutes', body: 'Four steps to start: connect Search Console, submit your sitemap once, press Get my blog found, then come back the next day to see where each post stands.' },
      { target: ['#routine'], title: 'A 10 minute weekly routine', body: 'Five things to do each week, in order. Doing them every week does more than doing a lot in one day.' },
      { target: ['#sections'], title: 'Every section of the page', body: 'What each section of the SEO & Indexing page is and what it means for you. Press a title to open that section on the page.' },
      { target: ['#stages'], title: 'The stages on the board', body: 'Each stage a post can be stuck at on the board, what it means and what to do about it, in the order to work through them.' },
      { target: ['#faq'], title: 'Questions people ask', body: 'Plain answers to the worries people have, like a perfect score with no visitors. Press a question to open its answer.' },
    ],
  },

  // components/tour/tour-content (TourBody, ctaMode 'app'). The contents
  // column is hidden on small screens, and its step is left out there.
  'page:/pro-tour': {
    id: 'pro-tour-v1',
    steps: [
      { title: 'Welcome to the Pro tour', body: 'Everything Pro includes on MVP today, one part at a time, with links that open the tools as you read.' },
      { target: ['pt-toc'], title: 'In this tour', body: 'Every part of the tour. Press one to jump straight to it.' },
      { target: ['pt-promise'], title: 'Fact-grounded, every time', body: 'MVP writes only what your video or the facts back up. It never invents specs, prices or experiences you did not have.' },
      { target: ['#engine'], title: 'Each part of Pro', body: 'Each part says what the tool does and how it works. The link at its end, like Open your Library here, takes you straight to that tool.' },
      { target: ['pt-why'], title: 'Why Pro', body: 'What Pro adds up to for a review business. Manage your plan opens your billing page.' },
    ],
  },

  // ttp-preview shows once the post has a vertical video, ttp-add-video
  // until then; one of the two is lit.
  'page:/tiktok-publish/[blogPostId]': {
    id: 'tiktok-publish-post-v1',
    steps: [
      { title: 'Post to TikTok', body: "Set how this post's video appears on your TikTok account, then post it now or schedule it. Nothing goes to TikTok until you press Post to TikTok or Schedule." },
      { target: ['ttp-preview', 'ttp-add-video'], title: 'The vertical video', body: 'TikTok needs a 9:16 video, and it plays here. If the post has none yet, upload one, make one in Shop Burner, or use one you already made.' },
      { target: ['ttp-caption'], title: 'Your caption', body: "It starts as the post's title and a short line from it. Change any of it; TikTok allows up to 2200 characters." },
      { target: ['ttp-privacy'], title: 'Who can view it', body: 'The choices come live from your TikTok account, and none is picked for you. Choose one before you post.' },
      { target: ['ttp-allow'], title: 'Comments, Duets and Stitches', body: 'Each starts off. Turn on what viewers may do with this video. One turned off in your TikTok account stays off here.' },
      { target: ['ttp-commercial'], title: 'Commercial content', body: 'Turn this on if the video promotes something, then pick Your Brand, Branded Content or both. TikTok labels it Promotional content or Paid partnership.' },
      { target: ['ttp-post'], title: 'Post it, or schedule it', body: 'Sends the video to TikTok, which usually takes 1 to 3 minutes. Tick the box above to post it to Instagram as a Reel too, or schedule it for later below.' },
    ],
  },

  'page:/tiktok-publish/video/[videoId]': {
    id: 'tiktok-publish-video-v1',
    steps: [
      { title: 'Post this Short to TikTok', body: 'Post a vertical video straight to your TikTok account, with no blog post needed. Nothing goes to TikTok until you press Post to TikTok.' },
      { target: ['ttv-preview'], title: 'Your video', body: 'The vertical video that goes to TikTok. Play it to check it before you post.' },
      { target: ['ttv-caption'], title: 'Your caption', body: 'MVP writes it when the page opens, with niche hashtags and your affiliate disclaimer. Change any of it; TikTok allows up to 2200 characters.' },
      { target: ['ttv-privacy'], title: 'Who can view it', body: 'The choices come live from your TikTok account, and none is picked for you. Choose one before you post.' },
      { target: ['ttv-allow'], title: 'Comments, Duets and Stitches', body: 'Each starts off. Turn on what viewers may do with this video. One turned off in your TikTok account stays off here.' },
      { target: ['ttv-commercial'], title: 'Commercial content', body: 'Turn this on if the video promotes something, then pick Your Brand, Branded Content or both. TikTok labels it Promotional content or Paid partnership.' },
      { target: ['ttv-post'], title: 'Post to TikTok', body: 'Sends the video to TikTok, which usually takes 1 to 3 minutes. You can close the page while it works.' },
    ],
  },

  // What changed: components/labs/TrybeHome (view 'market'; its Section ids
  // and the chg- data-tour names) above components/labs/TrybeChanges (its
  // views tablist).
  'trybe:changes': {
    id: 'trybe-changes-v1',
    steps: [
      { title: 'What changed on TRYBE', body: "The week on TRYBE, from MVP's daily copy of its brand list: who is spending on Meta ads, pay moves, payout tiers, the Top 100 and what brands pay." },
      { target: ['#trybe-numbers'], title: 'TRYBE this week, in numbers', body: 'New brands, brands that left, pay changes, payout tier climbs, more Meta ads and Top 100 entries, each next to the 7 days before. The line shows 30 days.' },
      { target: ['#trybe-meta-ads'], title: 'Pouring money into Meta ads', body: "The brands with the most new Meta ads in the last 14 days, counted in Meta's Ad Library. Press a brand to see everything MVP knows about it." },
      { target: ['chg-pay'], title: 'Pay raised, cut or changed', body: 'Brands that raised, cut or changed their pay in the last 14 days. Your rate is locked on the day you join a brand.' },
      { target: ['chg-tiers'], title: 'Payout tiers and the Top 100', body: "Brands that climbed a payout tier, which shows what TRYBE says they paid creators, and brands new to TRYBE's Top 100, whose videos run as winning ads." },
      { target: ['#trybe-pay-index'], title: 'What TRYBE brands pay', body: 'Each kind of pay, how many brands use it and what is typical. A flat fee pays on approval; a percent pays only when the brand runs your video as an ad.' },
      { target: ['div[aria-label="What changed views"]'], title: 'Every change, day by day', body: 'Every change MVP saw on TRYBE, a day at a time, with your brands marked. Switch to Most active brands, or to brands Not on Discover.' },
    ],
  },
}
