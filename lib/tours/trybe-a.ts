// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GUIDED TOURS FOR TRYBE'S TABS, PART A (lib/spotlight-tour): Invites,
// Deadlines, This week, Match my TikTok, Top 100, Star brands, What's working
// and Find brands. Each tour starts with a card in the middle, then lights
// the page's parts top to bottom. A part a page does not show right now (no
// invites, no matches yet, a plan without it) is left out by the tour itself.
// Find brands is drawn inside components/labs/TrybeOutreach; the rest point at
// data-tour names and aria-labels in their own components.

import type { Tour } from '@/lib/spotlight-tour'

export const TOURS: Record<string, Tour> = {
  // components/labs/TrybeInvites
  'trybe:invites': {
    id: 'trybe-invites-v1',
    steps: [
      { title: 'Brands that invited you', body: 'Every brand that invited you on TRYBE, read from your TRYBE through SCOUT. A brand that asks first is the warmest lead there is.' },
      { target: ['inv-row'], title: 'Each brand that invited you', body: "New marks a brand MVP has not shown you before. MVP's read shows what MVP knows about the brand, and Write scripts opens brand scripts for it." },
      { target: ['inv-accept', 'inv-trybe'], title: 'Accept the invite', body: "Accept answers the invite on TRYBE for you. If your SCOUT cannot do that from here, Accept on TRYBE opens the brand on TRYBE, where TRYBE's own Accept is one press." },
      { target: ['inv-words'], title: 'What the brand said', body: 'The message the brand sent with its invite, when MVP could read it. When it could not, open the brand on TRYBE to read it there.' },
      { target: ['inv-check'], title: 'Checked, and Check again', body: 'MVP reads your invites from TRYBE when this page opens and says when it checked. Check again reads them now.' },
    ],
  },

  // components/labs/TrybeDeadlines
  'trybe:deadlines': {
    id: 'trybe-deadlines-v1',
    steps: [
      { title: 'Your deadlines', body: 'Every sample video you still owe a brand, with its due date and what to do next. MVP reads them from TRYBE through SCOUT when it can.' },
      { target: ['section[aria-label="Deadlines"]'], title: 'How it stands', body: 'How many sample videos are late, due today, due in the next 3 days, this week and later. Press a number to show only those below.' },
      { target: ['section[aria-label="Sample score"]'], title: 'Your sample score', body: 'Your sample score, as TRYBE counts it when TRYBE sends it. When you owe videos, it says how high the score goes once you send them.' },
      { target: ['section[aria-label="Needs attention"]'], title: 'Needs attention', body: 'The sample videos owed soonest. Submit video takes you to Upload, and you can make it with MVP or write its scripts, or ask the brand for more time.' },
      { target: ['section[aria-label="Your samples"]'], title: 'Your samples', body: 'Every sample request and where it stands, the ones you owe first. Plan them on This week opens your week, where they are planned.' },
      { target: ['section[aria-label="The next 14 days"]'], title: 'The next 14 days', body: 'Late first, then each of the next 14 days with how many videos are due. Press a day to show only its samples below.' },
      { target: ['dl-view', 'section[aria-label="Every sample video owed"]'], title: 'Every sample video owed', body: 'Every video you owe, by date or by brand, each with its countdown and what to do next. Press I sent it once you have sent it.' },
    ],
  },

  // components/labs/TrybeWeek
  'trybe:week': {
    id: 'trybe-week-v1',
    steps: [
      { title: 'This week', body: "Your samples and what to do with them: what is due, what to film today, each sample's next step and your month." },
      { target: ['div[aria-label="Your sample score and what is due"]'], title: 'Your score and what is due', body: 'Your sample score and each sample video still to submit, soonest first, with buttons to upload it to TRYBE or ask the brand for more time.' },
      { target: ['wk-stages'], title: 'Where your samples stand', body: 'On the way, here to film, filmed to submit, and submitted this month. Press one to jump to those samples.' },
      { target: ['wk-today'], title: 'Today', body: 'What to film, submit, plan or ask for today, worked out from your samples. Choose how many samples to film a day, and open the rest of the week below.' },
      { target: ['wk-samples'], title: 'Your samples', body: 'Your TRYBE sample requests come in here by themselves. Press the button on each sample as it arrives, when you film it and when you submit it.' },
      { target: ['wk-month'], title: 'Your month', body: 'MVP counts the videos you sent this month, for all your brands and for each focus brand, against the target you set.' },
      { target: ['wk-print'], title: 'Print and download', body: 'Download your samples as a PDF, or copy or print the week. Your weekly planner PDF is here too.' },
    ],
  },

  // components/labs/TrybeSamples
  'trybe:samples': {
    id: 'trybe-samples-v1',
    steps: [
      { title: 'Samples', body: 'Tick what came in the mail, and MVP lines up what to do next with each sample. Your TRYBE sample requests come in here by themselves.' },
      { target: ['smp-counts'], title: 'Where your samples stand', body: 'On the way, here to film, filmed to upload, and sent this month.' },
      { target: ['smp-search'], title: 'Search your samples', body: 'Type a product or a brand to narrow both lists. After a search you can tick all the samples shown at once.' },
      { target: ['smp-mail'], title: 'What came in the mail?', body: 'Tick each sample that came, then press Save. A sample TRYBE says was delivered is ticked for you, and the row says so.' },
      { target: ['smp-steps'], title: 'Next steps', body: 'Each sample in order, soonest TRYBE deadline first: write the scripts, film, then Upload, which opens with the brand and product already picked.' },
    ],
  },

  // components/labs/TrybeTikTokMatch
  'trybe:filmed': {
    id: 'trybe-filmed-v1',
    steps: [
      { title: 'Match my TikTok', body: 'Find the TRYBE brands you already filmed. SCOUT reads your public TikTok videos and MVP matches them to brands on TRYBE, and nothing is posted.' },
      { target: ['tt-account'], title: 'Your TikTok account', body: 'Your profile shows here once it is scanned. Tick Check for new TikTok videos daily, and your newest videos are read and matched once a day.' },
      { target: ['tt-scan'], title: 'Scan your TikTok', body: 'Type your TikTok handle and press Scan my TikTok. SCOUT reads your videos in its own minimized window, so you can close this page while it runs.' },
      { target: ['tt-pick'], title: 'TRYBE brands you filmed', body: 'How many brands your videos matched. Pick the ones you have not asked yet and press Write requests to write each one from your core message.' },
      { target: ['tt-card'], title: 'Each match, and how MVP knows', body: 'Each brand says how sure the match is and why: a TikTok Shop tag, an @tag, or a name in your caption. Request partnership, save the videos to upload to TRYBE, or write scripts.' },
    ],
  },

  // components/labs/TrybeTopBoard
  'trybe:top100': {
    id: 'trybe-top100-v1',
    steps: [
      { title: 'The Top 100 board', body: "TRYBE's Top 100, saved by MVP every day: which brands are rising, which are worth contacting this week, and every brand ranked over the saved days." },
      { target: ['top-tiles'], title: 'Three numbers to start', body: 'Rising brands that fit you and you have not asked, brands new to the board this week, and the brands you asked that are in it today.' },
      { target: ['top-worth'], title: 'Worth contacting this week', body: 'Rising in the Top 100, a fit for you and not asked yet, each with why in one line. Write a message, write scripts, or open it on TRYBE.' },
      { target: ['top-race'], title: 'The race', body: 'Points for every saved day in the Top 100: #1 earns 100, #100 earns 1. Slide through the saved days to watch the race change.' },
      { target: ['top-movers'], title: "This week's movers", body: 'The biggest climbers, the biggest drops and the brands new to the Top 100 this week.' },
      { target: ['top-filters'], title: 'The leaderboard', body: 'Every brand in the Top 100 on a saved day, ranked by score. Filter it by how a brand pays, or show only brands you have not asked.' },
    ],
  },

  // components/labs/TrybeStarBrands
  'trybe:stars': {
    id: 'trybe-stars-v1',
    steps: [
      { title: 'Star brands', body: 'All of TRYBE, not just your niche: brands creators rate highly, ranked by how many Meta ads they run for each creator who has worked with them.' },
      { target: ['star-filters'], title: 'Set the rating', body: 'Only brands rated this many stars or more on TRYBE are listed. Lower it to see more brands, or press Refresh.' },
      { target: ['star-counts'], title: 'How much is counted', body: "How many brands have their Meta ads counted so far; the rest are listed after. Count the next ones has SCOUT read them from Meta's Ad Library." },
      { target: ['star-write'], title: 'Write requests', body: 'Tick the brands you want and press Write requests. MVP writes each one a request from your core message into Ready to send, and it leaves this list.' },
      { target: ['star-row'], title: 'Each brand, ranked', body: "Its Meta ads per creator, its rating, and links to it on TRYBE, its website and its ads in Meta's Ad Library. The star keeps it on your Starred list." },
    ],
  },

  // components/labs/TrybeWorking (the ads and the hook library are its own
  // sections, components/labs/TrybeAdsGallery and TrybeHookLibrary)
  'trybe:working': {
    id: 'trybe-working-v1',
    steps: [
      { title: "What's working", body: "What TRYBE's Top 100 videos have in common right now: how they open, how long they run and who made them, plus the ads TRYBE brands run on Meta." },
      { target: ['work-bar'], title: 'Jump around, or pick a category', body: 'Jump to any part of this page, or pick a category to narrow the whole tab to brands in it.' },
      { target: ['work-glance'], title: 'The Top 100 at a glance', body: 'The most common way the top videos open, their typical length, the brands new to the Top 100, and how many brands are in it.' },
      { target: ['#ww-hooks'], title: 'How the top videos open', body: 'The first line of the Top 100 videos, sorted into kinds. Press a kind to see examples of it, and watch any example right here.' },
      { target: ['#ww-creators'], title: 'Top creators', body: 'The creators with the most videos in the Top 100 right now, their best place, the brands they film for, and their videos to watch.' },
      { target: ['#ww-ads'], title: 'Longest running Meta ads', body: 'The ads TRYBE brands run on Facebook and Instagram, longest running first. A brand keeps paying for an ad that sells.' },
      { target: ['#ww-library'], title: 'Hook library', body: 'Every opening line MVP wrote down from the Top 100. Search it by word, brand or category, and copy any line you like.' },
    ],
  },

  // Find brands, drawn inline in components/labs/TrybeOutreach (tab 'find').
  // find-search, find-setup, find-actions and find-view are data-tour names
  // on its elements; the filters are the column (#trybe-filters) or the
  // toolbar in components/labs/TrybeFinderControls.
  'trybe:find': {
    id: 'trybe-find-v1',
    steps: [
      { title: 'Find brands', body: 'Search every brand on TRYBE for the ones that fit your channel, then ask the ones you like to work with you, in your own words.' },
      { target: ['find-search', '#trybe-kw', 'input[aria-label="Search brands by keyword"]'], title: 'Search what you review', body: 'Type a product or topic you make videos about and press Search. A keyword finds brands by what they sell, on TRYBE and on their own website.' },
      { target: ['section[aria-label="Daily brands"]'], title: 'New brands every day', body: 'Save a search here and turn it on: each day you open TRYBE in MVP, it takes new brands from that search, writes each one your message and puts them in Ready to send.' },
      { target: ['find-setup', '#trybe-core-message'], title: 'Your message and intro video', body: 'Every request to a brand is your message, in your own words, with your intro video when you add one. Edit message and Add intro video change them any time.' },
      { target: ['#trybe-filters', '[aria-label="Find and sort brands"]', '[aria-label="Sort brands"]'], title: 'Filter and sort', body: 'Narrow the brands by pay, by what they sell and more, and choose how they are sorted.' },
      { target: ['find-actions'], title: 'Pick brands and write', body: 'Tick the brands you want, then press Write messages: MVP writes each one a message from your core message, into Ready to send. My top 100 finds brands new to you.' },
      { target: ['find-view', 'div[aria-label="Show brands as"]'], title: 'See the brands your way', body: "Press a brand's name to see everything MVP knows about it. Show the list as a Table, as Cards, or one brand at a time in For you." },
    ],
  },
}
