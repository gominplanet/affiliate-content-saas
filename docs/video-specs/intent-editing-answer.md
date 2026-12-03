# Editing with intent: MVP's answer to section 14

Written 2026-12-03 in answer to `intent-editing-prompt.md`. Specs 1 and 2 (`video-production-prompt.txt`, `look-kit-prompt.pdf`) are filed in the same folder.

The director's contract is code: `lib/intent-director.ts`, tested by `scripts/test-intent-director.ts`. It is not wired into a render yet; that is step 1 below.

## 1. What MVP already has, and what is missing

| Need (section 2) | In MVP today | Missing |
|---|---|---|
| Word times on the final cut | Yes. One Whisper transcript per recording (fal), cleaned (`cleanWords`, `tidyWordTimes`), mapped onto the cut by the kept segments (`outputWords`). A video made from clips joins its clips' words, each moved by the length of the clips before it (`lib/studio-clips joinWords`). Captions already ride on these times. | No second Whisper pass on the tightened sound, and no scan for dropped words (`th-dropscan.py`). |
| The cut list | Yes. Each clip's kept segments, the joins inside it (`outputJoins`), and where clip meets clip. | Nothing. |
| A face map | Only for B-roll. The shot catalog's vision pass gives face, subject and logo boxes per moment (`lib/shot-catalog`). | No face map for talking-head takes. Plan: one vision call on a sheet of frames every 0.5 s per take, giving boxes only, never who anyone is. MVP's server has no face detector, and a vision sheet costs one call. |
| The brand's rule sheet | Yes (`StudioSheet`): never-say words, approved claims, no prices, no percent off, the disclaimer, spellings, must-say and must-show with timings. | "Free" is not its own flag yet; it is caught as a never-say word. |
| Product facts | The brief, the chat, its links and added notes. Since today, MVP also asks the creator when it knows nothing about the product, and keeps the answer. | Numbers from the label are not read on their own. |
| The B-roll catalog | Yes: roles, usable ranges, shake, packaging claims, boxes. Voiceover B-roll is already matched to what is said, line by line. | Talking-head inserts are placed by plan, not on the named word. |
| The batch history | Partly. A set rotates its look (title style, caption style, grade) video by video (`mixFor`, `kitK`). | No record of each video's structural device. |

**What the renderer draws today** (`public/look-kit/kit.js`, the same file for stills and renders):

- **Titles:** any number of timed titles, each with its own x, y, rotation, size and colour, in 7 styles: slam, highlight, marker, typewriter, tape, sticker, reveal.
- **Captions:** 4 styles (pop, wordbox, karaoke, boxed), at a set height. They move up only while the end cue shows (`capY`).
- **The end cue:** 4 variants (pill, chevrons, ring, arrow).
- **Fine print.**
- **Label strips,** used today to cover other brands' logos.
- **A progress bar** with named marks.
- **On the video server:** 9 whole-video grades, punch zooms on a timer, split screens with labels, B-roll inserts, smooth cuts, and the music bed.

**What a Video Builder video uses of that today:** one hook title, captions, the end cue and fine print (`lib/look-kit kitPlan`). Nothing in the body, and nothing keeps titles and captions apart. That is what Seb saw.

**Drawable today without new drawing code:**

- Several titles through the video.
- Paired labels in the same spot, such as BEFORE and AFTER, or THE OLD WAY and NOW.
- Numbered list tags, drawn as a tape title in a fixed corner (1 OF 5).
- The progress bar.
- Captions moved down under a low title.

**Not drawable yet:**

- **On the page renderer:** the strike pair, the counter with rolling digits, the question bubble, stamps and ink, the ticking checklist, the stopwatch, callouts with a line, the boarding pass, the gift tag, the lower third, confetti.
- **On the video server:** a grade that changes on a word (black and white until "Since"), and a punch zoom anchored on a word instead of a timer.

## 2. Build order

1. **Wire the director into the Video Builder, with what can be drawn today** (Labs first, Clean by default). It runs once per video, where each video is put together from its clips (`startAssembling`), because a beat runs from hook to body to CTA.
   - **Input:** the joined words and cuts, the rule sheet, the facts, and the last videos' devices.
   - **Output:** one model call. MVP drops any device it cannot draw, then runs the checks (section 12), then places the titles. A low title pushes the captions down, the end cue pushes them up, and nothing leaves the 4:5 box.
   - **Shown:** the story with the sound off, on the video card before and after the render.
   - **On failure:** if the call fails or every moment is stopped by the checks, the video is made as today and says so.
2. **The five treatments in the spec's order:**
   1. **The grade split:** black and white until the turning word, on the video server, under the paired labels that are drawable today.
   2. **The strike pair:** new code in `kit.js`. It goes solid over busy texture, and a two-line strike sits at y 0.37 or lower.
   3. **List tags and the progress bar:** both drawable today. The new work is the rules: one list device per video, and the bar ends before the CTA.
   4. **The question bubble and its answer:** new code in `kit.js`. No username, no avatar, no like count, and it comes off before the cut to the product.
   5. **The counter:** new code in `kit.js`, rolling digits with the unit under them.
3. **The face map for talking heads,** so placement moves titles off the face (section 6).
4. **Punch zooms on turning words and punchlines** instead of on a timer. The zooms exist; their anchor changes.
5. **Cuts on pointer words, and inserts on named things** for members with B-roll. Each insert starts or ends on a cut, and is never a near match.
6. **The rest:** stamps and ink, the checklist, the stopwatch, callouts, passes, the gift tag, the lower third, confetti.
7. **The member review screen** (section 5 below). A first version can ship with step 1.

## 3. The director, adapted to MVP

All of it is in `lib/intent-director.ts`.

- **`spotBeats(words)`:** the word-cue pass from section 3's table. It is free and instant, finds before and after, old against new, counts with their ordinals, questions, beliefs to turn, twists, pointers, numbers and claims with terms, and goes to the model as hints. If the model call fails, it is the fallback.
- **`intentSystem(devices)`:** section 11's prompt. Three changes from the spec's version:
  - it is offered only the devices MVP can draw;
  - every moment is anchored by word index;
  - it is told never to use the structural device of the last video.
- **`INTENT_TOOL`:** the JSON shape from section 11 as a forced tool answer, so quotes in the words can never break it, as with MVP's scripts writer. Moments carry `pair` and `pairRole` (first or second), so pairs can be checked.
- **`intentInput(...)`:** the words as `index:word@seconds`, the cuts, the rules, the facts, the hints, the B-roll and the last devices.
- **`readIntent(raw)`:** cleans the answer. Unknown roles, types and devices are replaced, times are clamped, and dashes are removed from title text.
- **`checkIntent(plan, ctx)`:** the checks in section 12 that need no render. Each one is said in plain words, as a stop or a warning:
  - each anchor exists and fires on the intended word;
  - no device MVP cannot draw;
  - every pair is complete, its second half comes after its first, in the same style;
  - no title repeats the words said at that moment (strikes and the hook title are exempt, as in K55 and Movira);
  - every title is inside the brand's rules: never-say words, prices, percent off, "free";
  - the dose is 3 to 5 moments per 30 seconds, a pair counted once;
  - there is a title on the hook;
  - the structural device is not the last video's;
  - a list device ends before the CTA;
  - inserts start or end near a cut.
- **Checked where titles are placed (step 1 and step 3):** faces, the product held up to camera, titles and captions touching, the 4:5 box, and titles above y 0.5 ending inside their B-roll.
- **`soundOffRead(plan, words)`:** the titles in order, the strike's first half marked as crossed out.

## 4. The test: 204, K55 and Movira M01

**What ran.** I don't have the `words.json` and `edit.json` files, so:

- the words are the transcripts quoted in section 10, timed evenly, with 204's "Since" put at 13.0 s;
- Movira's transcript is rebuilt from the lines quoted in sections 4.2 and 10.3;
- the shipped plans are each example's "Shown", encoded as director plans.

The model call itself has not run on them yet: it needs step 1's wiring and Seb's say-so to spend a call. What ran is the word-cue pass and every check.

**What the word-cue pass found, against what was shipped:**

- **204.**
  - **Found:** the before and after, turning on "Since" at 13.0 s, exactly as shipped (the grade split and the BEFORE and AFTER labels).
  - **Also found:** the question in the CTA, "You got a trip coming up?". Shipped showed nothing there, which is right: it is the CTA, not an open question. The model is told to leave such a line alone.
  - **Missed:** the timed setup claim, "under a minute", shipped as a stopwatch. The cue list has no time-claim cue yet.
  - **Out of scope:** the app recordings over the features, which are inserts.
- **K55.**
  - **Found:** the belief to turn on "tells", where the shipped strike starts. The claim with terms on "covered", where the shipped highlight and fine print start. The number on "seven", shipped as 7+ DAYS.
  - **Also found:** a before and after ("Every December" then "this year") and a twist ("So this year"). Both are the same moment as the belief, seen through other cues. Choosing one of them is the model's job; Michelle's edit chose the strike.
  - **Missed:** the named parts (mesh, straps, handle, wheels). They were shipped as B-roll inserts, which the cue pass does not plan.
  - **Flagged by the checks:** the shipped strike starts on word 4, "tells", so the check warns that there is no title on the first words. The spec says the hook title is on screen from 0.1 s. Either the check should allow a hook title on the first sentence, or the shipped edit is the exception. Worth deciding.
- **Movira M01.**
  - **Found:** the count of five, with all five ordinals (First, Second, Third, Fourth, fifth), where the 1 OF 5 to 5 OF 5 tags were shipped. Six old-against-new pairs: the five shipped strikes plus the opening line ("my old compression socks ... These are the Movira"). That one is the setup, which was rightly not struck. The deal's numbers, of which "four" was shipped as 4 / PAIRS.
  - **Missed:** the hook's condition, "if your legs swell by evening". It is not a beat type; the hook title covers it.
  - **Flagged by the checks:** "get 2 completely free" says "free". A brand whose rules ban it would stop that title.
- **All three shipped plans pass every check.** No stops. The only warning is K55's late hook title. A plan with a broken pair, a banned word, a price, a percent off, "free", a repeated caption, an undrawable device or too many moments is stopped or warned.

**With the real files:** upload them and the test is rerun on the exact word times, with the shipped `edit.json` turned into director plans, so the comparison is exact rather than from quotes.

## 5. How members review and change it

On each Video Builder video, before the render is spent and again after:

- **The story with the sound off:** the titles in order, as one line. This is the first thing shown.
- **The beat map:** coloured spans over the transcript (before and after, list, question, number), each with its treatment as a chip. Each chip can be kept, swapped for another device, edited, or removed.
- **The checks:** stops in red, which block the render; warnings in amber.
- **The stills sheet:** one frame 0.7 s into each treatment. MVP already makes stills before the render and checks them, up to three looks.
- **Intensity:**
  - **Clean** (the default): the structural device and the hook.
  - **Story:** adds the pairs and numbers.
  - **Bold:** adds stickers, punches and confetti.
- **Learning from edits:** every change a member makes is kept. When the same change comes back, it becomes one of the member's rules. MVP already turns "Not good enough? Say why" into rules read by every later check.
- **Before filming:** the beat map runs on the script, and the B-roll list it implies joins the shoot sheet the phone already films from.
