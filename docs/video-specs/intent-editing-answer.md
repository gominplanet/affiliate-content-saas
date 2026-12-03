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

1. **Done 2026-12-03 (Labs, admin):** `lib/intent-run.ts`. It runs once per video at assembly, 8 at a time, none started after two minutes, and is kept per video. Titles go below the chin, paired labels above the head, and tape tags at the top left, moved in so none runs off the frame. Captions drop to 0.8 under a low title. The video card shows the story with the sound off. **Wire the director into the Video Builder, with what can be drawn today** (Labs first; Story by default since step 2). It runs once per video, where each video is put together from its clips (`startAssembling`), because a beat runs from hook to body to CTA.
   - **Input:** the joined words and cuts, the rule sheet, the facts, and the last videos' devices.
   - **Output:** one model call. MVP drops any device it cannot draw, then runs the checks (section 12), then places the titles. A low title pushes the captions down, the end cue pushes them up, and nothing leaves the 4:5 box.
   - **Shown:** the story with the sound off, on the video card before and after the render.
   - **On failure:** if the call fails or every moment is stopped by the checks, the video is made as today and says so.
2. **Done 2026-12-03 (Labs, admin): the five treatments in the spec's order.**
   1. **The grade split:** black and white until the turning word (from the first BEFORE word when the before does not open the video), the colour back over 0.1 s ending on the word (204: within 0.02 s of the shipped frame 386). Drawn by the video server in its look pass, under the titles (`edit-filters.js` `cleanMoves`, `monoFilter`).
   2. **The strike pair:** `kit.js` `strike`, one title that waits for its turning word (`turn`), its fix under it in Permanent Marker. Not done: a solid plate behind it over busy texture.
   3. **List tags and the progress bar:** plus chapter strips (Movira v1, the creator's pick) and, from step 6, the checklist. One list device per video is a check; the list ends before the CTA.
   4. **The question card and its answer:** `kit.js` `bubble`, no username, avatar or like count; it holds until its answer lands in the same spot, and an answer before the question is finished is stopped.
   5. **The counter:** `kit.js` `counter`, rolling digits with the unit under them; a number not said within 4 s of it is stopped.
   - The director plans once at full strength. **Clean, Story or Bold** (Story by default, since Seb asked for more titles; the spec said Clean) and the member's own edits are applied after, with no new call.
3. **Done 2026-12-03: the face map for talking heads** (`lib/face-map.ts`): one look per talking clip at stills every half second (24 spread over a longer clip), boxes only, kept on the clip. Each title moves to the nearest spot covering neither the face nor the product held up; what cannot be kept clear is said. K55's strike moves under the chin to 0.665 (shipped 0.67). Video server: `/frames`.
4. **Done 2026-12-03: punch zooms on turning words and punchlines,** 8 %, up over 0.1 s, peaking on the word, toward the face, at least 4 s apart (Bold). They stack on the clips' slow push-ins, which are still made per clip before the director runs.
5. **Not built: cuts on pointer words, and inserts on named things.** The clips are made, with their own B-roll, before a video is put together and read for intent; the assembler joins clips and cannot cut B-roll in at a word yet. Without B-roll, a pointer gets a title and a punch on its word.
6. **Done 2026-12-03, the rest that fits a talking head:** the stamp (`ink`), the checklist, chapter strips, the lower third (the product's name as said), the boarding pass (a place said around it), the gift tag (only where the face map shows it clears the face), confetti (once, on a payoff, Bold). **Left out on purpose:** the stopwatch (MVP cuts dead air, so the video's clock would understate the real setup time) and callouts (they need to know where the part is, which only B-roll shows).
7. **Done 2026-12-03: the member review on each video's card** (section 5 below): Clean, Story or Bold; the beat map over the transcript; every moment with its time, level and words to change, a title made a stamp or restyled, or taken out (a pair goes whole); the read with the sound off as it will be, before anything is made; save, or save and make it again from the kept plan. Every change is logged per creator, and a change seen on three different videos becomes a rule the director reads. Each video gets a stills sheet after the render, one frame 0.7 s into each title. Not done: the stills before the render for these videos, and the beat map run on the script before filming.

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
  - the hook title is on screen by 0.5 s, or from the first word when speech starts later (a stop; a late one inside the first sentence is pulled to the first word by `pullHook`);
  - a two-part title never turns while its first half's own words are still being said (a stop);
  - the structural device is not the last video's;
  - a list device ends before the CTA;
  - inserts start or end near a cut.
- **Checked where titles are placed (step 1 and step 3):** faces, the product held up to camera, titles and captions touching, the 4:5 box, and titles above y 0.5 ending inside their B-roll.
- **`soundOffRead(plan, words)`:** the titles in order, the strike's first half marked as crossed out.

## 4. The test: 204, K55 and Movira M01

The test was rerun on the exact files the local session sent (`examples/`): the words on the final cut and the shipped `edit.json`. Each shipped edit is turned into a director plan, frame by frame. Strikes turn on their fixed clock, 0.47 s after they appear, as they were drawn.

The model call has not run on them: it needs step 1's wiring and Seb's go-ahead to spend a call. What ran is the word-cue pass and every check.

**The decision on hook timing** (the local session, 2026-12-03), now in the spec and in the checks:

- The hook title is on screen from 0.1 s, or from the first word when speech starts later. Never later than 0.5 s.
- A two-part title's turn (the cross, the reveal, the AFTER) waits for its turning word. It never lands while the first half's own words are still being said.
- MVP keeps a strike's turn as the word index of its second half. A late hook inside the first sentence is pulled to the first word automatically (`pullHook`).

**204**
- **Found:** the turn on "Since," at 12.954 s. Shipped: the colour came back at 12.87 s (frame 386) and AFTER went up at 12.97 s (frame 389).
- **Found:** the call to action on "Don't sleep on this" (38.83 s).
- **Checks:** what was shipped passes every one. The sound-off read is BEFORE, then AFTER.
- **Missed:** the "under a minute" stopwatch, because there is no time-claim cue yet.

**K55** (scored against the rule)
- **Found:** the turn on "So" at 3.167 s, where HE NEEDS THIS belongs. Also the belief on "tells", the claim on "covered" and the number on "seven". The call to action starts on the second "For" (22.61 s), where the KINGSLOOT.COM pill went.
- **The fixed render passes every check** (2026-12-03, now in `examples/k55-edit.json`). Its strike is up from frame 1 to 195, with `turn` 3.137 s, so it crosses out on "So" and HE NEEDS THIS lands on "year".
- **The first render is kept in the test as a case that must be stopped,** and it is, twice:
  - its hook title starts at 1.4 s, on "tells";
  - HE NEEDS THIS shows by 1.9 s, while "don't" is still being said at 2.1 s.
- **`pullHook`:** it moves that late hook to the first word by itself. The early turn is still stopped, as it should be.
- **MVP's two-part title** (`twoPartTitle`) builds the same strike from the director's plan: up at 0.03 s and turning on "So", giving a turn of 3.137 s. That is the value the local kit's fixed K55 uses. A strike, a tease and its twist, and BEFORE and AFTER all get their turn this way, from the turning word's index.
- **One more finding:** COVERED FOR LIFE repeats the words said at that moment, so section 12's "title text isn't the caption at the same moment" flags it, as a warning. Svaha's IT TWIRLS became 3/4 CIRCLE SKIRT for the same reason. Whether a claim with terms is an exception is the local session's call.

**Movira M01** (one words file for both cuts)
- **Found:** the count of five. Each ordinal lands within 0.05 s of where both cuts put their tag or chapter (frames 294, 735, 1043, 1434, 1770).
- **Found:** the call to action on "The link is below" (82.92 s).
- **Found:** "I used to dread the end of the day. Now I forget I'm even wearing them" as a before and after. v1-clean put its lower third, "All-day comfort", there; v2 put nothing.
- **Old against new:** the word cues find three of the five pairs by their words: "My old socks squeezed", "The old ones were a fight" and "Old socks feel stiff and scratchy". The other two need the model: "those bands that dig in" has no "old", and "These come off by midday. And these stay on all day" uses "these" for both sides.
- **Checks:** v1-clean (the creator's pick) and v2 both pass every one. Their hook titles are up at 0.27 s, and every v2 strike turns in the same breath as its fix.

**Run it again:** `npx tsx scripts/test-intent-director.ts`.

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
