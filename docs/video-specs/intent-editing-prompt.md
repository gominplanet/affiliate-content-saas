<!-- Spec 3 of 3 from the local Claude session on Seb's Mac (2026-12-03), kept word for word. Specs 1 and 2: video-production-prompt.txt and look-kit-prompt.pdf in this folder. MVP's answer: intent-editing-answer.md. Patched 2026-12-03 with the local session's updates to 4.12, 6, 10.2 (twice: the slip, then its fix) and 12. The look-kit text copy has its 4.2.8 strike turn patch; the PDF is the original. -->

# EDITING WITH INTENT: VISUALS THAT FOLLOW WHAT'S SAID, FOR MVP AFFILIATE

You are working in MVP Affiliate (this repo). This file is the third in a set. Read the first two before this one:
- **video-production-prompt.txt** is how our brand videos get made, stage by stage.
- **look-kit-prompt.txt** catalogs every flourish: what each title, accent, caption style and grade looks like, how it moves, its settings, and the layout rules.

This one teaches the judgement between them: **reading what the person says, and choosing which visual goes where, and why.**

Today MVP does the mechanical pass well. It cuts silences, adds small punch-in zooms and writes captions. What it doesn't do yet is the editorial pass. When someone on camera says "before, I used to do this, and now I do that", an editor shows a before and an after. When they say "three things", the editor counts them on screen. When they ask a question, the editor shows the question and then the answer. That's what Claude does for Seb and Michelle's TRYBE videos. I want MVP to do it for every member.

The reference is the local folder /Users/sebastiengomezveyron/gominplanet-shorts (read freely, change nothing). Each edit folder holds words.json (what was said, word by word, with times) and edit.json (what was shown, frame by frame: shots, titles, accents, captions, end cue). Together they make about a thousand real "said → shown" pairs. The ones quoted below come from these folders:
- edits/2026-11-22-204-before-and-after-users-cut (Seb, talking head, his own cut: BEFORE in black and white, then AFTER in colour)
- edits/2026-11-22-202-the-old-system and 203-three-things-* (Seb's STEP 1/2/3 stamps; Michelle's numbered list)
- kingsloot/edits/2026-12-02-k49 … k55 and their generator kingsloot/edits/genplans-k49-k55.py (Michelle's talking heads: every insert and title is placed by a spoken word)
- chefpreserve/edits/genplans-c09-c13.py (Michelle's talking heads with sealing B-roll)
- movira/edits/2026-11-24-m01-v1-clean, -v2-then-vs-now, -v3-bold (three looks on one creator cut; genplans-m01.py)
- nocrap/edits/genplans-users-cuts.py (the same three-look approach on four creator cuts)
- Kerablend/edits/2026-11-28-kb02-visible-scalp-before-after (a split-screen before and after)
- Hydroh/edits/2026-11-28-h02 … h04, svahausa/edits/2026-12-01-sv04, sv05, dslabs, vera, purewild (lists, myths, numbers, tests)
- mvp-affiliate/intent-stills/: ten stills from the renders, one per treatment (section 10 lists them).


## 1. THE IDEA

Captions repeat the words. Intent graphics show the **shape** of what's being said. That means the turn from before to after, the count of a list, a question and its answer, the number that matters, and the thing being named.

**The sound-off test.** Mute the video and read only the titles, in order. They should tell the story on their own. Three real examples:
- 204 (Seb): BEFORE → AFTER. The before half plays in black and white, and the colour comes back on "Since".
- K55 (Michelle): I DON'T NEED ANYTHING, crossed out, then HE NEEDS THIS → COVERED FOR LIFE → 7+ DAYS → KINGSLOOT.COM.
- Movira M01 v2: IF YOUR LEGS SWELL BY EVENING... → 1 OF 5 → SQUEEZES crossed out, then "gentle, ankle up" → 2 OF 5 → A FIGHT crossed out, then "glides right up" → … → 5 OF 5 → OFF BY MIDDAY crossed out, then "on all day" → 4 PAIRS.

**Three questions for every sentence:**
- What is this sentence doing? It might open, set up a problem, turn, prove, list, ask, answer, or ask the viewer to act.
- What would a viewer with the sound off need to see to get it?
- Does the picture already show it? If the product is in her hand, point at it or leave it alone. Don't cover it with a title.

**Restraint.** Movira's and No Crap In It's creators each got three versions of the same cut: clean, story and bold. Both chose the clean one. Intent means the right device at the moment that matters, not more devices. A video gets one structural device (section 7) and a handful of moments, not a graphic on every sentence.


## 2. WHERE IT FITS IN MVP'S PIPELINE

Today: transcript → silence cut → punch-ins → captions → render.

With intent: transcript → tight cut → **words re-timed on the cut** → **A. beat map** → **B. treatments** → **C. picture plan (inserts)** → **D. placement** → **E. checks** → stills → render.

What the intent pass needs as input:
- **Word times on the final cut, not on the raw take.** Times shift after the silence cut. We run whisper again on the tightened sound (scripts/th-tighten.py). Chunked whisper drops words, so we also scan for gaps (scripts/th-dropscan.py) and listen to them.
- **The cut list.** Graphics and inserts hide jump cuts or ride on them.
- **A face map:** where the face is in each shot (a box per sampled frame). We read it from still sheets. MVP should use face detection on frames sampled every 0.5 s.
- **The brand's rule sheet:** allowed and banned claims, sale words, "free", prices, the fine print text (video-production-prompt.txt 2.2). Graphics obey it exactly as the voice does.
- **Product facts:** names spelled the brand's way, and numbers from the label or brief.
- **The B-roll catalog,** if the member uploaded B-roll: what each clip shows and its usable range.
- **The batch history:** which devices and styles the member's last few videos used, so neighbours differ.

A bonus that comes almost free: the beat map can be made from the **script**, before anything is filmed. Then it doubles as a B-roll shot list. "Line 4 names the wheels: film the wheels close-up." Our shoot cards do this.


## 3. STEP A: THE BEAT MAP

Split the transcript into sentences. Give each sentence its job in the arc. Where it has one, give it a beat type, the anchor words that trigger it, and those words' times.

The arc of a 25-60 s ad: **HOOK** (0-3 s) → **SETUP / PROBLEM** → **TURN** → **PROOF / FEATURES** → **OFFER + CTA**. Most beats below sit inside one of these.

| Beat | How to spot it in the words | What the viewer needs to see |
|---|---|---|
| before → after (time) | "before", "I used to", "for years", "back when", "every December", "used to mean" … then "now", "since", "these days", "not anymore", "this year", "then I found" | two states, and the moment it turns |
| old → new (thing) | "my old X", "regular", "other", "most X" … then "these", "this one", "Movira Bamboo" | the old thing's flaw crossed out, the new one's fix |
| myth → truth | "I thought", "I called it", "everyone says", "you'd think", "it's not X, it's Y", "you don't need X, you need Y", "a lot of X are just…" | the wrong belief struck out, the right one written in |
| list / count | a number + a plural noun ("three things", "five differences", "four tests"), then ordinals ("one", "first", "second", "and fifth") | how many, and where we are in the list |
| steps | "step one", "first you", "then", "and that's it", "done", "under a minute" | numbered steps, and a real clock if time is claimed |
| question / objection | a question said or quoted: "what if…", "why not just…", "isn't it just…", "somebody asked me…", "do you…?" | the question, then the answer within the next lines |
| number / spec | digits, %, stars, reviews, days, mm, ppm, pounds, "x pairs" | the number big, with its unit |
| named thing | a feature, part, ingredient, flavour, place, person or product name | the thing itself on screen, labelled |
| pointer | "this", "look at this", "watch", "here", "see that?" | the product, on that word |
| demo | "watch", "look", "right on camera", "see how it…" | the action, full screen, uncut |
| twist / reveal / punchline | "turns out", "so this year", "but", "here's the thing", "guess what", a line written to land a laugh | a tease first, the answer on the turning word |
| verdict / proof | "passed", "approved", "made the list", "four for four", "she ate it" | a stamp or tally, only for what's shown or honestly said |
| journey / places | two or more places or legs in a row | a route, a pass, or a bar of places |
| recipient / gift | "for my mom who…", "for the guy who…", "under the tree" | who it's for |
| offer + CTA | the deal, the guarantee, "link below", "tap…" | the action words, plus the fine print when terms apply |
| claim with terms | guarantee, coverage, return window, health wording | fine print from that word to the end |

A sentence can carry two beats ("Three things I check…" is a list and a hook). Most sentences carry none. They just get captions, and that's fine.


## 4. STEP B: FROM BEAT TO TREATMENT (REAL EXAMPLES)

Device names refer to the look kit (look-kit-prompt.txt section 4). Each example is **said → shown**, from a real render.

### 4.1 Before → after (the case Seb asked about)

The options, from strongest to lightest:
- **Grade split.** The before half plays in black and white (or sepia), and colour comes back exactly on the turning word.
  - 204 (Seb): "Before, I dropped our suitcase at the counter…" plays in black and white under a big BEFORE. On "Since, it's a totally different trip for me", the colour returns and AFTER lands in the same spot. Stills 01 and 02.
  - BRYN B03 (voiceover): "For years, I cooked our veggies in a pan on the grill… They just tasted like the kitchen" plays in black and white. Colour returns on "Now they go in this BRYN basket instead."
- **Paired labels.** BEFORE and AFTER (or THE OLD WAY and NOW) in the same style and position. The second one reads as the answer to the first.
  - 202 (Seb): STEP 1, STEP 2 and STEP 3 stamps over his old system, then THE OLD WAY on "That was the whole system", then NOW on "Now it's a NOBL Air Tracker in the suitcase".
- **Split screen,** only when the same subject was filmed the same way both times.
  - Kerablend KB02: "The difference shows up instantly, right on camera" shows the before shot (img-0829) over the after shot (img-0830), from the same overhead angle, labelled BEFORE and AFTER. A three-mark bar runs over the demo: BEFORE · ONE APPLICATION · AFTER. Still 07.
- **Strike-through:** the old state is written, crossed out, and the new state is written under it. Use it when the change fits in two or three words.
  - DS01: "Squeaky clean used to mean dried out. Not anymore." → DRIED OUT, struck, then JUST CLEAN.

Rules:
- The turn happens on the turning word ("Since", "Now", "Not anymore"), not at a sentence boundary nearby.
- Both halves use the same position and style. Change only the state.
- A video gets one before/after device, not a grade split plus a strike plus a split screen.
- A split screen shows a real before and a real after of the same subject, filmed the same way. Never stage one, and never imply a result the brand's rules forbid. A supplement gets no before/after of a body or skin. Kerablend's is a cosmetic cover-up applied on camera, so the demo is the after.

### 4.2 Old → new, myth → truth: the strike pair

Each pair is the old thing's flaw in one or two words, struck out, then the speaker's own fix, shortened. Stills 03, 05 and 06.
- Movira v2, five times over a creator's sock comparison:
  - "My old socks squeezed everywhere… gentle, graduated compression" → SQUEEZES / gentle, ankle up
  - "a fight every morning… These just glide right up" → A FIGHT / glides right up
  - "stiff and scratchy… soft and breathable bamboo" → SCRATCHY / soft bamboo
  - "bands that dig in… no red marks" → DIGS IN / no red marks
  - "These come off by midday. And these stay on all day." → OFF BY MIDDAY / on all day
- K55: "My husband tells me I don't need anything. So this year he's getting something he'll use every trip." → I DON'T NEED ANYTHING / HE NEEDS THIS.
- PureWild P01: "I don't just want more years with her. I want more good ones." → MORE YEARS / MORE GOOD ONES.
- Vera V01: "A lot of 'copper' bracelets are just plated." → "COPPER" / PLATED.
- Hydroh H04, a wrong-way/right-way list: "Mistake one: swallowing it…" → SWALLOW IT / DROP IT IN WATER; then DRINK IT EARLY / WAIT FOR THE FIZZ; then LET IT SIT / DRINK IT RIGHT AWAY.
- NOBL 480, when the speaker literally says it: "cross out pray and add Tracker" → PRAY / TRACKER.

Rules:
- Strike sparingly. On Taste T7 the user preferred a plain tease and twist: "I'M RETURNING THESE..." typed first, then "GOING BACK FOR MORE" at the twist, with no strike-through. If the line is a setup and a punchline rather than a wrong word worth crossing out, use two titles.
- The struck word must be readable. A thin strike over busy texture (BRYN's basket mesh) couldn't be read. Over texture, use a solid style.
- A two-line strike at y 0.3 clips at the top of the 4:5 box. Use 0.37 or lower.

### 4.3 Lists and counts

- **Announce the count** on the line that says it:
  - DS03 "Three things I check on every shampoo bottle now" → counter 3 / THINGS I CHECK.
  - H04 "Three ways people waste a hydrogen tablet" → slam 3 WAYS TO WASTE IT.
- **Mark each item** as its ordinal is said, in the same style and spot every time:
  - Movira "First and the biggest, the compression" → a 1 OF 5 label tag at the top left (x 0.2, y 0.27), then 2 OF 5 and so on. Still 04.
  - Movira v1 used numbered chapter strips instead: 1 COMPRESSION, 2 GLIDES ON, 3 BAMBOO, 4 TOP BAND, 5 ALL DAY.
  - 203 (Michelle): big 1, 2 and 3 on "One:", "Two:", "And three".
- **Or a progress bar** with every item named up front, filling as each is reached:
  - Svaha SV05: TWIRL / POCKETS / MOVE / CLOSE-UP.
  - Nutra NH04: THE LABEL / MADE WHERE / TESTED.
  - Hydroh H03: 1 · HOW MUCH HYDROGEN / 2 · WHO TESTED IT / …
- **Close the list with a tally** when there's a verdict: SV05 "Four for four" → counter 4/4 TESTS PASSED.
- **A list of examples without ordinals** gets one stamp per item as it's said: 205 "sunglasses on a ferry, a charger in a hotel room, his jacket…" → SUNGLASSES, CHARGER, JACKET. With B-roll, each example gets its own matching shot.
- **A checklist** ticks items off one by one: K54 "His list" ticks Shell, Wheels, Handle and Zippers as she names them. Chef Preserve C06 ticks the five people on her gift list.

Rules:
- One list device per video: a bar, numbered tags or chapter strips, not two of them.
- The number on screen matches the words: "five differences" means five marks.
- The bar ends before the CTA, or it runs across the end card.
- "Three" said in the hook also matches the later "three". Anchor each title on the right occurrence, and check where it fires.

### 4.4 Steps and setup

- 202 (Seb): "Step one, I would tie…" → STEP 1 stamp. Then STEP 2 and STEP 3. Still 08.
- 201 (Michelle): a steps checklist ticking off PULL THE TAB / PAIR IN THE APP / INTO THE BAG, with a stopwatch.
- Kings Loot K28: a bar NAME CARD / TRACKER / BUCKLE.

Rule: a time claim on screen ("under a minute") needs a real, timed demo. The clock shows the time read off the actual setup.

### 4.5 Questions and objections

Show the question while it's asked, then the answer in a solid title or shot.
- Chef Preserve C11: "Somebody asked me why not just use a regular zip bag?" → a comment-reply bubble with the question (still 09). The answer comes later: "This takes the air out" → highlight IT TAKES THE AIR OUT.
- Kings Loot K51: "What if he doesn't love it?" → bubble. The answer: "100 days to make up his mind" → counter 100 / DAYS TO TRY (still 10).
- Hydroh H02: "Two: isn't it just magnesium?" → bubble, answered in the next line.
- Arterra A01: the hook says "Don't buy your dog another dental chew just because the bag says 'dental'." The bubble shows the question the hook implies: "So what actually makes it dental?" The body answers it.

Rules:
- The bubble holds a question the speaker voices: their own worry, or "somebody asked me". It has no username, no avatar and no like count, so it never passes as a real viewer's comment.
- It comes off before the cut to the product. On K51 it ends 0.1 s before the hero shot.
- Every question gets its answer on screen within the next few lines (section 9).

### 4.6 Numbers and specs

- Counter (rolling digits) for the number that is the point:
  - K51: "100 days to make up his mind" → 100 / DAYS TO TRY.
  - Chef Preserve C02: "4.8 stars from over 12,000…" → 4.8 / 12,000+ REVIEWS.
  - DOUXDS DX01: "10 settings right on the button" → 10 / SETTINGS.
  - Movira: "Buy 2 pairs and get 2 completely free. That's four pairs." → 4 / PAIRS.
- Echo for one punchy figure: Vera V02 "It's 99.9% pure copper" → 99.9%.
- Sticker for a small spec: K55 "It packs seven plus days" → 7+ DAYS.

Rules:
- Write the number the way the label or brief writes it. Merge spoken numbers into one caption word ("seven plus" → 7+, "one hundred percent" → 100%), or the title and the caption disagree.
- Only numbers the brand allows. No price or % where they're banned. Chef Preserve's "5x" is never used.
- The unit goes in the sub line.

### 4.7 Named things: features, places, flavours, people

- A label-maker tape for a feature:
  - K50 "the Kings Loot Carry-On Plus includes a fitted cover" → COVER INCLUDED.
  - K51 "Airline damage gets its own protection for the first year" → 1 YEAR AIRLINE DAMAGE.
- A callout with a line to the part: Kings Loot "A TSA-approved lock built into the shell" → TSA lock / built into the shell, pointing at the lock. An arrow points 50 MM at the wheels.
- A boarding pass or ink stamp for a place:
  - K49 "in the new year it's coming skiing with us in British Columbia" → pass BRITISH COLUMBIA, FROM:HOME · TO:THE SLOPES.
  - K49 "After the snow, it's Vegas, for a birthday weekend" → ink LAS VEGAS / BIRTHDAY WEEKEND.
- A lower third for the product's full name.

Rules:
- Show the thing as it's named. Taste's rule: cut to the flavour's bottle whenever its name is said.
- A thing we don't have on film is written on a plain panel or over food or hands. Never write a flavour name over another flavour's bottle: it reads as a mislabelled bottle.
- Don't repeat the caption at the same moment. Svaha's "IT TWIRLS" sticker sat over the caption "it twirls", so it became 3/4 CIRCLE SKIRT, a fact the voice doesn't say.

### 4.8 Pointer and demo

- "This" means the product, on that word:
  - Chef Preserve C02: "What do you get the dad who already has everything? This." → slam THIS., with the sealer on screen.
  - Kerablend: a hook that points ("you're overlooking this") is paid off by cutting to the product on "this".
- A spotlight on the product at the open: K42 "Look how this wallet is made."
- Demo lines play the action full screen and uncut:
  - Chef Preserve's seal runs from the press through the auto stop. It can be sped up, never cut.
  - Aerless's shrink plays at 2.3-2.9x.
  - Keep titles off the action.

### 4.9 Twist, reveal, punchline

- DOUXDS DX01: "Turns out it's a face brush" → slam IT'S A FACE BRUSH.
- Chef Preserve C13: "It's not another onesie" → reveal NOT ANOTHER ONESIE.
- Taste T7: the tease "I'M RETURNING THESE..." is typed first, and "GOING BACK FOR MORE" lands on the twist.
- A punch zoom on the punchline word: a quick bump of 6-12 %. That turns MVP's existing zooms into intent. Push in on the turn or the joke, not on a timer.

Rule: tease first, reveal on the turning word. Never put the answer on screen before it's said.

### 4.10 Verdict and proof

- K54: "It made the nice list" → ink NICE LIST / APPROVED.
- PureWild P01: "Ellie is fussy… she wasn't having any of it" → ink REJECTED / BY ELLIE. The payoff follows: she ate the drops without noticing.
- Svaha SV05: PASSED / TEST 1 · TWIRL after each test, then 4/4 TESTS PASSED.
- Confetti on a real payoff: the twirl, "Now go".

Rule: only for what the video shows or what the speaker can honestly say. Never a result the brand's rules forbid: no "WORKED!" stamp on a supplement.

### 4.11 Journeys, places, recipients

- A route card for a run of places: K38 "We've ridden the bullet train through Japan…" → Where we've been.
- A progress bar of places: Svaha SV04 HOME / ROAD / PATIO.
- A gift tag for who it's for: K52 HIS GIFT / (HALF IS MINE). The tag drops from above and swings, so on a selfie it sweeps across the face. Put it on B-roll, or where the face is off to the side.
- A highlight for the recipient: C11 "Guess what's under the tree for her this year" → GIFT FOR MY MOTHER-IN-LAW.

### 4.12 Hook, offer, CTA, fine print

- The hook title is on screen from 0.1 s, or from the first spoken word when speech starts later, and never later than 0.5 s. A title that starts on a later word of the first sentence is late, even if it's still inside the first sentence: about 70 % of viewers are gone by second 3 (look-kit-prompt.txt section 1). Five of Michelle's six K49-K55 hooks start on her first word. K55's started on her fifth, at 1.4 s, and that was a slip (section 10.2).
- The hook title is a sharper cut of the spoken hook, or its unspoken half (A01's bubble). Movira: "If your legs swell by evening" → typewriter IF YOUR LEGS SWELL BY EVENING...
- The end cue starts on the CTA's first word, with short action words (KINGSLOOT.COM, SHOP THE MANTIS DRESS, TAKE THE TWIRL TEST). The brand's rules decide whether sale words, "free" or prices may appear.
- Fine print starts on the claim's own word and runs to the end. K55: "covered for life" → Coverage terms and exclusions apply. See KingsLoot.com.


## 5. STEP C: THE PICTURE FOLLOWS THE WORDS (INSERTS)

When the member has B-roll:
- Cut to what's named, on the word, a few frames early. K49's wheels shot starts 0.27 s before "wheels".
- Every insert starts or ends on a cut in the take. Then the jump cut hides under the B-roll, or becomes the cut into or out of it.
  - The user on K49-K55's first version: "a couple of jump cuts I don't like when it's coming back from a B-roll." Version 2 fixed it this way.
- One matching shot per example in a list. Never a near miss. A dragon doughnut on "chocolate on a stick" was called out. If nothing shows the line, stay on the face or change the line.
- The face carries the human lines: the hook, the worry, the joke, the twist. B-roll carries features and specs.
- A title that sits over the face area (y < 0.5) lives inside its B-roll shot and ends with it. Selfie takes swing from the product back to the face mid-piece, and a title fading out over a forehead still shows (K50's bow).

Without B-roll (most of MVP's members today), the take itself carries the intent:
- grade split for before/after;
- punch zooms on turning words and punchlines;
- structure graphics (tags, bars, counters, stamps, bubbles) placed off the face.


## 6. STEP D: PLACEMENT AND TIMING

The full grid and timing model are in look-kit-prompt.txt, sections 2, 3 and 6. The intent-specific rules:
- **The face map decides where.** In a selfie the face fills the upper middle. Titles go:
  - over the shirt, below the chin (y 0.6-0.69);
  - above the head where there's room (y 0.22-0.28);
  - or on a B-roll shot at y 0.3.
  - Measure each take. Michelle sat lower in K55, so its strike moved to y 0.67 and the captions to 0.79.
- **Start on the anchor word,** 0-0.1 s before it. Stay at least 1.2-1.5 s, and through the payoff. End on a cut, or before the face returns.
- **Typed styles** (typewriter, tape) add a letter every 1.1 frames. Give them time, or keep the words short.
- **Pairs land on their own words.** BEFORE on "Before" and AFTER on "Since"; the strike's new line on the fix. Same x and y.
- Two-part titles need a turn time. Our strike runs on a fixed clock: it crosses out 0.23-0.43 s after it appears and pops the new line at 0.47 s. That only works when the fix is said in the same breath. When the turn comes later (K55's 'So this year…' comes 3 s after the hook starts), the old line goes up at its start, and the cross and the new line wait for the turning word. Build the strike with a turn parameter (a word index), or as two titles.
- **Anchor on the right occurrence** when a word repeats ("Three", "For", "Kings"). Our builds take nth. Check where every title fires in the built timeline.
- **Titles and captions never touch.** A low title pushes the captions down (captionY 0.78-0.8). The end cue pushes them up (its capY).
- **Never cover** a face, the product's own packaging, or something held up to camera. Other brands' logos get a label strip, never a blur box.


## 7. DOSE, RHYTHM AND ROTATION

- **One structural device per video:** a grade split, strike pairs, numbered tags, a progress bar or a checklist. Pick the one the script's shape asks for: before/after → grade split or strike; a count → tags or a bar; a test → a bar plus PASSED stamps.
- **Moments on top:** 3-5 titles per 30 s, counting the hook. That means a hook, one or two facts or names, and the payoff. 0-2 accents. Real counts: K55 had 3 titles in 26 s, K49 had 4 in 30 s, and Movira v2 had 12 in 85 s (five strikes, five tags, the hook and the deal).
- **Something new every 2-3 s:** a title, a punch, an insert or a cut. But never a cut just for rhythm. The user on 203: "stop chopping… no jump cuts unless you're cutting to a better take."
- **Rotate across a batch.** Neighbouring videos don't share a structural device, font, title style or grade. Not every video gets a before/after, even when the script has one. A batch of five where every video opens with a strike-through looks like a template.
- **Clean beats busy** (section 1). When unsure, leave it out.


## 8. HONESTY AND BRAND RULES APPLY TO GRAPHICS TOO

- Graphics never say more than the speaker said, or more than the brand allows. Run every title's text through the brand rule sheet, the same check the voice gets: banned words, sale words, prices, "free", claims, competitor names.
- Before/after footage is real, of the same subject, in the same framing. No result claims where the brand forbids them.
- APPROVED, PASSED and the like only for a test the video shows.
- A bubble is the speaker's own question. Never a fake commenter.
- Numbers come only from the label or brief, written their way.
- Never blur or cover the brand's own packaging, even where its label says something we can't say.


## 9. HOOKS MUST PAY OFF: READ THE WHOLE VIDEO AS ONE SCRIPT

Kerablend KB01 was rejected by the user. Its hook, "Nobody mentions this about thinning hair", promised a secret, and the body never said what "this" was. The graphic version of the same rule:
- every question, tease or "..." title has an answer title or shot later in the video;
- a hook that promises information ("nobody mentions this", "the real reason") is answered in words right after it;
- a hook that points at a thing ("overlooking this", "doing this instead") can be paid off by cutting to the product on "this".

The intent pass checks each pair: question → answer, tease → reveal, count → every item, BEFORE → AFTER. If one half is missing, flag it. Don't ship it.


## 10. THREE WORKED EXAMPLES

### 10.1 204 "Before and after" (Seb, selfie, his own cut: overlays only)

Said: "Before, I dropped our suitcase at the counter, and that was the last I knew of it, until we landed. Two flights, a connection, and a lot of trust in people I've never met. I'd walk the baggage claim with my fingers crossed the whole way. **Since**, it's a totally different trip for me. The bridge was a NOBL Air Tracker. Set up in under a minute, tab out, paired in the app and into the suitcase. Now I can see the bag live on the map… I get an alert when it moves and when it arrives… It works on iPhone and Android. You got a trip coming up? Don't sleep on this…"

Beats: before → after (anchors "Before" at 0.1 s, "Since" at 13.0 s). Steps with a time claim ("under a minute"). Features (map, alerts, phones). CTA.

Shown:
- Black and white from 0 to 12.9 s, under a big BEFORE at the top (y 0.22).
- The colour returns on "Since", with AFTER in the same spot.
- A ring stopwatch for the setup.
- App screen recordings over each feature line.
- No other titles. The grade split was the structural device.

Stills 01 and 02.

### 10.2 K55 "I don't need anything" (Michelle, selfie, tight cut with B-roll)

Said: "Every December my husband tells me I don't need anything. So this year he's getting something he'll use every trip, the Kings Loot Carry-On Plus. Kings Loot has it covered for life against functional defects. It packs seven plus days, with mesh divider on one side and compression straps on the other. The handle adjusts to his height and the four wheels spin in a full circle. For the guy who doesn't need anything: KingsLoot.com."

Beats: myth → truth hook ("I don't need anything" → "something he'll use"). Claim with terms ("covered for life"). Number ("seven plus days"). Named parts (mesh, straps, handle, wheels). A callback CTA ("the guy who doesn't need anything").

Shown:
- A strike, I DON'T NEED ANYTHING / HE NEEDS THIS, from "tells", over her shirt at y 0.67. Still 03.
- The product shot on "Kings Loot" (second occurrence), with highlight COVERED FOR LIFE on "covered". The fine print starts on the same word.
- A 7+ DAYS sticker on "seven".
- The mesh, straps and wheels B-roll on their words.
- A KINGSLOOT.COM pill on the second "For".
- The callback isn't drawn again: the words already do it.

What we got wrong in K55, found while checking this spec (2026-12-02): the hook title started at 1.4 s, on 'tells', so nothing was on screen for the first 1.4 s. The strike crossed out and showed HE NEEDS THIS at about 1.9 s, while she was still saying 'I don't need anything', a second before the twist ('So this year…' at 3.2 s). The right build: I DON'T NEED ANYTHING on screen from 0.1 s, crossed out with HE NEEDS THIS on 'So'. Fixed the same day: our kit's strike now takes `turn` (seconds after it appears), and K55 was rendered again that way. The hook is up from her first word, crosses out on 'So this', and HE NEEDS THIS lands on 'year'. The rest of the edit is unchanged.

### 10.3 Movira M01 v2 "Then vs now" (the creator's own 85 s cut: overlays only)

Said, in short: "These are my old compression socks. These are the Movira Bamboo… let me show you the five main differences. First and the biggest, the compression…" Then five old-versus-new contrasts, then "Buy 2 pairs and get 2 completely free. That's four pairs."

Beats: hook (a condition: "if your legs swell by evening"). A count (five). Five old → new pairs. A number in the deal.

Shown:
- The hook as a typewriter title.
- 1 OF 5 … 5 OF 5 tags on each ordinal, at the same spot. Still 04.
- One strike pair per difference, placed off her face and off the sock she's holding. Still 05.
- A 4 / PAIRS counter on the deal.
- An arrow to the link.

The creator chose v1-clean over this version: chapter strips instead of strikes, and fewer titles. Offer both. Default to the cleaner one.

The stills (mvp-affiliate/intent-stills/):
- 01 204, BEFORE in black and white
- 02 204, AFTER in colour on "Since"
- 03 K55, the strike pair as the hook
- 04 Movira, the 1 OF 5 list tag
- 05 Movira, the old-versus-new strike on B-roll
- 06 Hydroh H04, wrong way versus right way
- 07 Kerablend KB02, the split-screen before and after
- 08 NOBL 202, the STEP 1 stamp
- 09 Chef Preserve C11, the question bubble
- 10 Kings Loot K51, the answer counter


## 11. THE INTENT DIRECTOR: A PROMPT MVP CAN RUN

The beat map and treatments come from one model call. Deterministic code then validates and places them. Here is a starting prompt. Adapt the device list to what MVP's renderer can draw.

**System prompt:**

You are the editor of a short vertical ad filmed by a creator for a brand. You receive the final transcript with word times, the cut list, the face position per shot, the brand's rule sheet, the product facts, an optional B-roll catalog, and the devices this renderer can draw. Your job is to make the video's meaning visible with the sound off.
- Step 1: split the transcript into sentences. Give each its arc role (hook, setup, turn, proof, offer, cta) and, where one applies, a beat type: before_after, old_new, myth_truth, list, steps, question, number, named_thing, pointer, demo, twist, verdict, journey, recipient, claim_terms. Give each beat's anchor words, with their index in the transcript.
- Step 2: choose ONE structural device for the whole video, matching its main shape. If none fits, choose none.
- Step 3: choose 3-5 moments per 30 seconds (including the hook title at 0.1 s) and give each one device from the list, with its text. Title text is short (2-4 words, capitals unless the style is sentence case), never a copy of the caption at that moment, and never a claim the speaker didn't make or the rule sheet bans.
- Step 4: pair every question with its answer, every tease with its reveal, every count with all its items, and every BEFORE with its AFTER. If a pair can't be completed from the words, drop the first half and say why.
- Step 5: if B-roll is given, choose an insert for each named thing or demo line: one that really shows it, starting on the word and ending on a cut. Never a near match.
- Prefer fewer, stronger treatments. Leave plain sentences with captions only. Explain every choice in one line.

Return only JSON in this shape:

{ "beats": [ {"id": "b1", "role": "hook", "type": "before_after", "start": 0.1, "end": 13.0, "anchors": [{"role": "before", "word": "Before", "i": 0}, {"role": "after", "word": "Since", "i": 46}], "why": "Before/Since turn at 13.0 s"} ],
  "structure": {"device": "grade_split", "beat": "b1", "params": {"grade": "mono", "until_word_i": 46}},
  "moments": [ {"beat": "b1", "device": "title", "style": "tape", "text": "BEFORE", "word_i": 0, "dur": 2.2, "pair": "p1"}, {"beat": "b1", "device": "title", "style": "tape", "text": "AFTER", "word_i": 46, "dur": 2.2, "pair": "p1"} ],
  "inserts": [ {"beat": "b4", "clip": "kl2-wheels", "word_i": 88, "end_on_cut": true, "why": "names the wheels"} ],
  "skipped": [ {"beat": "b6", "why": "would repeat the caption"} ] }

Anchor by word index, not by text, so repeated words can't fire early. Positions (x, y) are left to the placement code (section 6), which reads the face map and the style's default slot.

**Few-shot examples:** give the model two or three of the worked examples in section 10 as input-and-output pairs. Rebuild the input from words.json and the output from edit.json in those folders.


## 12. CHECKS BEFORE ANY RENDER

Run these automatically, as blocking errors or warnings shown to the member in plain words:
- every anchor word exists, and each title fires on the intended occurrence;
- the hook title is on screen by 0.5 s (target 0.1 s);
- a two-part title's turn (the cross, the reveal, the AFTER) lands on its turning word, never before it;
- every pair is complete: question/answer, tease/reveal, BEFORE/AFTER, a count and all its items;
- title text isn't the caption at the same moment;
- title text passes the brand rule sheet;
- no title over a face (from the face map) or over the product held up to camera;
- titles and captions don't touch, and all of it stays inside the 4:5 box;
- titles above y 0.5 end inside their B-roll shot;
- inserts start or end on cuts, and none runs into the next scene of its clip;
- one structural device; density within the range; no device shared with the last video in the batch;
- the structural device (a bar, a tag) is off before the CTA;
- the sound-off read: list the titles in order and show them to the member as the "story with the sound off".

Then the stills sheet (one frame 0.7 s into each treatment), the flash scan and the 4:5 crop sheet, as in look-kit-prompt.txt section 8.


## 13. HOW MEMBERS COULD SEE AND STEER IT

A proposal for you to refine:
- Show the beat map as coloured spans over the transcript (before/after, list, question…), each with its proposed treatment. The member can accept it, swap the device, edit the text, or remove it.
- Show the sound-off read and the stills sheet before a render is spent.
- An intensity setting: Clean (structure plus the hook only), Story (plus pairs and numbers), Bold (plus stickers, punches and confetti). This is our v1, v2 and v3. Default to Clean.
- Log every change a member makes to a treatment. When the same change repeats, it becomes a rule, the way every rule in our CLAUDE.md came from a note on a render.
- Before filming: run the beat map on the member's script and hand them the B-roll list it implies.


## 14. WHAT I WANT BACK

1. What MVP already has for this. Do word times survive the silence cut? Is there face detection? Which graphic layers can the renderer draw (section 4 against look-kit-prompt.txt section 4)? And what's missing.
2. A build order. Start with the beat map and the five treatments that cover most talking heads:
   - the before/after grade split with paired labels;
   - the strike pair;
   - numbered list tags and the progress bar;
   - the question bubble and its answer;
   - the counter.
   Then cuts on pointer words, and inserts for members with B-roll. Then the rest.
3. The intent director prompt adapted to MVP's model calls, with its JSON schema and the validator for section 12.
4. A test. Run MVP's intent pass on the words.json of 204, K55 and Movira M01 (folders listed at the top). Compare its beats and treatments with what we shipped (each folder's edit.json). Report where they differ, and why.
5. How members will review and change the proposed treatments in the app.
