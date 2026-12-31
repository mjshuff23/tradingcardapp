# Spatial OCR and image discovery

## Scope and plan

Start at main 280afff in a separate worktree. Keep photos, keys and raw word coordinates out of Git. No production writes.

1. Reproduce the Robertson failure using local OCR and failing tests. Recover the stacked name and isolated number. Treat nearby publisher and copyright evidence as stronger than biography and statistics. Normalize season notation.
2. Carry these clues through scan review and candidate selection. Preserve offline behavior, manual search and earlier scans. Avoid presenting contradictory web titles as a match for a specific card.
3. Exercise the opt-in Google Vision Web Detection path, including missing credentials, timeouts and rejected responses. Keep paid requests explicit. Check configuration without printing keys.
4. Run the full repository verification, offline integration and browser regressions where available. Compare actual before and after OCR on the two supplied photos and record limitations.

## Done when

The Robertson query contains Alvin Robertson and 132, omits birth and career dates, and avoids inventing a set or season. Tests cover spatial and non-spatial inputs, supported season formats, conflicting identifiers and Google request handling. Report live provider verification separately.

## Progress

- Created feat/spatial-card-ocr at the merged main revision. Baseline scan suggested 1962. Confirmed manual Google discovery exists in the backend and review UI. Railway lacked the Vision key at the last read-only check.
- Offline npm ci installed the lockfile with Node 24.18.0 and npm 11.16.0. Demo settings initialized separately. The existing demo uses the default ports, so use isolated loopback ports for runtime tests.
- Red phase reproduced 11 failing checks, including 1991-92 from a stats row beating a product season. The user will handle Google Cloud credentials. No live provider requests.
- Green phase on the first 26 tests. Tesseract on both supplied JPEGs returned Alvin Robertson and 132 with no guessed year, set or brand. No filename hints used.
- Reproduced six review and Google discovery failures. The targeted suite then passed (33 checks). Full run had one assertion on the former private return shape. Kept the same expected identifier text on the new result's text property.
- Added checks for a season next to a matching copyright, a dropped dash after a number, and Google timeout handling. Removed the fallback bonus for rejected dates still visible in OCR debug text. Replaced array.at to keep the existing ES2020 target.
- The fixture copy uses separate loopback ports (UI 13000, API 13001, PostgreSQL 15433, Garage 13900) and separate volumes. Only port literals were adjusted in the copy, including the demo login guard. No changes to tracked ports or auth. Restored the missing staging script to the isolated copy and ran integration again. The mobile photo check was repeated separately after the browser suite's intentional restart.
- Confirmed the local launcher's hidden stdin path with a dummy key. The backend listed google_vision and automatic providers stayed off. No live Vision request. Keep real credentials outside this worktree.
- Final checks passed. npm run verify ran 114 backend tests across 21 suites, both type checks, lint (three existing frontend image warnings), and both production builds. The alternate-port demo passed verify:integration and verify:e2e. All 12 migrations were current with no Prisma schema drift. Auth isolation, duplicate protection, binder and SPx scans passed.
- Fresh two-photo upload and mobile reload showed one unselected Alvin Robertson #132 draft. The Google button appeared with simulated provider availability and issued one request on click. The simulated error kept the draft. The low-resolution footer never reliably recovered Hoops, SkyBox or 1992. Live Google results remain unverified.

## Review follow-up

1. Compare the branch to main with the same offline gallery and targeted layout and lookup examples. Verify external review comments independently.
2. Write regressions for confirmed scan and ranking issues, then test fixes in the isolated demo.
3. Recheck the PR head and both reviews after pushing. Keep production unchanged.

### PR 72 review

- Compared main and the opening PR commit using both photos of every local SPx demo card, Tesseract with no network providers and the same list of 50 catalog references. Count a hit only when the first result matches both player and number. Main matched 43/50, the opening commit 44/50. These are development fixtures, not an independent accuracy estimate.
- Reproduced misleading matches for team labels, suffixes, a different player with the requested number, ambiguous listings, disjoint dates, conflicting products and adjacent teammates in card biographies. Regression tests failed first. A number can contribute to automatic selection only when the named product has supporting evidence or no known brand competes. Keep partial publisher matches available for review.
- Checked the three Cubic comments and five CodeRabbit comments. Tests reproduced missed full-pass identifiers, the wrong front pass winning, loss of valid front dates, dates parsed inside three-part calendar dates, a lost suffix and a rejected catalog middle name. Assert the entire public timeout message so provider details cannot slip through. Accept a single high-confidence front date and spatial product labels instead of restoring arbitrary raw biography dates.
- The first gallery rerun exposed a lost Stackhouse match. The 96-confidence corner 36 now beats a low-confidence hash in the footer. Another run reached 49/50. For David Robinson, the body had only the shared surname. A higher-resolution sparse read recovered a two-word heading. Retry only for an unidentified back and require the second word to occur in the body before adding it to the text. No cloud calls.
- Final local pass matched all 50 first results by player and number, including Robinson with a low score of 0.415. This checks catalog ranking, not independent card identification. Passed 145 backend tests across 21 suites, both builds, type checks, lint with three existing frontend warnings, isolated integration and browser checks. Mobile reload on the two supplied photos kept one unselected Alvin Robertson #132 draft, without an invented date. A simulated Vision failure left review usable. No live provider or production changes.

### Second review pass

- At 2f3f1e4 CodeRabbit marked its original threads resolved and hit the GitHub review limit. Cubic identified additional cases. Reproduced failures with surname-first listings, listing terms in names, inconsistent middle-name and suffix handling, subset-only searches, card number separators, a dashed separator before a season, discarded OCR attempts, punctuation in a recovered name, and a valid front number also read poorly on the back.
- Replaced the CodeQL-flagged name pattern with a delimiter scan and per-word validation. Retained single unambiguous dates from clean front text when spatial labels are absent, with tests for biography, stats, and conflicting years. Kept the original exclusion for dates taken only from unlabelled back text.
- Local CodeRabbit examined the branch and tracked edits. Verified the missing SPx season case with three failing examples before accepting subset labels. Its three structural reports were inconsistent with the working tree. There was one four-parameter mergeLayoutHints definition, the front-date helper and both imports were present, and the test files compiled and ran.
- Reran with Node 24.18.0 and npm 11.16.0. The 170 backend tests, type checks, lint (three existing image warnings), both builds, isolated integration and browser suites passed. The same 50 demo pairs all matched by player and number. The separate phone-sized test with the original two photos still showed a single unselected Robertson #132 draft on reload and after a simulated provider error.

### Committed-code review

- CodeQL passed on c746994. The CodeRabbit CLI reviewed the committed diff against main. Five new examples failed before fixes. Now keep surname particles such as Van, allow Unicode dash separators and split front season tokens, reject four-digit calendar-date tails, and withhold the exact-number bonus when the requested product is missing from a listing. The seeded player check held for a mixed title in a sixth test.
- All 176 backend tests, type checks, lint with the same three warnings, production builds, isolated integration and browser checks passed. The 50 demo first results and the mobile Robertson test were unchanged.

### Ambiguous searches and release dates

- Reproduced the Cubic cases where an accolade supplied a season and a product prefix became part of a player's name. An isolated date, product label or copyright provides stronger evidence. When only the front has usable coordinates, allow a clean product date from back text. Keep rejecting unlabeled back years, calendar dates and stats.
- Check unfamiliar prefixes against the listing before treating them as part of the player's name. An ambiguous query for Michael Jordan returned a Kobe Bryant listing with the same year, brand and number at 1.0. Two tests exposed the incorrect number bonus and then the separate set bonus that could still preselect a match if OCR missed the number. Keep these unconfirmed leads available for manual review. All 115 focused checks passed.
- Final verification on this batch passed with Node 24.18.0 and npm 11.16.0. All 186 tests across 21 suites, type checks, lint with three existing image warnings, both production builds, isolated integration checks and Chromium tests passed. A 390px browser test with simulated search responses and actual ranking left the wrong player unselected with finalize disabled. The matching player could proceed.
- The same 50 SPx development pairs matched the correct first player and number, up from 43 on main. Six scored below 0.5. The supplied photos still produced one unselected Alvin Robertson #132 draft with no guessed year or set after reload. A mocked Vision error preserved the draft. Live search and production were untouched.

### Physical card check

1. Compare a newly photographed physical card on main and the PR. Use the mobile upload form and the same files with network providers off.
2. Require tests before addressing confirmed identifier losses and irrelevant catalog suggestions. Check sideways print separately from the upright corner. Keep photos and OCR dumps private.
3. Rerun both photo pairs and the same 50-card sample. Recheck reviewer status and the branch after the tested push.

- The actual phone photos showed an upright P20 with sideways statistics. Main suggested Danny Manning 1990. The PR dropped 1990 but lost the alphanumeric corner despite a 97-confidence read and suggested three zero-score SPx cards. A rotated OCR experiment found Upper Deck and conflicting interpretations of the copyright at different resolutions. A copyright alone cannot establish a season.
- Regression failures covered a prefixed corner, a name above the position, sideways publisher evidence, a stacked logo date, and priority of a clear front season. The badge tests use synthetic OCR tokens. The small logo on the real front did not produce both digit pairs. A conditional quarter turn on tall back text recovered the publisher and two consistent 1993 copyright marks. The front season takes precedence when available.
- Verified the latest review cases with focused tests for punctuated surnames, numbered checklist boundaries, corroborated name-only searches, a season before a short card number, wide statistics columns and conflicting confidence across retained reads. Kept a regression for dash-separated calendar dates. Ambiguous listings can still be reviewed manually.
- All 138 focused tests passed. The full 209 tests in 21 suites, type checks, lint with three existing image warnings, production builds, integration and browser tests passed. The 50 demo pairs still ranked correctly, with six below 0.5. Robertson stayed unselected with #132. The mobile form accepted both unmodified phone photos and preserved a single Danny Manning P20 Upper Deck draft on reload. The search used 1993 as a copyright clue, the draft left year and season blank, and finalize stayed disabled until selection. A test listing for the 1992-93 season with #P20 matched and #P21 was rejected. No live web provider or production changes.

### Review after the physical scan

- Local CodeRabbit found two losses of layout information. A sparse sideways column flag could be overwritten, and a brand-only badge could displace a separate front season. Both failed first and passed after the fixes. The full 211-test pass, builds, isolated demo checks, gallery and both mobile photo checks passed.
- Cubic identified a missing season guard, punctuation loss, and a back date obscured by a rotated label. The new regressions reproduced these problems. Keep the display spelling separate from the normalized key. Only recover a clean, unambiguous back release from a sideways read. Preserve the exclusion of bare biography and statistics dates.
- With a 1992-93 front season and the same player and number, the mobile review correctly suggested only the exact season. Neither neighboring season nor the entry with no season was selected. This browser check used simulated catalog data and the real ranking function.
- Passed 151 focused tests, all 222 backend tests in 21 suites, both builds, type checks and lint with the same three image warnings. Integration and Chromium passed on the isolated ports. Ranked 50/50 on the demo set, six scores below 0.5. Both photo pairs retained the same unselected drafts on reload. No photos or private OCR files were staged.

### Release confirmation review

- Reproduce season provenance loss, manual searches without release confirmation and equivalent stored labels before changing the matcher. Preserve strict date handling for raw text. Check both correct and conflicting releases, then repeat full verification and both photo uploads.
- Six focused failures reproduced the three latest CodeRabbit issues. Text-only recovery now carries a clear season through as front evidence, including region reads with no page boxes. A single typed season also needs confirmation for automatic selection. Structured catalog seasons accept equivalent compact, spaced and slash forms while raw OCR retains its product and date checks. Added a spaced four-digit date tail alongside the existing dash regression.
- Passed 164 focused tests and 235 backend tests across 21 suites. Type checks, lint with three existing image warnings, both builds, offline integration and Chromium passed. A transient permission error during local process shutdown interrupted the first restart. Repeated all affected checks successfully after restarting the isolated demo.
- With actual ranking and simulated catalog and search results, 12 mobile release cases passed. Verified the selected radio and the finalize action for each case. Both real photo pairs retained one unselected draft on reload. The 50-card development sample still had 50 correct first results by player and number, six below 0.5.
