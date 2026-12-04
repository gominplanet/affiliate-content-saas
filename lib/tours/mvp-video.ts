// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// GUIDED TOURS FOR THE DASHBOARD AND THE VIDEO PAGES: /dashboard,
// /clip-factory, /review-editor, /script, /video-scripts, /plan-video, /drop,
// /liftoff, /dead-space, /photobooth, /amazon-live and /live-followup. Each
// step lights the data-tour name (or selector) it lists on that page's own
// components, and a step whose target is not on the page is left out.
//
// Not here, on purpose: /shorts-studio and /face-training only redirect (to
// /clip-factory and /photobooth), and /launchpad is sent to /liftoff by
// next.config, so its page never shows.

import type { Tour } from '@/lib/spotlight-tour'

export const TOURS: Record<string, Tour> = {
  'page:/dashboard': {
    id: 'dashboard-v1',
    steps: [
      { title: 'Welcome to your Dashboard', body: 'Your home in MVP: what needs you today, your tools and this month at a glance. Next and Back move through it, and Skip tour closes it.' },
      { target: ['db-start'], title: 'Your two biggest jobs', body: 'The first button starts your next video in the tool your plan has. The second opens Find products to review.' },
      { target: ['db-needs'], title: 'What needs you today', body: 'Everything that needs you, most important first, marked Fix, Earn or Tidy. Press a tile to open the page that deals with it.' },
      { target: ['db-pinned'], title: 'Your pinned tools', body: 'The tools you use most, at the top every time you sign in. Press Pin on any tool below to add it here.' },
      { target: ['db-month'], title: 'This month', body: 'What you have used of each allowance this month and when it resets. All your usage opens the full list.' },
      { target: ['db-all'], title: 'Everything MVP does', body: 'Every tool you can open, grouped by job, each with one line on what it does. Press a row to open that tool.' },
    ],
  },

  'page:/clip-factory': {
    id: 'clip-factory-v1',
    steps: [
      { title: 'Welcome to Clip Factory', body: 'Make a vertical short from a video, add a shoppable call to action and the product link, then publish to Instagram, TikTok and YouTube.' },
      { target: ['cf-steps'], title: 'Three steps, in order', body: 'Create a clip, Enhance it with a call to action and product link, then Publish. The later steps open once you have a clip.' },
      { target: ['cf-library'], title: 'Every clip MVP made you', body: 'My clips lists the clips MVP already made for you. Pick one and it goes straight to Enhance.' },
      { target: ['cf-source'], title: 'Where your clip comes from', body: 'Cut one from a regular YouTube video, pick one of your YouTube Shorts, or upload your own video.' },
      { target: ['cf-link'], title: 'Paste a YouTube link', body: 'Paste a link, tick that you own the video, and press Generate Clips. MVP finds its best moments for you.' },
      { target: ['cf-videos'], title: 'Or pick one of your videos', body: 'Your synced YouTube videos. Press one to find its best moments and make a vertical clip from it.' },
    ],
  },

  'page:/review-editor': {
    id: 'review-editor-v1',
    steps: [
      { title: 'Welcome to the Review Editor', body: 'Your talking take and your B-roll in, an edited review out. MVP cuts the mistakes and dead air and puts your B-roll where you talk about it.' },
      { target: ['re-steps'], title: 'How it works', body: 'Film two takes: you talking about the product, then the product on its own. Add them, and MVP pairs each talk with its B-roll.' },
      { target: ['re-look'], title: 'Your look, set once', body: 'Every new video starts with this look. Press Edit your look to change it, then Save my look to keep it.' },
      { target: ['re-add'], title: 'Add videos', body: 'Add a batch from Google Drive or from this computer, or one video at a time. MVP edits them in the background.' },
      { target: ['re-videos'], title: 'Your videos', body: 'Each video says where it stands. When one is ready, watch it, change anything, then send it to Drop or download it.' },
    ],
  },

  'page:/script': {
    id: 'script-v1',
    steps: [
      { title: 'Video Script and Shot List', body: 'Paste a product, pick a style, and MVP writes a script in your voice with a shot list, ready to film.' },
      { target: ['sc-product'], title: 'Paste a product', body: 'An Amazon ASIN, an Amazon link, a Geniuslink or any product page link. If you already have a script for it, MVP offers to open it.' },
      { target: ['sc-style'], title: 'Pick a style', body: 'Hands-On Test for a three to six minute video, or Long-Term Review for eight to twelve minutes after weeks of use.' },
      { target: ['sc-generate'], title: 'Generate your script', body: 'You get three hooks to pick from, a scripted hook and verdict, talking points for the middle, a shot list and a vertical short cutdown.' },
      { target: ['sc-recent'], title: 'Your recent scripts', body: 'Press any script to open it again, exactly as MVP wrote it.' },
    ],
  },

  'page:/video-scripts': {
    id: 'video-scripts-v1',
    steps: [
      { title: 'Welcome to Video Scripts', body: 'Drop in any product, and MVP reads who buys it and why, then writes five short videos, scene by scene, under a minute each.' },
      { target: ['vs-product'], title: 'Start with the product', body: 'Paste a TikTok Shop or Amazon link, type the product, or add a screenshot. You can also paste a screenshot straight onto the page.' },
      { target: ['vs-write'], title: 'Write five scripts', body: 'Add notes under Anything to work in if you like, then press here. Writing takes about a minute.' },
      { target: ['vs-recent'], title: 'Your recent sets', body: 'Your last sets are kept in this browser. Press one to open it again.' },
    ],
  },

  'page:/plan-video': {
    id: 'plan-video-v1',
    steps: [
      { title: 'Welcome to Plan this video', body: 'Pick a Creator Connections campaign you joined, and MVP writes the video plan: titles, your opening line, the shots and when to film and post.' },
      { target: ['pv-plans'], title: 'Your plans', body: 'Every plan you wrote, with when to film and post. It says Made once a video for that product is on your YouTube channel.' },
      { target: ['pv-campaigns'], title: 'Campaigns waiting for a video', body: 'Your joined campaigns with no video yet, ending soonest first. Press Plan this video and MVP writes the plan.' },
    ],
  },

  'page:/drop': {
    id: 'drop-v1',
    steps: [
      { title: 'Welcome to Drop', body: 'Drop your finished videos, say once where each kind goes, and press Launch. Long videos go to YouTube, Amazon and your blog, vertical ones to the TRYBE brand you pick.' },
      { target: ['dr-setup-form', 'dr-setup'], title: 'Your setup, done once', body: 'Say where long and vertical videos go, and set your YouTube and Amazon choices. Every video you drop follows it.' },
      { target: ['dr-zone'], title: 'Drop your videos here', body: 'Drag your finished videos in or press Choose videos. Long videos are prepared while you check them: product, thumbnail, title and time.' },
      { target: ['dr-launch'], title: 'Press Launch once', body: 'MVP sends each video where it belongs. Only a TRYBE send needs this page left open.' },
      { target: ['dr-results'], title: 'Your drops', body: 'Every drop you launched, with where each video went.' },
    ],
  },

  'page:/liftoff': {
    id: 'liftoff-v1',
    steps: [
      { title: 'Welcome to Bulk Amazon upload', body: 'Up to ten videos, one press. MVP schedules YouTube, then sends each video to your US Amazon storefront and shows you where each one landed.' },
      { target: ['lo-start'], title: 'Start a batch', body: 'A batch holds the videos you set up in one sitting. You choose the CTA and thumbnail look once, then give each video its product.' },
      { target: ['lo-batches'], title: 'Your batches', body: 'Every batch you made and where it stands. Open, rename or delete one, or press New batch while another goes out.' },
      { target: ['lo-progress'], title: 'Where you are', body: 'How many steps are done and how many videos are in this batch. MVP burns your CTA and builds the thumbnails on its servers.' },
      { target: ['lo-step-now'], title: 'Your next step', body: 'The step to do next is outlined. Done steps show a green tick with your answer, and the rest wait their turn.' },
      { target: ['lo-board'], title: 'Where each video is', body: 'What is happening to each video right now, on YouTube and on your Amazon storefront.' },
    ],
  },

  'page:/dead-space': {
    id: 'dead-space-v1',
    steps: [
      { title: 'Welcome to Dead Space', body: 'Talk to the camera without stopping. MVP takes out the pauses, mistakes and every take but the last proper one, and gives you a clean video.' },
      { target: ['ds-options'], title: 'Choose the finish', body: 'Smooth cuts blend each cut, Slow zooms push in on your strongest points, and Captions go on upright videos. Turn each on or off.' },
      { target: ['ds-add'], title: 'Add your talking takes', body: 'Upload from this computer or pick from Google Drive. Google Drive is connected in the Review Editor.' },
      { target: ['ds-videos'], title: 'Your cleaned videos', body: 'Each video says where it stands. When it is done, watch or download it, and open What was cut to see every cut and why.' },
    ],
  },

  'page:/photobooth': {
    id: 'photobooth-v1',
    steps: [
      { title: 'Welcome to Face Models', body: 'Teach MVP your face once, then put the real you in thumbnails, posts and studio headshots.' },
      { target: ['booth-faces'], title: 'Your faces', body: 'Press Add a face and upload 4 to 20 clear photos of yourself. Each face is ready right away for thumbnails, posts and headshots.' },
      { target: ['booth-controls'], title: 'Make a studio headshot', body: 'Pick a look, an expression and a shape, add your own direction if you like, then press Generate headshot. Each one takes one to three minutes.' },
      { target: ['booth-shots'], title: 'Your headshots', body: 'Your headshots show here, ready to download for your profiles and socials.' },
    ],
  },

  'page:/amazon-live': {
    id: 'amazon-live-v1',
    steps: [
      { title: 'Welcome to Amazon Live Prep', body: 'Pick the products for your Amazon Live, and MVP builds the show: the order, the timings and what to say about each one from your own reviews.' },
      { target: ['al-trybe'], title: 'Go live with your samples', body: 'MVP finds which samples brands sent you on TRYBE are sold on Amazon, and lines them up as your show.' },
      { target: ['al-products'], title: 'Pick your products', body: 'Your storefront products, with filters for ones you made a video for and ones on sale today. Press a product to add it, or Suggest a lineup.' },
      { target: ['al-show'], title: 'Your show, in order', body: 'They go on in the order you pick, and the arrows change it. Set a title and length, then press Build my show for timings and a teleprompter.' },
      { target: ['al-saved'], title: 'Saved shows', body: 'Shows you built before. Press one to open it again.' },
    ],
  },

  'page:/live-followup': {
    id: 'live-followup-v1',
    steps: [
      { title: 'Welcome to Live follow-up', body: 'After an Amazon Live, MVP finds the moment you showed each product, cuts a vertical clip for each and writes a roundup post. Nothing posts from here.' },
      { target: ['#live-replay-url'], title: 'Paste the replay link', body: 'Copy your Live replay link from Amazon, the one with amazon.com/live in it, and paste it here.' },
      { target: ['#live-plan'], title: 'Pick your show plan', body: 'Choose the plan you built in Amazon Live Prep, and MVP looks for those products in that order. With no plan, it uses the replay page.' },
      { target: ['lf-read'], title: 'Read the replay', body: 'MVP reads the replay. Then transcribe it, find each product and cut a clip for each, which opens in Clip Factory as a draft.' },
      { target: ['lf-earlier'], title: 'Earlier follow-ups', body: 'Every replay you worked on. Press one to open it again.' },
    ],
  },
}
