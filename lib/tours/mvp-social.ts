// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GUIDED TOURS for the social, setup, blog tools and account pages:
// /link-in-bio, /instagram-dm, /group-queue, /connect-socials,
// /connect-youtube, /social-launch-kit, /setup, /setup/wp-doctor, /customize,
// /tools/clean-links, /tools/duplicates, /tools/fix-formatting,
// /tools/logo-check, /tools/redirects, /tools/title-audit, /community,
// /agency, /billing, /usage, /external-integrations.
//
// Left out on purpose: /facebook, /facebook-setup and /instagram-burner only
// redirect; /branding is a 404; /newsletter and /newsletter/compose show
// members a "retired" notice (only the team sees the tool).
//
// Each step points at a data-tour name on the page; a step whose part is not
// on screen (no data yet, another plan, before a scan) is left out by itself.

import type { Tour } from '@/lib/spotlight-tour'

export const TOURS: Record<string, Tour> = {
  'page:/link-in-bio': {
    id: 'link-in-bio-v1',
    steps: [
      { title: 'Your Link in Bio page', body: 'One shoppable page for your Instagram and TikTok bio, with your product picks, your brand links and a main button.' },
      { target: ['lib-claim'], title: 'Claim your link', body: 'Pick a handle once. Your page lives at /shop/ and your handle, and it stays a private draft until you publish it.' },
      { target: ['lib-public-link'], title: 'Your address and Publish', body: 'Copy puts your page address on your clipboard for your bios. Publish makes the page public; until then it stays a private draft.' },
      { target: ['lib-details'], title: 'Name, picture and theme', body: 'Set the name and avatar at the top of your page, a one line bio, a theme and an accent color. Each box saves when you click away.' },
      { target: ['lib-cta'], title: 'Main button and sponsor tabs', body: 'A big button under your name, hidden when both its boxes are blank, and advertisement tabs for sponsors with an optional badge and promo code.' },
      { target: ['lib-brand-links'], title: 'Brand links', body: 'Tap a platform to add your profile link. A green tick means MVP already has it, so one tap adds it. Or type a label and URL.' },
      { target: ['lib-products'], title: 'Your products', body: 'Import my posted products adds what you already posted, or add one by hand from any Amazon or product link. Tick a product live in your story to show it under Current deals.' },
    ],
  },

  'page:/instagram-dm': {
    id: 'instagram-dm-v1',
    steps: [
      { title: 'Instagram Auto-DM', body: 'When someone comments your keyword on an Instagram post, MVP sends them the right link by DM. Set it up here and see what happened to each comment.' },
      { target: ['igdm-status'], title: 'Is it working?', body: 'A live check of your Instagram connection: connected, allowed to manage messages and comments, and sending comments to MVP. The top line says what, if anything, is broken.' },
      { target: ['igdm-settings'], title: 'Keyword, link and message', body: 'Choose the word people comment, which posts it works on, a backup link and the DM itself. Press Save settings when you are done.' },
      { target: ['igdm-recent'], title: 'Recent comments', body: 'What happened to each comment that reached MVP, so a skipped one never looks like silence. Press Refresh to check again.' },
      { target: ['igdm-posts'], title: 'Your Instagram posts', body: 'What a keyword comment sends on each post. Own link gives one post its own keyword and link, even a post you made in the Instagram app.' },
      { target: ['igdm-clip'], title: 'A new Reel with Auto-DM', body: 'Open Clip Factory to make a Reel with its own trigger word and product link. Each one you publish shows up on this page.' },
    ],
  },

  'page:/group-queue': {
    id: 'group-queue-v1',
    steps: [
      { title: 'Group Post Queue', body: 'Put Sponsored Products or your Amazon videos into your Facebook Group in a batch. SCOUT fills each post and you press Post; MVP then posts on your Page, linking to it.' },
      { target: ['gq-pick'], title: 'Pick what to post', body: 'Switch between Sponsored Products and My Amazon videos, tick the ones you want and press Add to queue. You opt in to each product on Amazon yourself.' },
      { target: ['gq-queue'], title: 'Write it, then post it', body: 'Write each post or press Write all posts with AI. Its Post button has SCOUT fill it in your Group; you press Post there, and the item shows what happened.' },
    ],
  },

  'page:/connect-socials': {
    id: 'connect-socials-v1',
    steps: [
      { title: 'Connect your socials', body: 'Connect the social accounts MVP posts to. Connect each one once and posting works from anywhere in MVP.' },
      { target: ['cs-platforms'], title: 'One card per platform', body: 'Each platform has its own card, starting with your Facebook Page. Connect only the ones you will post to; each connect is a one time grant.' },
      { target: ['cs-routing'], title: 'Where each blog posts', body: 'You have more than one blog, so pick which account each one posts to. A blog left on your main account works as it does today.' },
      { target: ['section[aria-label="Link settings"]'], title: 'What your posts link to', body: 'For each platform, choose whether a post carries your affiliate link and which content link it adds: your blog post, your YouTube review video, or none.' },
    ],
  },

  'page:/connect-youtube': {
    id: 'connect-youtube-v1',
    steps: [
      { title: 'Connect YouTube', body: 'Connect your channel once so MVP can pull your videos and drafts and turn any of them into a blog post.' },
      { target: ['yt-connect'], title: 'Your connection', body: 'Connect YouTube signs you in with Google and finds your channel. Once connected, open YouTube Co-Pilot or disconnect from here.' },
      { target: ['yt-channels'], title: 'Your channels', body: 'The channels you connected and which one is the default. If Google sign-in cannot pick your channel, connect it here by its link instead.' },
      { target: ['yt-description'], title: 'Every YouTube description', body: "What Co-Pilot adds to the bottom of every description it writes: your link sections, your links, a custom block and MVP's own lines. Press Save to keep changes." },
    ],
  },

  'page:/social-launch-kit': {
    id: 'social-launch-kit-v1',
    steps: [
      { title: 'Social Launch Kit', body: 'Set up a Facebook Page or Group, Pinterest, X, Threads, Bluesky or LinkedIn. MVP hands you the name, bio, banner, avatar and setup steps, ready to paste.' },
      { target: ['slk-note'], title: 'Made from your Brand Profile', body: 'Every kit is written from your Brand Profile and voice. You still press create on each platform yourself, then connect the account in Connect Socials.' },
      { target: ['#kit-facebook'], title: 'Make a kit', body: "Press Generate kit on a platform's card. Your kit is saved on that card, ready to copy, with setup steps that link to the platform." },
      { target: ['#kit-facebook_group'], title: 'A Group kit per niche', body: 'The Facebook Group kit starts with a niche, such as Kitchen. Each niche keeps its own kit, so you can run a Group for each one.' },
    ],
  },

  'page:/setup': {
    id: 'setup-v1',
    steps: [
      { title: 'Blog Set Up', body: 'Connect your WordPress blog to MVP, or check on one you already connected: whether it can publish, your sites, and help when posting breaks.' },
      { target: ['setup-mode'], title: 'Pick your path', body: 'Connect a WordPress blog you already have, and your theme and posts are left alone. Or run the setup wizard on a brand new, empty WordPress install.' },
      { target: ['setup-status'], title: 'Is your blog connected?', body: 'Whether MVP can publish to your blog right now. If your WordPress details are missing, Reconnect my site puts it right.' },
      { target: ['setup-sites'], title: 'Your WordPress sites', body: 'Every blog you connected. The star sets the default site new posts go to, the pencil renames it, and the bin disconnects it without deleting posts.' },
      { target: ['setup-doctor'], title: 'Posting trouble?', body: 'Run doctor checks the connection to your site and names the plugin, firewall or CDN rule that blocks posting, with steps to fix it.' },
      { target: ['setup-brand'], title: 'Logo, bio and social links', body: 'These live in your Brand Profile, which sends them to your default WordPress site each time you save there.' },
    ],
  },

  'page:/setup/wp-doctor': {
    id: 'setup-wp-doctor-v1',
    steps: [
      { title: 'WordPress Connection Doctor', body: 'Checks everything between MVP and your WordPress site, names what blocks posting and gives you steps to fix it. It runs by itself when the page opens.' },
      { target: ['wpd-site'], title: 'Pick a site', body: 'With more than one blog connected, choose which one to check here.' },
      { target: ['wpd-key'], title: 'Posting Key', body: 'Some hosts strip the Authorization header MVP posts with. If posting fails with an auth error, paste the Posting Key from your WordPress dashboard here.' },
      { target: ['wpd-verdict'], title: 'The verdict', body: 'Whether all checks passed or some failed, for the site shown. Press Re-test after you change something on your site.' },
      { target: ['wpd-checks'], title: 'Every check', body: 'One row per check with a pass or a fail, and what your site answered when one fails.' },
      { target: ['wpd-pictures'], title: 'Pictures', body: 'Test pictures uploads one pixel to your site, fetches it back and removes it, to see whether your site takes pictures at all.' },
      { target: ['wpd-fixes'], title: 'Recommended fixes', body: 'Step by step fixes for the security plugin, CDN or firewall that blocks MVP, the most important first.' },
    ],
  },

  'page:/customize': {
    id: 'customize-v1',
    steps: [
      { title: 'Blog design', body: 'Change the parts of your WordPress blog that Brand Profile does not cover. Your logo, colors and bio stay in Brand Profile.' },
      { target: ['cz-save'], title: 'Save and push', body: 'Save & Push to Blog sends your changes to your blog. Clear Cache makes the newest changes show right away.' },
      { target: ['cz-connection-only'], title: 'Keep your own design', body: "Turn this on to use MVP's posting without changing your blog's design. Your theme's own homepage and post layout are left as they are." },
      { target: ['cz-trust'], title: 'Reviewer Trust Block', body: 'Who is behind the review, shown under the headline of every post. Set your name, a short credibility line and a photo, or turn it off.' },
      { target: ['cz-pick'], title: 'Pick of the Day', body: 'A featured post that changes every 12 or 24 hours, or stays pinned. Choose whether it shows in the sidebar, on the homepage, or both.' },
      { target: ['cz-featured'], title: 'Featured posts', body: "Choose the posts that lead your homepage: the big Editor's Pick and the Editor's Picks row. A slot left on Automatic shows your newest post." },
      { target: ['cz-analytics'], title: 'Analytics and tracking', body: 'Paste your Google Analytics 4 Measurement ID to see your blog traffic. Tag Manager is optional, for running several tags at once.' },
    ],
  },

  'page:/tools/clean-links': {
    id: 'tools-clean-links-v1',
    steps: [
      { title: 'Clean affiliate links', body: 'Removes duplicate affiliate tags that old plugins such as Lasso left in your posts. Your writing and pictures are never touched.' },
      { target: ['cl-scan'], title: 'What it fixes', body: 'It only collapses a tag repeated inside a link and never changes where the link goes. Limit it to one category, or leave the box blank to scan every published post.' },
      { target: ['cl-actions'], title: 'Preview, then apply', body: 'Preview (dry run) lists the posts with duplicate tags and changes nothing. Apply fixes then cleans those posts on your live site.' },
      { target: ['cl-results'], title: 'What was found', body: 'Each post with a duplicate tag and how many were fixed. After Apply, a tick means that post was updated.' },
    ],
  },

  'page:/tools/duplicates': {
    id: 'tools-duplicates-v1',
    steps: [
      { title: 'Duplicate posts', body: 'Find the same product reviewed twice and merge the copies. Merge keeps the best one, redirects the extras to it and moves them to WordPress Trash.' },
      { target: ['dup-categories'], title: 'Duplicate categories', body: 'Two categories with the same name split your posts. This keeps the one with the most posts, moves every post onto it and deletes the empty copy.' },
      { target: ['dup-scan'], title: 'Scan for duplicates', body: 'Checks your published posts for the same product published more than once. With several groups found, Merge all handles them together after you confirm.' },
      { target: ['dup-groups', 'dup-start'], title: 'Pick the one to keep', body: 'Each group is one product published more than once. Click a post to keep it instead, then press Merge and confirm. Trashed posts can be restored in WordPress.' },
    ],
  },

  'page:/tools/fix-formatting': {
    id: 'tools-fix-formatting-v1',
    steps: [
      { title: 'Fix broken post formatting', body: 'Repairs posts that show raw block code in the middle of the text. Your writing is never rewritten and pictures are never touched.' },
      { target: ['ff-actions'], title: 'Preview, then fix', body: 'Preview (dry run) checks your published posts and drafts and changes nothing. Fix then repairs the posts it found.' },
      { target: ['ff-results'], title: 'What was found', body: 'Each post with broken formatting and how many markers were fixed. A post still waiting to publish is marked draft or queued.' },
    ],
  },

  'page:/tools/logo-check': {
    id: 'tools-logo-check-v1',
    steps: [
      { title: 'Logo check', body: "Find pictures on your published posts that carry a store's logo, such as Amazon's, so you can replace them." },
      { target: ['logo-check'], title: 'Check your posts', body: 'Check 10 posts now or Check 25 reads their pictures. It cannot see thumbnails you uploaded to YouTube yourself, so a clean result covers your blog only.' },
      { target: ['logo-summary'], title: 'Where things stand', body: "How many posts were checked, how many are still waiting, and whether any picture has a store's logo." },
      { target: ['logo-fix'], title: 'Posts to fix', body: "Each post with a store logo in a picture. Replace the pictures makes new ones from the product's real photo; the featured image is not changed here." },
      { target: ['logo-unchecked'], title: 'Not checked', body: 'Pictures that could not be opened. Nothing is known about them either way, so they are never counted as clean.' },
    ],
  },

  'page:/tools/redirects': {
    id: 'tools-redirects-v1',
    steps: [
      { title: 'Fix 404s with redirects', body: 'Paste the Not found (404) list from Google Search Console. MVP matches each dead address to a live post, and you choose what redirects where.' },
      { target: ['rd-gsc'], title: 'Get your 404 list', body: 'Open Search Console takes you to your Page indexing report in Google Search Console. Open Not found (404) there and download its CSV.' },
      { target: ['rd-paste'], title: 'Paste or upload it', body: 'Paste the addresses or press Upload CSV, then press Match to live posts. Extra CSV columns are fine; MVP picks out the addresses.' },
      { target: ['rd-apply'], title: 'Apply your redirects', body: 'How many addresses you picked to redirect. Apply sends them to your site as 301 redirects, and each row then says Redirected.' },
      { target: ['rd-bulk'], title: 'Bulk choices', body: 'Send unmatched addresses or all of them to your homepage, reset every row to its best match, or skip them all.' },
      { target: ['rd-matches'], title: 'Each dead address', body: 'Every 404 with how strong its match is. Pick a post, the homepage, or Skip to leave it as a 404.' },
    ],
  },

  'page:/tools/title-audit': {
    id: 'tools-title-audit-v1',
    steps: [
      { title: 'Title accuracy check', body: 'Find published posts whose title names the wrong product, then fix each title without touching the rest of the post.' },
      { target: ['ta-live'], title: 'Titles on your live site', body: "Check live titles reads every title from WordPress and compares it with MVP's record, to catch a title changed on the site. Nothing changes until you choose." },
      { target: ['ta-scan'], title: 'Run the scan', body: "Run scan reads each post's title against its body and flags real mismatches. Apply all then fixes every flagged post, after you confirm." },
      { target: ['ta-results', 'ta-start'], title: 'Review each fix', body: 'Each flagged post shows why, with a suggested title you can edit. Apply this fix updates WordPress and your library; Ignore stops it being flagged again.' },
    ],
  },

  'page:/community': {
    id: 'community-v1',
    steps: [
      { title: 'Community', body: 'The MVP Affiliate Facebook Group is where members get help, share what works and hear about new features first.' },
      { target: ['com-group'], title: 'Join the Facebook Group', body: 'Join the group opens it on Facebook in a new tab. It is free to join.' },
      { target: ['com-inside'], title: 'What the group is for', body: 'Help when you are stuck, wins worth sharing, brand outreach tips, and offers shared with members.' },
      { target: ['com-rules'], title: 'House rules', body: 'Be kind, keep self promotion to wins and showcases, and do not message members without their consent.' },
    ],
  },

  'page:/agency': {
    id: 'agency-v1',
    steps: [
      { title: 'Your team', body: 'Invite VAs or contractors to work in your workspace. Each one gets their own login on your Pro subscription.' },
      { target: ['team-sharing'], title: 'What a VA can see', body: 'Your videos, posts, WordPress sites, brand voice and face library. VAs cannot reach billing, integrations setup, your brand profile editor or this page.' },
      { target: ['team-invite'], title: 'Invite someone', body: 'Enter their email, choose Member or Admin, add a note if you like, and press Send invite.' },
      { target: ['team-perms'], title: 'What this VA can do', body: 'Tick what this person may do. Publish to socials and Manage newsletter are enforced today; the others are recorded as your intent.' },
      { target: ['team-active'], title: 'Active VAs', body: 'Everyone who accepted your invite. Edit their permissions, or press the bin to revoke their access.' },
      { target: ['team-pending'], title: 'Pending invites', body: 'Invites not accepted yet, with the day each was sent. Press the bin to cancel one.' },
    ],
  },

  'page:/billing': {
    id: 'billing-v1',
    steps: [
      { title: 'Plan & Billing', body: 'See your plan and how much of it you have used, change plans, or cancel, all in one place.' },
      { target: ['bill-trybe'], title: 'Your TRYBE MVP Plus plan', body: 'What your plan includes. Cancel plan is on the card at the top of this page. Going Pro moves this same subscription to Pro, monthly with 7 days free if you never had Pro.' },
      { target: ['bill-current'], title: 'Your current plan', body: 'Your plan and how much of its allowance you have used. To cancel, use Cancel plan on the card at the top of this page (an older plan uses Manage subscription). Card and invoices opens your billing portal.' },
      { target: ['bill-plans'], title: 'Change plan', body: 'Pick a plan. If you already pay, MVP shows what the change costs before anything is charged, and nothing changes until you confirm.' },
      { target: ['bill-promo'], title: 'Promo code', body: 'Have a code? Enter it before you pick a plan and it is applied to that change.' },
    ],
  },

  'page:/usage': {
    id: 'usage-v1',
    steps: [
      { title: 'Your usage', body: 'Everything on your plan that has a limit, how much you have used and when it resets.' },
      { target: ['use-alert'], title: 'What needs attention', body: 'Whether any limit is used up or close to it. A used up limit pauses only that action until it resets; everything else keeps working.' },
      { target: ['use-month'], title: 'Your monthly limits', body: 'Each limit, what it counts, how many you have left and when it resets. Press Refresh to count again.' },
      { target: ['use-daily'], title: 'Every 24 hours', body: 'Limits shared with an outside service, counted over the last 24 hours. Each use comes back 24 hours after you made it.' },
    ],
  },

  'page:/external-integrations': {
    id: 'external-integrations-v1',
    steps: [
      { title: 'External Integrations', body: 'Connect your own API keys for affiliate networks. Each key turns on its matching Labs tool for your account, and only its last 4 digits are shown.' },
      { target: ['extint-networks'], title: 'Your networks', body: 'Levanta, PartnerBoost and Wayward each have a card saying whether it is connected and where in that network you find your key.' },
      { target: ['[data-tour="extint-networks"] > div:first-child'], title: 'Paste a key and save', body: "Paste the key and press Save. The open link goes to that network's own dashboard, and the bin removes a saved key." },
    ],
  },
}
