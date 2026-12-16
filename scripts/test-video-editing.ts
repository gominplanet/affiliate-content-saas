// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// VIDEO EDITING SWITCHED OFF (lib/video-editing; Seb, 2026-12-15: "turn off
// everything, even for Pro, anything that has to do with video editing ...
// Anything else, uploads and all of that other stuff, still goes"). One switch:
// every gate, page and route that starts an edit reads it, uploads and the
// videos already made stay, and no page sells editing. Since 2026-12-16 the
// team is closed out too (Seb: "dormant for everybody. Don't delete the actual
// feature itself, just make it unaccessible from the website"), and no link
// on the site leads into an editing tool.

import { readFileSync } from 'node:fs'
import { VIDEO_EDITING_OFF, videoEditingOpen, videoEditingOffBody, VIDEO_EDITING_OFF_WORDS, VIDEO_EDITING_OFF_KEPT, VIDEO_EDITING_OFF_TITLE, VIDEO_EDITING_TEAM_NOTE, VIDEO_EDITING_OFF_CODE } from '../lib/video-editing'
import { canUsePreview, hadPreview, previewOpenToPro, previewOpenToAmazon, EDITING_FEATURES, PREVIEW_FEATURES } from '../lib/labs-preview'
import { videoBuilderOpen, videoBuilderHad, lookKitOpen, builderFeatureOpen, TRYBE_PLAN_LIVE, trybeCheckoutRefusal } from '../lib/trybe-plan'

const failures: string[] = []
const check = (name: string, ok: boolean) => { if (!ok) failures.push(name) }
const read = (p: string) => readFileSync(p, 'utf8')

async function main() {
  check('the switch is off today (Seb, 2026-12-15)', VIDEO_EDITING_OFF === true)

  // ── Who may edit ──
  check('no account may start an edit while it is off, the team included', !videoEditingOpen('admin') && !videoEditingOpen('pro') && !videoEditingOpen('trial') && !videoEditingOpen('amazon') && !videoEditingOpen('creator') && !videoEditingOpen(null) && !videoEditingOpen(undefined))
  check('every editing feature is closed to everyone, the team included, whatever its Labs switch says', [...EDITING_FEATURES].every((f) => !canUsePreview(f, 'admin') && !canUsePreview(f, 'pro') && !canUsePreview(f, 'amazon') && !canUsePreview(f, 'trial') && !previewOpenToPro(f) && !previewOpenToAmazon(f)))
  check('what Pro had is remembered, so its videos stay and the switch puts it back as it was', hadPreview('review_edit', 'pro') && hadPreview('live_followup', 'pro') && hadPreview('look_kit', 'pro') && !hadPreview('dead_space', 'pro') && !hadPreview('review_edit', 'trial'))
  check('the editing list holds the tools that make or change a video', ['review_edit', 'dead_space', 'trybe_edit', 'trybe_studio', 'music_beds', 'quick_clips', 'look_kit', 'intent_edit', 'event_packs', 'sound_effects', 'set_eyes', 'picture_rules', 'long_take', 'whole_video', 'live_followup', 'video_qr'].every((f) => EDITING_FEATURES.has(f as never)))
  check('posting a clip already made, uploads, scripts and TRYBE are not editing, so they stay open', ['facebook_reels', 'shorts_mode', 'studio_upload', 'drop', 'liftoff_split', 'product_scripts', 'trybe_batch', 'trybe_outreach', 'ad_watch', 'attribution_check', 'first_comment', 'amazon_live'].every((f) => !EDITING_FEATURES.has(f as never) && PREVIEW_FEATURES.includes(f as never)))
  check('a feature that is not editing keeps its own switch', canUsePreview('drop', 'pro') && canUsePreview('studio_upload', 'pro') && canUsePreview('product_scripts', 'pro') && previewOpenToPro('facebook_reels') && canUsePreview('facebook_reels', 'amazon'))

  // ── The Video Builder and TRYBE MVP Plus ──
  check('the Video Builder: closed to everyone, while the team, Pro and TRYBE MVP Plus keep what it made', !videoBuilderOpen('admin', null) && videoBuilderHad('admin', null) && hadPreview('review_edit', 'admin') && !videoBuilderOpen('pro', null) && !videoBuilderOpen('trial', 'month') && videoBuilderHad('pro', null) && videoBuilderHad('trial', 'month') && !videoBuilderHad('trial', null))
  check('its looks and extras close with it', !lookKitOpen('pro', null) && !lookKitOpen('trial', 'year') && !lookKitOpen('admin', null) && !builderFeatureOpen('sound_effects', 'admin', null) && !builderFeatureOpen('sound_effects', 'pro', null) && !builderFeatureOpen('long_take', 'trial', 'month'))
  check('TRYBE MVP Plus is not sold while editing is off, and a member is told why', TRYBE_PLAN_LIVE === false && /not on sale while video editing is switched off/.test(trybeCheckoutRefusal({ tier: 'trial', isAdmin: false, hasLiveSubscription: false, onTrybePlan: false }) || ''))

  // ── The words ──
  const words = [VIDEO_EDITING_OFF_TITLE, VIDEO_EDITING_OFF_WORDS, VIDEO_EDITING_OFF_KEPT, VIDEO_EDITING_TEAM_NOTE, videoEditingOffBody().error].join(' ')
  check('the words: no dashes, no year, no upgrade offer', !/[–—]| - /.test(words) && !/20\d\d/.test(words) && !/upgrade|comes with|part of the Pro/i.test(words))
  check('the words promise nothing MVP does not do: no kit, no date, no "soon"', !/kit|soon|coming|will be/i.test(VIDEO_EDITING_OFF_WORDS + VIDEO_EDITING_OFF_KEPT))
  check('the words say uploads still work and every plan is covered', /every plan/.test(VIDEO_EDITING_OFF_WORDS) && /Uploads/.test(VIDEO_EDITING_OFF_WORDS))
  check('a refusal carries its own code, so a page can tell it from an upgrade', videoEditingOffBody().code === VIDEO_EDITING_OFF_CODE && videoEditingOffBody().editingOff === true)

  // ── The servers refuse a new edit ──
  const refuses: [string, RegExp][] = [
    ['app/api/review-edit/route.ts', /if \(!videoEditingOpen\(g\.tier\) && !WHILE_EDITING_OFF\.has\(action\)\) return NextResponse\.json\(videoEditingOffBody\(\), \{ status: 403 \}\)/],
    ['app/api/review-edit/drive/route.ts', /if \(!videoEditingOpen\(intg\?\.tier\)\) return \{ error: NextResponse\.json\(videoEditingOffBody\(\)/],
    ['app/api/review-edit/title/route.ts', /if \(!videoEditingOpen\(intg\?\.tier\)\) return NextResponse\.json\(videoEditingOffBody\(\)/],
    ['app/api/labs/trybe-studio/route.ts', /if \(!videoEditingOpen\(intg\?\.tier\)\) return \{ error: NextResponse\.json\(videoEditingOffBody\(\)/],
    ['app/api/music-bed/route.ts', /if \(!videoEditingOpen\(intg\?\.tier\)\) return \{ error: NextResponse\.json\(videoEditingOffBody\(\)/],
    ['app/api/live/followup/route.ts', /if \(!videoEditingOpen\(intg\?\.tier\)\) return \{ error: NextResponse\.json\(videoEditingOffBody\(\)/],
    ['app/api/youtube/shorts/plan/route.ts', /if \(!videoEditingOpen\(tier\)\) return NextResponse\.json\(videoEditingOffBody\(\)/],
    ['app/api/youtube/shorts/render/route.ts', /if \(!videoEditingOpen\(tier\)\) return NextResponse\.json\(videoEditingOffBody\(\)/],
    ['app/api/youtube/shorts/ingest/route.ts', /if \(!videoEditingOpen\(tier\)\) return NextResponse\.json\(videoEditingOffBody\(\)/],
    ['app/api/clip-factory/reframe/route.ts', /if \(!videoEditingOpen\(tier\)\) return NextResponse\.json\(videoEditingOffBody\(\)/],
    ['app/api/instagram/burn/route.ts', /if \(!videoEditingOpen\(tier\)\) return NextResponse\.json\(videoEditingOffBody\(\)/],
    ['app/api/instagram/burn/generate-sticker/route.ts', /if \(!videoEditingOpen\(tier\)\) return NextResponse\.json\(videoEditingOffBody\(\)/],
  ]
  for (const [f, re] of refuses) check(`${f} refuses a new edit while the switch is off`, re.test(read(f)))
  const RE = read('app/api/review-edit/route.ts')
  check('the review editor still lets in whoever had it, to watch, download, send and remove', /if \(!hadPreview\('review_edit', intg\?\.tier\) && !videoBuilderHad\(intg\?\.tier, trybePlan\)\)/.test(RE)
    && /const WHILE_EDITING_OFF: ReadonlySet<string> = new Set\(\['studio_sent', 'finish', 'remove', 'forget_picture', 'uploaded_before'\]\)/.test(RE)
    && /editingOff: !videoEditingOpen\(g\.tier\)/.test(RE))
  check('posting stays: the Reel, the publish kit and the Short upload ask no editing switch', ['app/api/clip-factory/facebook-reel/route.ts', 'app/api/clip-factory/publish-kit/route.ts', 'app/api/youtube/upload-short/route.ts', 'app/api/clip-factory/reel-job/route.ts'].every((f) => !/videoEditingOpen/.test(read(f))))

  // ── The pages say why, never an upgrade ──
  const C = read('components/ui/VideoEditingOff.tsx')
  check('one notice: the title, the words, what is kept, and a team line for the team', /VIDEO_EDITING_OFF_TITLE/.test(C) && /VIDEO_EDITING_OFF_WORDS/.test(C) && /VIDEO_EDITING_OFF_KEPT/.test(C) && /VIDEO_EDITING_TEAM_NOTE/.test(C) && /role="status"/.test(C))
  const REP = read('app/(dashboard)/review-editor/page.tsx')
  check('the Review Editor page: the notice and the videos already made for whoever had it, the team line for the team', /if \(tier !== null && hadPreview\('review_edit', tier\)\) return <ReviewEditor editingOff \/>/.test(REP) && /<VideoEditingOff feature="The Review Editor" team \/>/.test(REP))
  const REC = read('components/review-editor/ReviewEditor.tsx')
  check('the Review Editor itself: no look to set and nothing to add while off, its videos still listed', /export default function ReviewEditor\(\{ editingOff = false \}/.test(REC) && /\{editingOff && <VideoEditingOff feature="The Review Editor" kept \/>\}/.test(REC) && /\{!editingOff && \(<>\n\s*\{\/\* 1\. YOUR LOOK/.test(REC) && /\{\/\* 3\. YOUR VIDEOS \*\/\}/.test(REC))
  check('Dead Space, Live follow-up and CTA Studio say it is switched off', /VIDEO_EDITING_OFF \? <VideoEditingOff feature="Dead Space" \/>/.test(read('app/(dashboard)/dead-space/page.tsx')) && /hadPreview\('live_followup', tier\)\) return <div className="max-w-3xl mx-auto px-4 py-6"><VideoEditingOff feature="Live follow-up" \/><\/div>/.test(read('app/(dashboard)/live-followup/page.tsx')) && /\{VIDEO_EDITING_OFF && <div className="mb-4"><VideoEditingOff feature=\{'CTA Studio\\u2019s burned in call to action'\} \/><\/div>\}/.test(read('app/(dashboard)/cta-studio/page.tsx')) && /subtitle=\{VIDEO_EDITING_OFF \? 'Upload a horizontal video and publish it to YouTube\.'/.test(read('app/(dashboard)/cta-studio/page.tsx')))
  const CF = read('components/clip-factory/ClipFactory.tsx')
  check('Clip Factory says making is off and My clips are kept to post', /\{editingOff && <div className="mb-5"><VideoEditingOff feature="Making clips in Clip Factory" kept="Clips MVP already made stay in My clips, ready to post\." \/><\/div>\}/.test(CF))
  check('Clip Factory while off: My clips and Publish only, no Create or Enhance step', /const editingOff = !videoEditingOpen\(tier\)/.test(CF) && /const showLibrary = libraryOpen \|\| \(editingOff && stage === 'create'\)/.test(CF) && /\.filter\(\(s\) => !editingOff \|\| s\.key === 'publish'\)/.test(CF) && /\{!showLibrary && stage === 'create' && \(/.test(CF) && /setStage\(editingOff \? 'publish' : 'enhance'\)/.test(CF) && /\{!editingOff && <button onClick=\{\(\) => setStage\('enhance'\)\}/.test(CF))

  // ── TRYBE: Edited videos stays ──
  const P = read('app/(dashboard)/trybe/page.tsx')
  check('the TRYBE page: the tabs for whoever had the Video Builder, closed for building', /studio=\{videoBuilderHad\(tier, null\)\} editingOff=\{!videoEditingOpen\(tier\)\}/.test(P) && /attribution=\{previewOpenToPro\('attribution_check'\)\} editingOff=\{!videoEditingOpen\(tier\)\}/.test(P))
  const N = read('components/labs/TrybeNav.tsx')
  check('TRYBE’s menu: no Video Builder or Current edits while off, Edited videos kept', /\(studio && !editingOff \? !it\.noStudio : !it\.tabs\.includes\('studio'\) && !it\.tabs\.includes\('edits'\) && \(studio \|\| !it\.tabs\.includes\('edited'\)\)\)/.test(N))
  const O = read('components/labs/TrybeOutreach.tsx')
  check('the Video Builder and Current edits tabs say it is off; Edited videos still opens', /\? <VideoEditingOff feature="The Video Builder" kept=/.test(O) && /editingOff && <VideoEditingOff feature="Current edits"/.test(O) && /\{tab === 'edited' && \(studio \|\| paid\) && !lockedTab && \(\n\s*<TrybeEditedVideos/.test(O))
  check('nothing on TRYBE offers to make a video while off', (O.match(/onMake=\{\(studio \|\| paid\) && !editingOff \?/g) || []).length === 2 && /if \(!\(studio \|\| paid\) \|\| preview \|\| editingOff\) return/.test(O))
  check('the phone says it is off instead of offering a plan', /if \(status === 403 && d\.code === VIDEO_EDITING_OFF_CODE\) \{ setOff\(String\(d\.error \|\| ''\)\); return \}/.test(read('components/labs/TrybePhone.tsx')))

  // ── The menu and Drop ──
  const S = read('components/layout/DashboardShellV2.tsx')
  check('the menu: Clip Factory leaves it while off (Review Editor, Dead Space and Live follow-up follow their switches)', /label: 'Clip Factory', gate: hasVideoTools\(effectiveTier\) && videoEditingOpen\(effectiveTier\)/.test(S) && /label: 'Review Editor', gate: canUsePreview\('review_edit', effectiveTier\)/.test(S))
  check('Drop: no 3 clips while off, said why; every upload place stays', /if \(place === 'clips' && !videoEditingOpen\(tierNow\)\) return 'Video editing is switched off'/.test(read('components/labs/DropBoard.tsx')))

  // ── No link on the site leads into an editing tool ──
  const SI = read('lib/app-search-index.ts')
  check('search offers no Review Editor, Clip Factory or Live follow-up', ['Review Editor', 'Clip Factory', 'Live follow-up'].every((l) => new RegExp(`\\.\\.\\.\\(VIDEO_EDITING_OFF \\? \\[\\] : \\[\\{ label: '${l}'`).test(SI)))
  check('the Amazon dashboard has no Clip Factory card and promises no follow-up', /\.\.\.\(VIDEO_EDITING_OFF \? \[\] : \[\{ href: '\/clip-factory'/.test(read('components/dashboard/AmazonDashboard.tsx')) && /Prep before the show\$\{VIDEO_EDITING_OFF \? '' : ' and follow-up after it'\}/.test(read('components/dashboard/AmazonDashboard.tsx')))
  check('Start here offers no Clip Factory, Thumbnails kept', /videoTools && !VIDEO_EDITING_OFF \? \[\{ href: '\/clip-factory'/.test(read('components/dashboard/StartHere.tsx')) && /videoTools \? \[\{ href: '\/amazon\/thumbnails'/.test(read('components/dashboard/StartHere.tsx')))
  check('the tour leaves out its Clip Factory section and link', /SECTIONS\.filter\(s => !\(VIDEO_EDITING_OFF && s\.id === 'clips'\)\)/.test(read('components/tour/tour-content.tsx')) && /\{!VIDEO_EDITING_OFF && \(\n\s*<Section\n\s*id="clips"/.test(read('components/tour/tour-content.tsx')))
  check('Instagram Auto-DM sends no one to Clip Factory', /\{!VIDEO_EDITING_OFF && \(\n\s*<div data-tour="igdm-clip"/.test(read('app/(dashboard)/instagram-dm/page.tsx')))
  check('Drop names only Liftoff while off', /\{VIDEO_EDITING_OFF \? <><Link href="\/liftoff" className="underline">Liftoff<\/Link> still works on its own\.<\/>/.test(read('components/labs/DropBoard.tsx')))
  check('Edited videos offers no Review Editor to change a video', /\{!VIDEO_EDITING_OFF && <a href="\/review-editor"/.test(read('components/labs/TrybeBatchEdits.tsx')) && /\{VIDEO_EDITING_OFF \? null : hasEditor/.test(read('components/labs/TrybeStudioVideos.tsx')) && /e\.status === 'done' && !VIDEO_EDITING_OFF && \(/.test(read('components/labs/TrybeStudioVideos.tsx')))

  // ── No page sells editing ──
  const home = read('app/page.tsx')
  check('the homepage: no Review Editor or Clip Factory card, spotlight or plan line, and the hero sells no editor', /\.\.\.\(VIDEO_EDITING_OFF \? \[\] : \[\{ icon: <Wand2 size=\{19\} \/>, banner: 'review-editor'/.test(home) && /\.\.\.\(VIDEO_EDITING_OFF \? \[\] : \[\{ icon: <Scissors size=\{19\} \/>, banner: 'clip-factory'/.test(home) && (home.match(/\.\.\.\(VIDEO_EDITING_OFF \? \[\] : \[\{\n/g) || []).length === 2 && /VIDEO_EDITING_OFF \? 'Drop in your finished video and MVP turns it into'/.test(home) && /\.\.\.\(VIDEO_EDITING_OFF \? \[\] : \[`🎬 Clip Factory/.test(home))
  check('pricing, the plan table, the plan comparison and the landing pages leave Clip Factory out', /\$\{VIDEO_EDITING_OFF \? '' : `Clip Factory/.test(read('app/pricing/page.tsx')) && (read('components/landing/AdPricingTable.tsx').match(/VIDEO_EDITING_OFF \? \[\] : \[\['Clip Factory/g) || []).length === 2 && /\.\.\.\(VIDEO_EDITING_OFF \? \[\] : \[\{\n\s*label: 'Clip Factory'/.test(read('lib/plan-compare.ts')) && /VIDEO_EDITING_OFF \? 'Bulk Amazon upload and YouTube Co-Pilot'/.test(read('components/landing/AudienceSplit.tsx')))
  check('the TRYBE page promises no video making', /title: VIDEO_EDITING_OFF \? 'TRYBE on MVP Affiliate: start free'/.test(read('app/trybe-free/page.tsx')) && /VIDEO_EDITING_OFF \? 'The rest of MVP: your blog, YouTube, Deal Radar and more'/.test(read('app/trybe-free/page.tsx')))
  check('the assistant is told first that editing is off, and never to offer an upgrade for it', /\(VIDEO_EDITING_OFF \? VIDEO_EDITING_OFF_GUIDE : ''\) \+ FEATURE_GUIDE/.test(read('lib/assistant-features-doc.ts')) && /never offer an upgrade for them/.test(read('lib/assistant-features-doc.ts')))

  if (failures.length) { console.error(`video editing: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
  console.log('video editing: dormant for everyone, the team included; uploads and videos already made stay; no page sells it or links to it')
}
void main()
