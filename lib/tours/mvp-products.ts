// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GUIDED TOURS FOR THE PRODUCT, DEAL AND LINK PAGES: AMZ Finder (/amz-finder),
// Deal Radar (/deal-radar), Deals Hub (/deals), Ended Deals (/ended-deals),
// Research (/amazon/research), Art Director thumbnails (/amazon/thumbnails),
// Social designs (/amazon/social), Idea Lists (/idea-lists), Storefront Sync
// (/global-sync), Passport Links (/passport) and Amazon's EPC (/epc-library).
// Each step lights the element carrying its data-tour name (or the existing id
// named); a step whose element is not on the page is left out.
//
// Not here, on purpose: /product-finder, /epc and /on-sale only redirect, and
// /youtube-amazon is admin only (Labs).

import type { Tour } from '@/lib/spotlight-tour'

export const TOURS: Record<string, Tour> = {
  'page:/amz-finder': {
    id: 'amz-finder-v1',
    steps: [
      { title: 'Welcome to Amazon Product Research', body: 'Search the whole Amazon catalogue for products worth reviewing, save the best ones, and buy them to review or write the review.' },
      { target: ['af-for-you'], title: 'Picks for your channel', body: 'Press View to open products picked for your channel, each with the reasons it matched. Until your storefront earnings are synced, these are trending picks.' },
      { target: ['af-filters'], title: 'Search and filter', body: "Type a keyword, then narrow by category, rating, reviews, best seller rank and price. MVP picks shows only products that pass MVP's checks for buying to review." },
      { target: ['af-results'], title: 'Turn a find into content', body: 'Write review publishes a review to your blog, Save keeps a product for later, the green cart opens it on Amazon to buy, and Data shows its price history.' },
      { target: ['af-saved'], title: 'Saved for later', body: 'Your buy to review shortlist. Buy to review opens the product on Amazon, Message brand on a campaign find writes to that brand, and Remove takes it off.' },
    ],
  },

  'page:/deal-radar': {
    id: 'deal-radar-v1',
    steps: [
      { title: 'Welcome to Deal Radar', body: 'Live Amazon and Walmart deals in one place. Find a real markdown, turn it into a blog or social post with your link, and push it out while the price is still down.' },
      { target: ['dr-source'], title: 'Amazon or Walmart', body: 'Switch between live Amazon deals and Walmart price drops from your PartnerBoost account. The search and filters below are for the Amazon deals.' },
      { target: ['dr-double-wins'], title: 'Double wins', body: 'Deals on sale right now that also pay you a higher commission through Amazon Creator Connections.' },
      { target: ['dr-filters'], title: 'Search and filter deals', body: 'Search for a product, then filter by category, discount and rating. Real deals keeps only discounts confirmed by price history, and Sort puts the best opportunity, biggest discount or highest commission first.' },
      { target: ['dr-deals'], title: 'Every deal, ready to post', body: 'Each card shows the price, discount and a badge from its price history. Make blog post writes a post with your link, Quick post to socials shares it, and View on Amazon opens it.' },
      { target: ['dr-digest'], title: 'Weekly digest', body: 'Turn this on and MVP publishes a roundup of top deals in your niche to your blog about once a week. It never posts to your socials.' },
    ],
  },

  'page:/deals': {
    id: 'deals-v1',
    steps: [
      { title: 'Welcome to Deals Hub', body: 'Paste an Amazon link or ASIN and MVP writes a timely deal post with a thumbnail, the deal end date and your promo code in every button.' },
      { target: ['#deals-import'], title: 'Import your Deals Hub file', body: 'Open the deals file from the Deals Hub in your Amazon Associates account. MVP reads it on this computer and posts the deals you pick to your socials when each starts on Amazon.' },
      { target: ['dh-mode'], title: 'Full auto or Let me see', body: 'Full auto writes and publishes in one go. Let me see shows you the product and the deal first, so you can edit the details before it publishes.' },
      { target: ['dh-socials-only'], title: 'Socials only', body: 'Tick this to skip the blog post and send the deal straight to your social accounts, now or on a schedule. It uses none of your monthly generations.' },
      { target: ['dh-form'], title: 'Paste your product', body: 'Paste an Amazon link, a geni.us or amzn.to short link, or an ASIN. Add a promo code, a special promo link, the occasion and an end date if you have them.' },
      { target: ['dh-schedule'], title: 'Schedule publish', body: 'Leave this empty to publish now. For a deal that starts later, pick its start time: MVP writes the post now and your blog publishes it at that moment.' },
      { target: ['dh-recent'], title: 'Recent deals', body: 'Every deal post you made. View opens it on your blog, $ updates the price from Amazon, the circle arrow rewrites the post, and the bin deletes it from your blog too.' },
    ],
  },

  'page:/ended-deals': {
    id: 'ended-deals-v1',
    steps: [
      { title: 'Welcome to Ended Deals', body: 'Deal posts whose sale is over. Turn each one into a lasting review at the same address, so it keeps ranking and keeps earning.' },
      { target: ['ed-what-changes'], title: 'What a lasting review changes', body: 'The deal boxes say the deal has ended and keep a working price button, the sale wording comes out, and the title and intro are rewritten. The address stays the same.' },
      { target: ['ed-auto'], title: 'Automatic, or by hand', body: 'With Automatic on, every six hours MVP turns ended deals into lasting reviews and brings a deal back when the product is on sale again. Turn it off to do it yourself.' },
      { target: ['ed-actions'], title: 'Act on many at once', body: 'Make every ended deal a lasting review in one press, check prices for posts whose sale is not known yet, or refresh the list.' },
      { target: ['ed-deal-ended', 'ed-not-known-yet', 'ed-still-on-sale', 'ed-deal-brought-back', 'ed-lasting-reviews'], title: 'Your deal posts, sorted', body: 'Posts are grouped by whether the sale ended, is still on or is not known yet. Each says why, and Make it a lasting review converts one ended deal.' },
      { target: ['ed-back-on-sale'], title: 'Back on sale', body: 'Lasting reviews whose product is on sale again. Bring the deal back changes only the deal box and the intro.' },
    ],
  },

  'page:/amazon/research': {
    id: 'amazon-research-v1',
    steps: [
      { title: 'Find what to review next', body: 'Your front door to the tools that find Amazon products and brand deals worth making content about. Each card below opens one of them.' },
      { target: ['ar-amz-finder'], title: 'AMZ Research', body: 'Search the whole Amazon catalogue for trending, high commission products to review, then send them to Thumbnails.' },
      { target: ['ar-deal-radar'], title: 'Deal Radar', body: 'Live Amazon deals with price history and deal scores, so you can post a real markdown before it sells out.' },
      { target: ['ar-cc-campaigns'], title: 'CC campaigns', body: 'Amazon Creator Connections brands that pay a bounty on top of commission, ranked by payout and trust.' },
      { target: ['ar-saved-campaigns'], title: 'Saved Campaigns', body: 'The campaigns you bookmarked to act on: your shortlist of brand deals to shoot and post.' },
      { target: ['ar-scout'], title: 'SCOUT, the MVP extension', body: "SCOUT is MVP's Chrome extension. It reads your Creator Connections campaigns and syncs your storefront earnings, and this card shows whether it is connected." },
    ],
  },

  'page:/amazon/thumbnails': {
    id: 'amazon-thumbnails-v1',
    steps: [
      { title: 'Welcome to MVP Art Director', body: 'Paste an Amazon product and MVP designs a thumbnail for it, with you in it or the product only. No video needed.' },
      { target: ['at-product'], title: 'Paste a product', body: 'Paste an Amazon product link, an ASIN or a geni.us link. Paste 2 to 4 of them and the thumbnail compares them side by side.' },
      { target: ['at-who'], title: 'Who is in it', body: 'Pick With my face to star in the design, or Product only. Your faces come from Face Models, and you can pin an outfit so you look the same each time.' },
      { target: ['at-take'], title: "Your words, or MVP's", body: 'Type your own thumbnail text above, or leave it empty and say what you think of the product here. MVP writes the headline from your words and the product.' },
      { target: ['at-generate'], title: 'Generate the thumbnail', body: 'When you are ready, press Generate thumbnail. The options above it, like the headline style and your expression, are optional.' },
      { target: ['at-result'], title: 'Your thumbnail', body: 'Download it to your computer. What MVP used shows the product photo and title it worked from, and says whether the product was checked against the real photo.' },
    ],
  },

  'page:/amazon/social': {
    id: 'amazon-social-v1',
    steps: [
      { title: 'One design, three networks', body: 'Turn a product into posts for Pinterest, Instagram and Facebook. MVP designs the image, writes the caption and attaches your affiliate link.' },
      { target: ['#connections'], title: 'Your connections', body: 'Connect Pinterest, Instagram and Facebook once. Each card shows whether that account is connected, and this is how MVP posts for you.' },
      { target: ['as-queue'], title: 'Scheduled posts', body: 'What is waiting to go out, what posted and what did not, with the reason. You can still cancel a post that is waiting.' },
      { target: ['as-links'], title: 'Your affiliate links', body: 'This shows which link your posts use right now and whether it is earning. Press Set up or Change to switch on Passport Links or add your Amazon tag.' },
      { target: ['#social-composer'], title: 'Post to every network', body: 'Pick a product and the networks you want. MVP designs a post in the right shape for each network, then publishes them.' },
      { target: ['as-tabs'], title: 'One network at a time', body: 'Pick Pinterest, Instagram or Facebook to make and fine tune a post for that network alone, then post it now or schedule it.' },
      { target: ['as-saved'], title: 'Saved products', body: 'Products you saved in Research land here. Press Make post on one to load it into the composer.' },
    ],
  },

  'page:/idea-lists': {
    id: 'idea-lists-v1',
    steps: [
      { title: 'Idea Lists to Shopping Guide', body: 'Turn an Amazon idea list into a shopping guide post on your blog. MVP ranks the products, picks the best and links each one plus your full list.' },
      { target: ['il-paste'], title: 'Paste a list link', body: 'The quickest way in: paste an Amazon idea list link and press Read list. A pasted link reads about the first 20 products.' },
      { target: ['il-builder'], title: 'Build the guide', body: "MVP picks chooses the best products for a Top 10 to 20 guide. I choose lets you tick them yourself from MVP's ranking. Then create the shopping guide." },
      { target: ['il-lists'], title: 'Your idea lists', body: 'Lists synced from your Amazon storefront by SCOUT. Choose one to use every product in it, or open your storefront so SCOUT can sync your lists.' },
    ],
  },

  'page:/global-sync': {
    id: 'global-sync-v1',
    steps: [
      { title: 'Welcome to Storefront Sync', body: 'Your YouTube videos on your Amazon storefront in the countries you pick. MVP works through your catalogue in the background, and the only step that needs you is the upload.' },
      { target: ['gs-countries'], title: 'Countries you sell in', body: "Tick a country and your whole catalogue starts working towards it. Uploading needs you signed in to that country's Amazon Creator account, so Check sign-in has SCOUT confirm it." },
      { target: ['gs-coverage'], title: 'Your coverage by country', body: 'How many of your videos earn outside your home store, and for each country how many are live, uploaded, ready to upload or still being prepared, and why any cannot go.' },
      { target: ['gs-upload'], title: 'Upload what is ready', body: 'The one step that needs you. Upload them now sends the ready listings through your own Amazon Creator account, so keep SCOUT running and this tab open.' },
    ],
  },

  'page:/passport': {
    id: 'passport-v1',
    steps: [
      { title: 'Welcome to Passport Links', body: 'Passport Links send each shopper to the Amazon store in their own country, with your tag there. This page makes the links and shows where the clicks come from.' },
      { target: ['pp-power'], title: 'Passport on or off', body: "When it is on, every link MVP makes for you sends each visitor to their own country's Amazon store. When it is off, MVP uses your other link setup." },
      { target: ['pp-quick-link'], title: 'Create a Passport Link', body: "Paste any link and get a Passport Link back. An Amazon product opens in the Amazon store of each visitor's country; any other link becomes a short link with click tracking." },
      { target: ['pp-setup'], title: 'Set up your links', body: 'Press it to add your Amazon tag for each country, and to connect your own Levanta, PartnerBoost or Wayward keys if you use them.' },
      { target: ['pp-groups'], title: 'Group your links', body: 'Your links sorted into groups. Press a group to show only its clicks on this page, or press New group to make your own.' },
      { target: ['pp-links'], title: 'Your links', body: 'Every Passport Link you have. Open the list to search it, copy a link or move it into another group.' },
      { target: ['pp-stats'], title: 'Your clicks at a glance', body: 'Real clicks with bots left out, countries reached, your top country and top product. Below are clicks by day, country, Amazon store, device and source.' },
    ],
  },

  'page:/epc-library': {
    id: 'epc-library-v1',
    steps: [
      { title: "Welcome to Amazon's EPC", body: 'A library of Amazon Sponsored Products opportunities with their estimated EPC and budget, refreshed by MVP every 48 hours. Grab a link or turn one into a post.' },
      { target: ['el-intro'], title: 'How EPC works', body: 'Press How EPC works for the rules. You earn EPC only on products you accepted in your own Amazon account, and Amazon pays it only to Gold and Platinum creators.' },
      { target: ['el-search'], title: 'Search and sort', body: 'Search by product or brand, and sort by highest EPC, rating, price or what was added most recently.' },
      { target: ['el-filters'], title: 'Narrow it down', body: 'Filter by star rating or set a top price, and Clear filters puts everything back.' },
      { target: ['el-grid'], title: 'Every opportunity, ready to use', body: 'Each card shows the estimated EPC, price and budget. The link button copies your Amazon link to share offsite, and the buttons below turn it into a blog or social post.' },
    ],
  },
}
