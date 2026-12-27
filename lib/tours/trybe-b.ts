// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GUIDED TOURS FOR THE TRYBE TABS, PART B: Inbox, the Video Builder, Current
// edits, Edited videos, Script writer, Upload, Submissions, Earnings
// (analytics), Earnings by brand (brands), Ready to send (queue) and Sent.
// Each step lights the data-tour name it lists (lib/spotlight-tour); a step
// whose part is not on the page is left out. Queue and Sent point at names
// set in components/labs/TrybeOutreach.tsx.

import type { Tour } from '@/lib/spotlight-tour'

export const TOURS: Record<string, Tour> = {
  'trybe:inbox': {
    id: 'trybe-inbox-v1',
    steps: [
      { title: 'Your TRYBE inbox', body: 'Read and answer your brand chats on TRYBE right here. SCOUT reads them live from your TRYBE, and nothing is stored on MVP.' },
      { target: ['ibx-refresh'], title: 'Always the latest chats', body: 'The list reads again from TRYBE every two minutes while you are here. Press Refresh to read it now.' },
      { target: ['ibx-search'], title: 'Find a brand’s chat', body: 'Type a brand’s name to find its chat. MVP also looks through your older chats on TRYBE to find it.' },
      { target: ['ibx-list'], title: 'Your conversations', body: 'Your chats on TRYBE, newest first. A number beside a chat counts its unread messages. Press a chat to open it, and MVP tells TRYBE you read it.' },
      { target: ['ibx-chat'], title: 'The conversation', body: 'The chat you opened, with the brand’s page, website and brief at the top. Write your reply in the box at the bottom.' },
      { target: ['ibx-ticks'], title: 'Tick what is true', body: 'Tick the steps you have done with this brand. A suggested reply only says you did what is ticked, and the ticks are remembered for this chat.' },
      { target: ['ibx-send'], title: 'Send your reply', body: 'Send reply posts what you wrote to the chat on TRYBE, and says Sent only once it shows there. Suggest a reply, where you have it, drafts one in your voice.' },
    ],
  },

  'trybe:studio': {
    id: 'trybe-studio-v1',
    steps: [
      { title: 'The Video Builder', body: 'One path from a brand to finished videos sent to it on TRYBE. You pick the brand and product, and MVP reads the rules, writes scripts and puts your clips together.' },
      { target: ['vb-steps'], title: 'Five steps, in order', body: 'Brand, Product, Rules, Scripts, Make. A tick marks each step done, and you can go back to any step you have reached.' },
      { target: ['vb-brand'], title: 'Pick the brand', body: 'The brands you work with on TRYBE, read through SCOUT. Press one to start, and its products come next.' },
      { target: ['vb-product'], title: 'Pick the product', body: 'Pick one of the brand’s products or type it. Then choose: upload takes you filmed yourself, or have MVP write the scripts first. Each product keeps its own scripts and videos.' },
      { target: ['vb-rules'], title: 'The brand’s rules', body: 'MVP reads the brand’s brief on TRYBE, what it sent you in chat and anything you add, then writes its do’s and don’ts. Your videos are checked against them.' },
      { target: ['vb-scripts'], title: 'Scripts to film', body: 'Hooks, bodies and CTAs where any hook works with any body and CTA, plus the B-roll to film. MVP writes them, or bring yours from Script writer or a shoot sheet.' },
      { target: ['vb-make'], title: 'Make and send the videos', body: 'Tick the options and add your clips. MVP puts them together into every combination, edits each one and checks it against the rules. A video’s Send button sends it to the brand.' },
    ],
  },

  'trybe:edits': {
    id: 'trybe-edits-v1',
    steps: [
      { title: 'Current edits', body: 'What you filmed on your phone and sent to MVP, set by set, ready to make into videos here.' },
      { target: ['ced-check'], title: 'Check for new takes', body: 'Press Check again to look for anything your phone sent since this page opened.' },
      { target: ['ced-empty'], title: 'Nothing waiting yet', body: 'Takes and B-roll you film on the phone show here once they are sent. Until then, open the Video Builder to start from a brand.' },
      { target: ['ced-list'], title: 'Your sets from the phone', body: 'Each set names its brand and product, what the phone sent and whether it has a script. Make the videos opens it in the Video Builder with both already picked.' },
    ],
  },

  'trybe:edited': {
    id: 'trybe-edited-v1',
    steps: [
      { title: 'Edited videos', body: 'Every video the Video Builder made for you, by brand and product, newest first, so you can come back to it.' },
      { target: ['edv-keep'], title: 'How long videos are kept', body: 'MVP deletes finished videos after a while, and the takes they were cut from sooner. This note gives the times, so download any video you want to keep.' },
      { target: ['edv-empty'], title: 'No videos yet', body: 'Videos the Video Builder makes show up here. Open the Video Builder to make your first ones.' },
      { target: ['edv-set'], title: 'One set per brand and product', body: 'Each set lists its videos. Change or send in the Video Builder opens that set at its Make step, to change a video or send it to the brand.' },
      { target: ['edv-actions'], title: 'Watch, download or remove', body: 'Watch a video here, download it, or remove it from MVP for good. Each video also says whether it was sent and when MVP deletes it.' },
    ],
  },

  'trybe:create': {
    id: 'trybe-create-v1',
    steps: [
      { title: 'Script writer', body: 'Scripts to film for a brand you work with on TRYBE, written from its brief, its products and what its buyers say.' },
      { target: ['cr-allowance'], title: 'Your brand scripts this month', body: 'How many sets of brand scripts your plan includes each month, and how many are left. Writing a set of quick scripts uses one.' },
      { target: ['cr-brands'], title: 'Pick a brand', body: 'The brands you work with on TRYBE, A to Z. Press one to open its page with its products and what MVP has from it.' },
      { target: ['cr-product'], title: 'Pick the product', body: 'Pick the product the scripts are for, or type it. Below it, what MVP has from the brand: its brief on TRYBE, documents it sent you, and a place to add a PDF.' },
      { target: ['cr-context'], title: 'Add context, if you like', body: 'Say who or what the scripts are about beyond the product, like who is on camera or where you film. MVP ties it to the product.' },
      { target: ['cr-doors'], title: 'Ten quick scripts', body: 'Write quick scripts gives you ten different videos to film today, each with its hook, its lines and its shots. Need more? Write another set.' },
      { target: ['cr-saved'], title: 'Every script for this brand', body: 'Your sets for this brand, kept here so you can come back to them.' },
    ],
  },

  'trybe:upload': {
    id: 'trybe-upload-v1',
    steps: [
      { title: 'Upload videos to TRYBE', body: 'Send videos you already filmed to a brand on TRYBE without leaving this page. It is the same send Drop makes, so they show in Drop too.' },
      { target: ['upl-add'], title: 'Drop your videos', body: 'Drop every video you made for one brand here, or press to choose them. They start uploading straight away.' },
      { target: ['upl-pick'], title: 'Pick the brand once', body: 'Pick the brand and product these videos are for, once for all of them. Send then sends each one through SCOUT, and each says where it got to: uploading, in the brand’s review, or not sent and why.' },
    ],
  },

  'trybe:submissions': {
    id: 'trybe-submissions-v1',
    steps: [
      { title: 'Your submissions', body: 'Every video you sent to a TRYBE brand and where it stands, read from your own TRYBE through SCOUT. MVP keeps none of it.' },
      { target: ['sub-filters'], title: 'Narrow the list', body: 'Pick a time window or one brand, or search by product, brand or what the brand wrote.' },
      { target: ['section[aria-label="Submissions"] [role="group"][aria-label="Status"]'], title: 'Filter by status', body: 'See all your videos, or only the pending, revision, rejected or approved ones. Each chip says how many.' },
      { target: ['section[aria-label="Submissions"] [aria-label="Your videos"]'], title: 'Every video, one row each', body: 'Its product, its brand and the day you sent it, how long it has waited in review, and what the brand wrote when it did not approve it.' },
    ],
  },

  'trybe:analytics': {
    id: 'trybe-analytics-v1',
    steps: [
      { title: 'Your earnings and analytics', body: 'Your submissions and how your videos do as ads, the same numbers as TRYBE’s Analytics, read from your TRYBE just now. MVP keeps none of it.' },
      { target: ['ern-period'], title: 'Pick the period', body: 'See the last 7, 14 or 30 days. Read again, beside it, reads your numbers from TRYBE once more.' },
      { target: ['ern-brands'], title: 'All brands or one', body: 'Pick a brand to see only its submissions and ad numbers, or All for everything.' },
      { target: ['ern-subs'], title: 'Total submissions', body: 'Your videos approved, pending, in revision and rejected, with your approval rate. Press a status, or search, to list those videos.' },
      { target: ['ern-tiles'], title: 'How your ads do', body: 'What you earned, active ads, impressions, link clicks, hook rate, click through, watch time and ad spend. A number TRYBE did not send says so, never zero.' },
      { target: ['ern-pays'], title: 'Who actually pays you', body: 'What each brand paid you in this period, per approved video, and whether it is running your videos as ads.' },
      { target: ['ern-best'], title: 'Your top earning videos', body: 'The videos that earned most, with their hook rate, clicks and watch time, and what to change. Make more like these.' },
    ],
  },

  'trybe:brands': {
    id: 'trybe-brands-v1',
    steps: [
      { title: 'Earnings by brand', body: 'Which brands pay you on TRYBE, read from your own TRYBE through SCOUT, so you know where to put your videos.' },
      { target: ['cb-core'], title: 'Your core brands', body: 'The brands that paid you in the last 30 days and before them too, from your own TRYBE numbers, counted against your goal.' },
      { target: ['cb-goal'], title: 'Set your goal', body: 'Pick how many core brands you are aiming for. MVP remembers it in this browser.' },
      { target: ['cb-list'], title: 'Brands that pay you steadily', body: 'Each core brand with what it paid you in the last 30 days and before. Below, brands that could become core and brands that went quiet.' },
    ],
  },

  'trybe:queue': {
    id: 'trybe-queue-v1',
    steps: [
      { title: 'Ready to send', body: 'Requests to brands, written and waiting for you. Read them, edit or remove any, then send them to TRYBE.' },
      { target: ['rts-actions'], title: 'Send them all at once', body: 'Send all sends every request here through SCOUT, one at a time and spaced apart. Rewrite all writes them again from your core message as it is now.' },
      { target: ['rts-daily'], title: 'Daily messages', body: 'When daily messages are on, MVP and SCOUT find new brands that fit your niche each day you open this page, and write their requests here. Turn them on in Find brands.' },
      { target: ['rts-empty'], title: 'Nothing ready yet', body: 'Pick brands in Find brands and press Write messages. Their requests wait here for you to send.' },
      { target: ['rts-row'], title: 'One request per brand', body: 'Press the message to read or edit it. Rewrite writes it again, Remove takes it off the list, and Send now sends just this one.' },
    ],
  },

  'trybe:sent': {
    id: 'trybe-sent-v1',
    steps: [
      { title: 'Sent requests', body: 'Every request you sent to a brand, or tried to, with who replied and who said yes on TRYBE.' },
      { target: ['snt-replies'], title: 'Who replied', body: 'How many of the brands you sent to have replied, read from your TRYBE inbox. Press Check replies to read again.' },
      { target: ['snt-standing'], title: 'Where your requests stand', body: 'Accepted, pending and declined, read from your requests on TRYBE. Brands that invited you show here too.' },
      { target: ['snt-filters'], title: 'Filter the list', body: 'Show only the brands that replied, said yes, have not answered or said no. The search box under it finds one brand by name.' },
      { target: ['snt-empty'], title: 'Nothing sent yet', body: 'Requests you send from Ready to send show up here, with who replied.' },
      { target: ['snt-row'], title: 'Each brand you sent to', body: 'Whether the request went, whether the brand replied and where it stands on TRYBE. One that did not go says why. Open chat opens your chat with the brand.' },
    ],
  },
}
