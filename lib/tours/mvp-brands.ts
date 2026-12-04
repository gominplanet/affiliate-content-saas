// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GUIDED TOURS FOR THE BRAND, CAMPAIGN AND NETWORK PAGES: /cc-campaigns,
// /joined-campaigns, /saved-campaigns, /levanta, /partnerboost, /ltk,
// /tiktok-shop, /brand-radar, /brand-hub, /brand-inquiries, /brand,
// /brand-recap, /collaborations, /storefront, /wayward, /wayward/placement,
// /meta and /ads. Each step lights the data-tour name (or selector) it lists
// on that page's own components, and a step whose target is not on the page
// is left out.
//
// Not here, on purpose: /campaigns only redirects to /dashboard and
// /walmart-pb only redirects to /partnerboost, so neither page ever shows.

import type { Tour } from '@/lib/spotlight-tour'

export const TOURS: Record<string, Tour> = {
  'page:/cc-campaigns': {
    id: 'cc-campaigns-v1',
    steps: [
      { title: 'Welcome to CC campaigns', body: 'Every live Amazon Creator Connections campaign, with its commission, estimated pay per sale and spots left. Join the ones you want and make content for them from here.' },
      { target: ['cc-locked'], title: 'Verify your access first', body: 'Campaigns show only once MVP confirms you have the Amazon Creator Connections invite. Press Verify my CC access and SCOUT checks your own Creator Connections page.' },
      { target: ['cc-favorites'], title: 'Your favorite brands', body: 'Add the brands you always want in. MVP checks them for open campaigns, and you can accept or message every open one in a click.' },
      { target: ['cc-mode'], title: 'Browse all or Smart-Scan', body: 'Browse all lists the live campaigns MVP knows about. Smart-Scan has SCOUT sweep your Creator Connections page live and keeps only the campaigns worth your time.' },
      { target: ['cc-filters'], title: 'Search and filter', body: 'Search by brand or product, sort, and filter by commission, days left, paying brands or open spots. Joined only, Hide joined and Messaged narrow it to your own.' },
      { target: ['cc-select'], title: 'Message many brands at once', body: 'Tick the box on the cards you want, or press Top 25, 50 or 100. Then press Message in the bar that appears at the bottom.' },
      { target: ['cc-grid'], title: 'One card per campaign', body: 'Each card shows the commission, estimated pay per sale and spots left. Accept it on Amazon, make content for it, message the brand, save it, or see the product on Amazon.' },
    ],
  },

  'page:/joined-campaigns': {
    id: 'joined-campaigns-v1',
    steps: [
      { title: 'Your joined campaigns', body: 'The campaigns you joined through MVP and what came of each one. A joined campaign pays its boosted commission only on what you publish for it.' },
      { target: ['jc-summary'], title: 'Where you stand', body: 'What to do next, then how many campaigns you joined, still have to make, made, and saw close empty, with what Amazon paid on those products.' },
      { target: ['jc-filters'], title: 'Filter and sort', body: 'Show all, To make, Made, Paying or Closed. Sort by what to make next, most per sale, priciest product or ending soonest.' },
      { target: ['jc-route'], title: 'What are you making?', body: 'Pick Amazon video, Blog post or Social post to see which open campaigns still have time for it.' },
      { target: ['jc-list'], title: 'One row per product', body: 'Each row shows the commission, days left and anything you published. Press Create to make something for it, or On Amazon to open the campaign.' },
    ],
  },

  'page:/saved-campaigns': {
    id: 'saved-campaigns-v1',
    steps: [
      { title: 'Your saved campaigns', body: 'Every campaign you saved from Creator Connections or MVP x Wayward waits here. Come back to it, message the brand, or remove it for good.' },
      { target: ['sc-empty'], title: 'Nothing saved yet', body: 'Press Save on a campaign in Campaigns picked for you on your dashboard, or on the CC campaigns page, and it lands here.' },
      { target: ['sc-select'], title: 'Message many brands at once', body: 'Tick the cards you want, or press Top 25, 50, 100 or Select all. Then Message brands writes to each one in the background, one at a time.' },
      { target: ['sc-grid'], title: 'Your saved cards', body: 'Each card shows the commission, price and rating. Accept the campaign on Amazon, see the product on Amazon, contact the brand, write a blog post, or remove it.' },
    ],
  },

  'page:/levanta': {
    id: 'levanta-v1',
    steps: [
      { title: 'Welcome to MVP x Levanta', body: 'Browse the Levanta brands you partner with and turn any Amazon product into a review in your voice, with a commissionable Levanta tracking link.' },
      { target: ['ext-key'], title: 'Connect your Levanta key', body: 'Paste your Levanta Creator API key here once. It is stored encrypted, and this panel shrinks to a connected bar after.' },
      { target: ['lev-first'], title: 'Levanta links when they pay more', body: 'Turn this on and every Amazon link MVP makes checks Levanta first. When Levanta has the product for you, MVP uses your Levanta link instead.' },
      { target: ['lev-finder'], title: 'MVP Finder', body: 'One scan sweeps every brand you partner with on Levanta and keeps the products worth a review, ranked best first. Products you already made a post for are skipped.' },
      { target: ['lev-saved'], title: 'Saved for later', body: 'Products you saved from the Finder wait here. Generate a post, buy one on Amazon to review, or remove it.' },
      { target: ['lev-controls'], title: 'Browse a brand yourself', body: 'Switch between Partnered and All brands, choose to save posts as drafts or publish them live, and Refresh after you partner with new brands in Levanta.' },
      { target: ['lev-brands'], title: 'Your Levanta brands', body: 'Open a brand to see its products with commission, price and rating. Generate post writes a review with your Levanta tracking link.' },
    ],
  },

  'page:/partnerboost': {
    id: 'partnerboost-v1',
    steps: [
      { title: 'Welcome to MVP x PartnerBoost', body: 'Your Walmart, Amazon and DTC brands from PartnerBoost in one place. Find products worth promoting and turn any item into a post with a cloaked affiliate link.' },
      { target: ['ext-key'], title: 'Connect PartnerBoost', body: 'Paste your PartnerBoost channel API token here once. It is stored encrypted, and this panel shrinks to a connected bar after.' },
      { target: ['pb-finder'], title: 'MVP Finder', body: 'One scan sweeps the brands you joined on Walmart, Amazon and DTC and ranks the products worth promoting by estimated pay per sale.' },
      { target: ['pb-saved'], title: 'Saved for later', body: 'Products you saved from the Finder wait here. Generate a post, buy one to review, or remove it.' },
      { target: ['walmart-offers'], title: 'Walmart Offers', body: 'The whole Walmart catalog on PartnerBoost, not only the brands you joined, filtered by MVP rules. Press Find offers, and add a keyword to narrow it.' },
      { target: ['pb-controls'], title: 'Browse a brand yourself', body: 'Pick Walmart, Amazon or DTC just above, filter by Joined or Pending, choose draft or live, and Refresh after you join brands in PartnerBoost.' },
      { target: ['pb-brands'], title: 'Your PartnerBoost brands', body: 'Each brand shows its commission and your status. On a joined brand, open Products and press Generate post to write a review with your affiliate link.' },
    ],
  },

  'page:/ltk': {
    id: 'ltk-v1',
    steps: [
      { title: 'Welcome to MVP x LTK', body: 'Paste one of your LTK product links and MVP writes a blog post in your voice, with a Shop it on LTK button that uses your own link.' },
      { target: ['ltk-scope'], title: 'What it does, and does not', body: 'MVP never logs in to LTK or reads your shop. You bring one link at a time, and it stays exactly as you pasted it.' },
      { target: ['ltk-form'], title: 'Your link and the product', body: 'Paste your LTK link, name the product and add a few details in your own words. MVP tries to fill in the name and image from your link.' },
      { target: ['ltk-widget'], title: 'Optional: Shop the Post', body: 'Paste the Shop the Post code from your LTK dashboard and the post shows your shoppable LTK gallery instead of a plain button.' },
      { target: ['ltk-generate'], title: 'Draft or live, then generate', body: 'Leave Publish live now off to save a draft on your WordPress, or tick it to publish straight away. Then press Generate post.' },
    ],
  },

  'page:/tiktok-shop': {
    id: 'tiktok-shop-v1',
    steps: [
      { title: 'Welcome to TikTok Shop', body: 'Paste a product link from your TikTok Shop showcase and MVP reads its title, price, rating and photo. Then you can write about it, linking back to TikTok Shop.' },
      { target: ['tts-add'], title: 'Add one product at a time', body: 'In TikTok Shop, tap Share on a product, copy the link and paste it here. Say whether you bought it, the brand sent it, or you have not used it.' },
      { target: ['tts-products', 'tts-empty'], title: 'Your TikTok Shop products', body: 'Each product you add shows here with its price, rating and sales. Write a blog post, make a social post, or open it on TikTok Shop.' },
    ],
  },

  'page:/brand-radar': {
    id: 'brand-radar-v1',
    steps: [
      { title: 'Welcome to Brand Radar', body: 'Every brand you have worked with, from your Amazon storefront and TikTok, in one searchable list. You can also check any list of brands against it.' },
      { target: ['br-brands'], title: 'Brands you have worked with', body: 'Your Amazon storefront and TikTok brands, merged into one list. Search it by name; the numbers show how often each brand appears on Amazon and on TikTok.' },
      { target: ['br-check'], title: 'Check brands against your history', body: 'Paste brand names from TRYBE or any marketplace, one per line, and see which ones you already worked with and which are new to you.' },
      { target: ['br-sync'], title: 'Sync your sources', body: 'Enter your Amazon storefront handle or your TikTok handle and press Sync or Scan. The brands found fill the list above.' },
    ],
  },

  'page:/brand-hub': {
    id: 'brand-hub-v1',
    steps: [
      { title: 'Your brand history', body: 'Every brand you have talked to, in one place: inbound inquiries, pitches you sent and Amazon campaigns, on one timeline per brand.' },
      { target: ['bh-totals'], title: 'Your totals', body: 'How many brands you have, the inquiries brands sent you, the pitches you sent and your campaigns. Unread inquiries are flagged under Inbound.' },
      { target: ['bh-controls'], title: 'Search and filter', body: 'Search for a brand by name, or show only Inbound, Pitched or Campaign brands.' },
      { target: ['bh-brands', 'bh-empty'], title: 'One card per brand', body: 'Each brand shows its status and how it reached you. Open it for the full timeline, reply to an inquiry, or make a blog post or social post for a campaign.' },
    ],
  },

  'page:/brand-inquiries': {
    id: 'brand-inquiries-v1',
    steps: [
      { title: 'Your brand inquiries', body: 'Brands that write to you through the Work with brands banner on your blog land here, and you set up that banner on this page too.' },
      { target: ['bi-messages'], title: 'Messages from brands', body: 'Each message shows the brand, the contact and the date. Reply opens an email to them, and Archive clears it from the list.' },
      { target: ['bi-banner'], title: 'Your blog banner', body: 'Turn on a small Work with brands button on your blog, write the headline and pitch brands see, and add a link such as your media kit.' },
    ],
  },

  'page:/brand': {
    id: 'brand-v1',
    steps: [
      { title: 'Your Brand Profile', body: 'Who you are and how you sound. MVP reads this before it writes your reviews, so they sound like you.' },
      { target: ['bp-identity'], title: 'Brand identity', body: 'Your site name, tagline, author name and your links, from your blog to your media kit. They go into your YouTube descriptions and your pitch emails.' },
      { target: ['bp-niches'], title: 'Affiliate niches', body: 'Pick the product categories you promote. MVP uses them to bring niche comparisons, FAQs and search terms into your reviews.' },
      { target: ['#affiliate'], title: 'Link style and connections', body: 'Choose how MVP builds your affiliate links, add your Amazon Associates tag so they earn, and connect Google Search Console.' },
      { target: ['#logo'], title: 'Your logo', body: 'Upload the logo used as your site icon and in the footer of your WordPress blog. It saves as soon as it uploads.' },
      { target: ['bp-tone'], title: 'Brand tone', body: 'Tick the tones that fit you; two or three give a richer voice. They blend into how your reviews read.' },
      { target: ['bp-save'], title: 'Save your changes', body: 'Press Save changes, here or at the top, to keep what you edited. Logo and photo uploads save on their own.' },
    ],
  },

  'page:/brand-recap': {
    id: 'brand-recap-v1',
    steps: [
      { title: 'Welcome to Brand Recap', body: 'Every link you published for a Creator Connections brand, gathered into one message you can send them. MVP remembers what each brand already got.' },
      { target: ['brc-tools'], title: 'Search and find videos', body: 'Find a brand or product by name. Find my Amazon videos matches your Amazon videos to their products and adds those links to the brands below.' },
      { target: ['brc-brands', 'brc-empty'], title: 'One row per brand', body: 'Each brand shows its products, links and how many are new since your last recap. Open one to tick links and send the message on Creator Connections, copy it or email it.' },
    ],
  },

  'page:/collaborations': {
    id: 'collaborations-v1',
    steps: [
      { title: 'Welcome to Brand pitches', body: 'Name a brand and MVP researches it and writes a pitch email that sells your work. You copy it into your own email and send it.' },
      { target: ['co-profile'], title: 'Brand Outreach Profile', body: 'Your greeting, credibility, offer, links and sample address, saved once and used on every Creator Connections Message Brand draft. Open it to edit.' },
      { target: ['co-brand'], title: 'The brand and your channels', body: 'Enter the brand and the product you want to pitch, plus your channels and media kit link. MVP puts them in the email.' },
      { target: ['co-offer'], title: 'Your offer', body: 'Pick the platforms you offer, then say what you want: a free sample, a production fee, usage rights, a banner ad or live streams.' },
      { target: ['co-generate'], title: 'Track record, then generate', body: 'Add your past collaborations and best work, then press Generate pitch email. Save track record keeps these filled in for next time.' },
      { target: ['co-email'], title: 'Edit and copy', body: 'Edit the subject and body as you like, then copy each one into your email and send it to the brand.' },
      { target: ['co-history'], title: 'Past pitches', body: 'Every pitch you wrote, with its platforms and date. Copy one again, or select and delete the ones you no longer need.' },
    ],
  },

  'page:/storefront': {
    id: 'storefront-v1',
    steps: [
      { title: 'Your storefront, by the numbers', body: 'Your Amazon storefront earnings, product by product, ranked by what each one actually earns.' },
      { target: ['sf-sync'], title: 'Sync from Amazon', body: 'SCOUT reads your own Amazon earnings report in your browser and brings your sales here. The How to sync your full year note shows the steps.' },
      { target: ['sf-period'], title: 'Pick the period', body: 'Switch between year to date, monthly and weekly numbers. Each one shows only what you have synced for that period.' },
      { target: ['sf-tabs'], title: 'Performance, Optimize and Brands', body: 'Performance shows your numbers and products, Optimize shows what to fix next, and Brands lists every brand you feature and the ones you could pitch.' },
      { target: ['sf-products'], title: 'Your products this period', body: 'Every product with its earnings, trend, clicks and conversion. Sort by any of them, and tap a row for its stats and actions.' },
      { target: ['sf-next'], title: 'Turn numbers into next posts', body: 'Generate my next moves reads your numbers, open brand campaigns and niche, and suggests what to post next. Each idea has a button that opens the tool for it.' },
    ],
  },

  'page:/wayward': {
    id: 'wayward-v1',
    steps: [
      { title: 'Welcome to MVP x Wayward', body: 'Browse the Wayward Amazon Attribution catalog, filter by brand, and make an attributed Amazon link for each product, paid back to your Wayward account.' },
      { target: ['ww-connect'], title: 'Connect Wayward first', body: 'This tool needs your Wayward API key. Press Connect Wayward to add it, then come back here.' },
      { target: ['ww-placement'], title: 'Build a placement offer', body: 'Answer a few questions and MVP writes each field of a Wayward placement listing, ready for you to paste into Wayward.' },
      { target: ['ww-controls'], title: 'Search and filter', body: 'Search by keyword or ASIN, pick a brand from the list sorted by average commission, or sort this page by commission.' },
      { target: ['ww-grid'], title: 'One card per product', body: 'Get link makes your attributed Amazon link. Generate post writes a blog post, Save adds it to Saved Campaigns, Post shares it to socials, and Visit opens it on Amazon.' },
    ],
  },

  'page:/wayward/placement': {
    id: 'wayward-placement-v1',
    steps: [
      { title: 'Placement Offer Builder', body: 'Answer a few tick-box questions and MVP writes your Wayward placement listing. Wayward has no way for MVP to post it, so you copy each field into their form.' },
      { target: ['wp-how'], title: 'How a Wayward placement works', body: 'You open a placement, brands pitch you their products, and you accept the ones you like and publish. This builder writes the listing for the first step.' },
      { target: ['wp-questions'], title: 'Answer the questions', body: 'What you will make, your audience, your terms, your rate and the retailers you support. Your audience is filled in from your Brand Profile.' },
      { target: ['wp-write'], title: 'Write my placement', body: 'MVP writes the title, description and expectations, and suggests a rate if you left yours blank.' },
      { target: ['#placement-result'], title: 'Copy these into Wayward', body: 'Each field has a Copy button. Open Wayward, go to Post a placement, and paste each one into the matching step.' },
    ],
  },

  'page:/meta': {
    id: 'meta-v1',
    steps: [
      { title: 'Welcome to Meta Hub', body: 'Your Facebook Page and niche Groups, set up and posting from one place. Five steps, and each one ticks itself once it is done.' },
      { target: ['mh-rule'], title: 'Your Group holds the link', body: 'Your Page is where Reels reach new people. A Group per niche holds your Amazon links, and every Reel on your Page points to its Group post.' },
      { target: ['mh-step-1'], title: 'Step 1: your Page', body: 'Connect the one Facebook Page MVP posts your Reels on. No Page yet? MVP writes its name, bio and cover for you to create it.' },
      { target: ['mh-step-2'], title: 'Step 2: your niche Groups', body: 'A Group per niche, like Kitchen, holds the links for its products. Add a Group you already have, or let MVP write a new one for you.' },
      { target: ['mh-step-3'], title: 'Step 3: SCOUT on Facebook', body: 'SCOUT, the MVP Chrome helper, fills each Group post with the clip and the link. You press Post yourself, because Facebook lets no app do that.' },
      { target: ['mh-step-4'], title: 'Step 4: make Reels', body: 'Clip Factory, right here, makes Reels from your videos. The clip goes to your niche Group with the link, and the Reel on your Page points to it.' },
      { target: ['mh-step-5'], title: 'Step 5: share your reviews', body: 'A published review goes to the niche Group you pick with your Amazon link, and MVP then posts on your Page linking to that Group post.' },
    ],
  },

  'page:/ads': {
    id: 'ads-v1',
    steps: [
      { title: 'Ads on your blog', body: 'Everything that earns on your blog in one place: Google AdSense and your own affiliate banners. Your changes go to your site when you save.' },
      { target: ['ads-adsense'], title: 'Google AdSense', body: 'Paste your AdSense Publisher ID and save. MVP adds the verification code and ads.txt to your site, then you turn on Auto ads in AdSense.' },
      { target: ['ads-sidebar'], title: 'Sidebar banners', body: 'Affiliate banners in the right sidebar of every post. Upload an image or paste HTML from an affiliate network, and rotate them if you have several.' },
      { target: ['ads-homepage'], title: 'Homepage banner strip', body: 'Three banner slots in a row on your homepage. Upload a 16:9 image for each slot and add the address it links to.' },
      { target: ['ads-incontent'], title: 'In-content banners', body: 'Banners placed inside each blog post. Upload an image or paste HTML, and pick which paragraph each one follows.' },
      { target: ['ads-save'], title: 'Save to send it live', body: 'Press Save, here or at the top, to send your changes to your blog. Nothing changes on your site until you do.' },
    ],
  },
}
