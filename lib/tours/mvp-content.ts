// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GUIDED TOURS FOR THE CONTENT PAGES (lib/spotlight-tour). One per page:
// Blog posts and Social Push (/content), Articles, Buying Guides, Compare
// products (/comparison), SEO & Indexing (/seo), Ask MVP (/assistant), YouTube
// Co-Pilot, CTA Studio, On sale comments (/encore), Pinned comments
// (/first-comments) and the Week recap (/recap). Each step names a data-tour
// marker on the page; a step whose marker is not on screen (another tab, a
// list that is empty, a plan that does not show it) is left out.
//
// Not toured: /brainstorm and /analytics (both redirect to /storefront),
// /pulse and /earnings (admin only).

import type { Tour } from '@/lib/spotlight-tour'

export const TOURS: Record<string, Tour> = {
  'page:/content': {
    id: 'content-v1',
    steps: [
      { title: 'Blog posts and Social Push', body: 'Your YouTube videos become reviews on your blog, written from what you said. Then you send each post to your social accounts, now or on a schedule.' },
      { target: ['ct-sync'], title: 'Bring in your videos', body: 'Sync videos from YouTube pulls your latest uploads into this page. Any video on your channel works, even old ones.' },
      { target: ['ct-tools'], title: 'Tools and settings', body: 'Start a post from a product link or ASIN, fix categories and affiliate links, turn on Auto-pilot for one post a day, and choose where your social links point.' },
      { target: ['ct-tabs'], title: 'Three lists in one place', body: 'Video to Blog shows your synced videos, Blog to Social shows every post live on your blog, and Scheduled shows what is queued to go out.' },
      { target: ['ct-filters'], title: 'Find a video fast', body: 'Search by title, channel or description, and sort by newest, oldest, most viewed or title.' },
      { target: ['ct-video'], title: 'One card per video', body: 'Press Generate post on a card and MVP writes the review from what you said in the video, then publishes it to your blog.' },
      { target: ['ct-posts'], title: 'Everything live on your blog', body: 'Newest first. Send any post to your connected social accounts from its card, and turn on Hide shared to tuck away the ones you already sent.' },
    ],
  },

  'page:/articles': {
    id: 'articles-v1',
    steps: [
      { title: 'Write a researched article', body: 'An informational article, not a product review. MVP researches your topic on the web and writes the sections you tick, from key facts to an FAQ.' },
      { target: ['art-topic'], title: 'Start with a topic', body: 'Type the topic you want covered. Not sure? Suggest topics from my content offers ideas tied to your own reviews and niche.' },
      { target: ['art-sections'], title: 'Pick the sections', body: 'Tick what the article should include: history, key facts, stats with a table and chart, tips, myths, an FAQ and more.' },
      { target: ['art-voice'], title: 'Sound like you', body: 'With this on, the article uses your Voice Training so it reads in your voice. Turn it off to use a plain tone preset instead.' },
      { target: ['art-actions'], title: 'Preview or publish', body: 'Generate preview shows the article here first so you can check it. Generate and publish sends it straight to your blog.' },
      { target: ['art-bulk'], title: 'Many articles at once', body: 'Open Bulk generate, paste one topic per line and press Publish all. It uses your current sections, tone and length.' },
      { target: ['art-refresh'], title: 'Keep old articles current', body: 'Refresh a published article to research it again and update its facts in place.' },
    ],
  },

  'page:/buying-guides': {
    id: 'buying-guides-v1',
    steps: [
      { title: 'Buying Guides', body: 'A "best of" round-up built from products you reviewed. MVP picks or ranks them, writes the guide and publishes it to your blog.' },
      { target: ['bg-source'], title: 'Choose where products come from', body: 'Pick from my catalogue lets MVP choose from your published reviews. Pick my own lets you paste the YouTube videos yourself.' },
      { target: ['bg-mode'], title: 'Full auto or Let me see', body: 'Full auto writes and publishes straight away. Let me see shows the picks first, so you can edit their labels or drop any before it writes.' },
      { target: ['bg-topic'], title: 'Type a topic', body: 'Type what the guide is about and press Generate. MVP picks 5 to 7 of your published reviews and slots them as Best Overall, Best Budget or Best for a use.' },
      { target: ['bg-urls'], title: 'Paste your product videos', body: 'Paste 2 to 10 YouTube videos, one product per video, and press Generate guide. MVP ranks them, writes the guide and publishes it.' },
      { target: ['bg-suggest'], title: 'Topics from your library', body: 'Topics that 3 or more of your reviews share. Pressing one starts a guide on it straight away.' },
      { target: ['bg-recent'], title: 'Your recent guides', body: 'Every guide you published. View opens it, Rebuild refreshes its product links, hero image and call to action in place, and the trash button deletes it.' },
    ],
  },

  'page:/comparison': {
    id: 'comparison-v1',
    steps: [
      { title: 'Compare products', body: 'Paste the YouTube reviews of 2 to 10 products. MVP ranks them head to head, names a winner and publishes the comparison to your blog.' },
      { target: ['cmp-topic'], title: 'Give it a title', body: 'Optional. Leave it blank and MVP works out the topic from your videos.' },
      { target: ['cmp-hero'], title: 'Pick a hero image', body: 'Optional. Upload your own image, or leave it and MVP designs one for the category.' },
      { target: ['cmp-urls'], title: 'Add your product videos', body: 'One YouTube video per product, at least 2 and up to 10. Press Add another product for more rows.' },
      { target: ['cmp-generate'], title: 'Generate the comparison', body: 'MVP researches each product, ranks them, makes the images and publishes the post. It can take a minute or two.' },
    ],
  },

  'page:/seo': {
    id: 'seo-v1',
    steps: [
      { title: 'SEO and Indexing', body: 'See whether Google has your blog posts, how often people find them, and what to fix so more of them get found.' },
      { target: ['seo-tools'], title: 'Tools for every post', body: 'Shows Fix all posts, Remove prices from posts and Refresh post URLs, three fixes that run across every post on your blog.' },
      { target: ['seo-guide'], title: 'New here? Read the guide', body: 'The SEO guide explains every section of this page and every word on it in plain language, with a short weekly routine.' },
      { target: ['seo-audit'], title: 'Audit my site', body: 'One press checks your site, your posts and what Google says about each one, then gives you a short list in order. Each item says whether MVP does it or you do.' },
      { target: ['seo-all'], title: 'Every SEO tool and number', body: 'Opens the full view: every post with its score and Google status, Get my blog found, and how your posts show in AI answers.' },
    ],
  },

  'page:/assistant': {
    id: 'assistant-v1',
    steps: [
      { title: 'Ask MVP', body: 'Your product guide and affiliate coach. Ask how to do anything in MVP Affiliate, or get strategy advice for your niche.' },
      { target: ['ask-new'], title: 'Start a new chat', body: 'Opens a fresh conversation. Your earlier chats stay in the list below.' },
      { target: ['ask-memory'], title: 'What MVP remembers', body: 'See what MVP remembers about you across all chats, import notes or an export from another AI tool, or clear it.' },
      { target: ['ask-chats'], title: 'Your past chats', body: 'Press a chat to open it again, or its trash icon to delete it.' },
      { target: ['ask-thread'], title: 'The conversation', body: 'Answers appear here. On a new chat, press one of the starter questions to begin.' },
      { target: ['ask-composer'], title: 'Ask anything', body: 'Type your question and press Enter to send. Shift and Enter starts a new line.' },
    ],
  },

  'page:/co-pilot': {
    id: 'co-pilot-v1',
    steps: [
      { title: 'YouTube Co-Pilot', body: 'Titles, descriptions, tags, hashtags and thumbnails for your YouTube videos, with your product link written in. Then one press puts it all back on YouTube.' },
      { target: ['cp-connect'], title: 'Connect YouTube first', body: 'MVP needs it to find your private and unlisted drafts and to push the description, tags, hashtags and thumbnail back. You can revoke it any time.' },
      { target: ['cp-refresh'], title: 'Pull in your drafts', body: 'Upload your video to YouTube Studio as private or unlisted, then press Refresh from YouTube to bring it in here.' },
      { target: ['cp-calendar'], title: 'Your upload calendar', body: 'Your scheduled and published videos by day, read from YouTube. Press a day to see its videos.' },
      { target: ['cp-search'], title: 'Search your channel', body: 'Find any of your YouTube videos by title, whether it is a draft or already live.' },
      { target: ['cp-tabs'], title: 'Needs metadata or sent', body: 'Needs metadata holds drafts still waiting for their title, description, tags and thumbnail. Metadata sent holds the ones MVP already handled.' },
      { target: ['cp-card'], title: 'One card per video', body: 'Press Generate to write its metadata with your product link, change anything you like, then Push to YouTube puts it all on the video.' },
    ],
  },

  'page:/cta-studio': {
    id: 'cta-studio-v1',
    steps: [
      { title: 'CTA Studio', body: 'Upload a horizontal video, burn in a call to action, and publish it to YouTube.' },
      { target: ['cta-upload'], title: 'Upload your video', body: 'Press Choose a file and pick a finished horizontal video.' },
      { target: ['cta-design'], title: 'Design the call to action', body: 'Pick a ready CTA design, write your own words, or upload a PNG badge. Then drag it on the preview to place it.' },
      { target: ['cta-timing'], title: 'When it shows', body: 'Show it early, about 10 seconds in, or as an end card in the last 8 seconds. The Size slider above sets how big it is.' },
      { target: ['cta-render'], title: 'Burn it in', body: 'Render CTA burns it into the video. Skip, no CTA keeps your video exactly as uploaded.' },
      { target: ['cta-result'], title: 'Preview and publish', body: 'Watch the result, then download it or publish it to YouTube. It goes up as a private video.' },
    ],
  },

  'page:/encore': {
    id: 'encore-v1',
    steps: [
      { title: 'On sale comments', body: 'When a product you reviewed on YouTube goes on sale, MVP writes a comment for that video with your link, posts it and pins it.' },
      { target: ['enc-how'], title: 'How it works', body: 'MVP checks your products for a real sale every day, you post the comment, and when the sale ends MVP edits it so it no longer mentions a sale.' },
      { target: ['enc-status'], title: 'What MVP checked today', body: 'How many of your products MVP checked and how many are on sale right now. Check again checks the next batch.' },
      { target: ['enc-bulk'], title: 'Do several at once', body: 'Tick the products and MVP writes, posts and pins each comment in turn. It stops at the daily limit.' },
      { target: ['enc-product'], title: 'A product on sale', body: 'Shows the sale, the videos it is in, and Write the promo. The promo gives you the comment plus a Short script, a Community post and a social post.' },
      { target: ['enc-comments'], title: 'Your sale comments', body: 'Every comment you posted. MVP checks each price every few hours and, when the sale is over, edits the comment so it stays up, pinned and true.' },
    ],
  },

  'page:/first-comments': {
    id: 'first-comments-v1',
    steps: [
      { title: 'Pinned comments', body: 'Give your older YouTube videos a pinned first comment with the product link from their description, posted from your channel.' },
      { target: ['fc-counts'], title: 'Where your videos stand', body: 'How many videos are pinned, posted but not pinned, waiting to go public, or still without a comment.' },
      { target: ['fc-tools'], title: 'Find and pick videos', body: 'Search by title, show only videos without a comment, or select every video shown.' },
      { target: ['fc-post'], title: 'Post and pin', body: "MVP writes each ticked video's comment, posts it from your channel, and SCOUT pins it, one video at a time. Pinning replaces any comment you pinned yourself." },
      { target: ['fc-video'], title: 'Each video and its comment', body: 'Every row says what happened: pinned, posted but not pinned, waiting until the video is public, or not posted and why. Hide takes a video off the list.' },
    ],
  },

  'page:/recap': {
    id: 'recap-v1',
    steps: [
      { title: 'Your week recap', body: 'What went out for you last week: videos, blog posts, social posts and clicks. Everything here happened; nothing is planned or estimated.' },
      { target: ['rcp-weeks'], title: 'Look back', body: 'Earlier and Later move between weeks, up to 8 weeks back.' },
      { target: ['rcp-tiles'], title: 'The week in numbers', body: 'Your videos on YouTube and Amazon, blog posts, social posts, Passport clicks, comments and reviews updated. A question mark means MVP could not read that number.' },
      { target: ['rcp-platforms'], title: 'Where posts went', body: 'The social posts of that week, counted by platform.' },
      { target: ['rcp-list'], title: 'What was published', body: 'The videos and blog posts from that week. Open takes you to each one.' },
    ],
  },
}
