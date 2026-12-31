# Local release rehearsal

The isolated project runs compiled Next.js and NestJS on the host with PostgreSQL and Garage in Docker. Use Linux or WSL with Docker Compose and the Node/npm versions in the root manifest. The launcher checks Linux process ownership through /proc. The demo never needs a cloud credential.

## Run it

From the prepared rehearsal worktree, open [the app](http://localhost:3000), [health](http://localhost:3001/health) or [API docs](http://localhost:3001/api/docs). Use localhost consistently for the browser and API. The client adds /api/v1. Database and S3 are on loopback ports 5433 and 3900. Garage administration stays inside Docker.

- Start or restart the existing rehearsal with `npm run demo:start`. It checks migrations and the hashes of the cached SPx photos, seeds the guest SPx catalog, verifies both storage buckets and launches the built apps. Logs, PIDs, the OCR cache and sample JPEGs live in the ignored .demo directory.
- Stop it with `npm run demo:stop`. This stops only the marked app processes and this project's database and Garage containers. Volumes persist. When the generated configuration is unchanged, the launcher keeps the same file so Docker Desktop on WSL can remount it. If an older checkout left a stale mount after a replacement, verify the demo project with `docker compose ps -a`, then run `docker compose up -d --no-deps --force-recreate garage` in that demo worktree and retry startup. This reuses the existing volumes.
- To reproduce from a fresh, separate checkout of this branch, leave all .env files absent. Check that ports 3000, 3001, 3900 and 5433 are free. Use Node 24.18.0 and npm 11.16.0. Run `npm run demo:init` once, then `npm ci`, `npm run demo:fetch-spx`, `npm exec -- playwright install chromium --only-shell`, `npm run verify` and `npm run demo:start`. Initialization refuses existing env files. It creates a new Compose project, local secrets and placeholder S3 settings. First start provisions restricted read/write access to two fresh buckets.
- For rollback stop the demo and return to your original checkout. Leave the rehearsal volumes and worktree intact. Do not point the original app at the rehearsal database. The hosted demo adds an optional session ID to ScanJob. The local launcher applies that migration as well.

## Guest binder

The demo uses the 50-card 1996 Upper Deck SPx basketball base set. The [Card Images Project checklist](https://images.oldbaseball.com/Mobile/ShowSet.php?era=Vintage&fileset=1996+SPx&format=Thumbnail&genre=Basketball&setname=1996+SPx) supplies names and numbers. Both sides come from the [IMH Collection gallery](https://imhcollection.com/1996SPX.html). These are third-party reference scans. The guest collection does not represent the contents or condition of a signed-in collector's binder.

Only the explicit `npm run demo:fetch-spx` download step uses the public gallery. It caches files under the ignored `.demo/spx` directory. The manifest pins each reviewed JPEG by SHA-256. Keep the images local and check permission before any public distribution. The seed uses the existing shared front thumbnail and a guest copy's back image. It preserves signed-in collections. Use a fresh project if upgrading from the older synthetic benchmark so its test definitions stay out of the scan candidates.

The isolated launcher enables **Demo login** at `http://localhost:3000`. It signs you into the shared guest binder with permission to scan and save new copies. Anyone using this local demo can see saved photos and notes, even after logout. Use a personal account for private scans. Demo sessions cannot edit existing cards, import CSVs, or replace catalog photos.

## Optional online discovery

The standard `npm run demo:start` runs offline. To try a card missing from the catalog, start the prepared worktree with `npm run demo:online -- /absolute/path/to/private.env`. The file argument defaults to `.demo/lookup.env`. Protect the file with mode 600 and keep it outside Git. The launcher reads only `TAVILY_API_KEY` and `GOOGLE_VISION_API_KEY` from it. Either is sufficient. The frontend receives provider names only.

1. Scan both sides. OCR and the initial catalog search still run locally. Check the suggested player, printed number and year on Review. A copyright date is a clue and can differ from the issue year.
2. With Tavily enabled, edit the query before clicking **Search web**. This sends just that text for one basic search across COMC, TCDB, SportsCardsPro, PSA and eBay. The parser can use a matching checklist entry even if the page title only names the set.
3. With a Google Cloud key restricted to the Vision API, **Search by image** sends the front preview for one Web Detection request. This is independent of the automatic Google credential flow in the standard non-demo backend. Verify provider billing and quotas before enabling it.
4. Inspect the linked sources. A rank is a sorting score. Search results are suggestions and can be incomplete or wrong. A successful retry replaces that provider's previous review suggestions. Confirming the selected card creates a binder entry and can add a new definition to the catalog.

The isolated backend accepts up to 25 search attempts per process across all sessions and providers. Outside local mode the backend allows five attempts per user per minute and 25 attempts per rolling hour per API process. Each instance has its own counter. This limits accidental use during a rehearsal. It is not a billing cap. Anyone with access to this local demo can use those requests. Online mode permits outbound HTTPS only to the configured search APIs. External previews and automatic enrichment remain disabled. Use `npm run demo:start` to return to offline mode. The end-to-end test also restarts the apps offline.

## One-minute walkthrough

1. Open the guest [photo view](http://localhost:3000/binder). Search Jordan and open #8 to show the front and back. Inventory view keeps the adjustable columns and filters.
2. Select **Scan as demo**. Choose `.demo/spx/008A.jpg` as the front and `.demo/spx/008B.jpg` as the back. To try a different card, use its three-digit number with the same suffixes.
3. Compare the OCR output with the local catalog match and its shared photo. The back gives Tesseract readable text. No external lookup runs during the scan. A match on a gallery scan does not measure accuracy on phone photos.
4. Continue to finalize, keep the images and save. Log out and search Jordan in the guest binder. The gallery copy carries the **Example** label and the new copy carries **Original scan**. The label indicates how a copy entered the binder and makes no claim about authenticity.

## Repeatable checks

| Command | Coverage |
| --- | --- |
| `npm run audit:config` | Local endpoint checks, credential agreement, provider isolation. No values printed. |
| `npm run audit:deps` | Workspace tree, outdated packages, production and full npm advisories. Needs the public registry and exits nonzero on remaining advisories. |
| `npm run verify` | Jest, fresh generation, both type checks, read-only lint and forced production builds. Run with the apps stopped. |
| `npm run verify:performance` | Nest and Prisma reads with a fixed guest user and 31 warm samples. |
| `npm run verify:integration` | Actual object I/O, auth, account isolation, image operations, scans, retries, CSV and expiry. |
| `npm run verify:e2e` | Fresh Chromium session, scan through persistence after restarting both apps, mobile scan layout and network errors. |
| `npm run verify:full` | Stop the isolated stack, reinstall dependencies and the Chromium headless shell, verify, start, check configuration, measure, run integration and browser tests, audit last. |

Integration, browser and full verification create disposable accounts, records and media. The historical benchmark below used 100 synthetic definitions before the SPx import was added. Running tests adds catalog entries and changes subsequent reference counts. Browser screenshots use disposable accounts and local scans and go to the OS temporary directory. Network guards deny nonlocal application TCP and browser requests during the scan test. Package downloads and registry audits need network access. The network guards apply only to the test processes.

## Docker build check

Run `docker compose config -q` and `docker compose build backend frontend` after changing the workspace manifests or Dockerfiles. To check both production builds inside the resulting development images without starting services or connecting to the database, run the following from the isolated worktree.

```bash
set -e
for app in frontend backend; do
  image=$(docker compose config --images | grep -- "-$app$")
  docker run --rm --network none --user node \
    -e DATABASE_URL=postgresql://localhost/unused -e NEXT_TELEMETRY_DISABLED=1 \
    "$image" npm run build -w "apps/$app"
done
```

## Architecture and changes

The original application combined a Pages Router frontend, NestJS, PostgreSQL through Prisma 7 and PrismaPg, Garage object storage, Sharp preprocessing and Tesseract. It extracted hints, retrieved up to 1,200 recent catalog definitions, scored matches, exposed evidence for review, and separated shared card definitions from physical copies and wishlists. Guest and private binders, manual edits and CSV import already existed. DuckDuckGo performs text searches. Optional Google Vision web detection accepts image bytes. Neither is needed to demonstrate offline OCR.

The refresh aligns dependencies, adds real lint checks, bundles the original font families and English OCR data, and adds deterministic demo setup. It removes automatic migration resolution, schema pushing and seeding from startup. The previous preparation script ran these operations despite the README. Confirmation now claims a reviewable scan in a transaction that includes catalog and collection writes. The update adds upload limits, tighter production CORS, private preview caching and an offline switch. The hosted demo additionally scopes unfinished reviews to the uploading session. See the [Railway release guide](infra/railway/README.md).

Future concepts include visual missing-card placeholders, historical prices, trades, community catalogs and discussions, and assisted condition assessment. This rehearsal demonstrates identification and inventory management. It makes no claim to grade physical condition.

## Audit record, December 29, 2026

Baseline was clean main at 3085318268d6144d79764d374063d94e727e02fa. The fresh baseline installed, passed 50 tests in 15 suites, type-checked and built both apps, and served health, docs and the frontend. The installed tree had 13 invalid or missing entries. Backend lint found 25 formatting problems and frontend lint skipped its work. The 11 migrations applied to a fresh empty database with no drift. Existing tests include the noisy Upper Deck #466 case and SPx Holo/Base ambiguity. A tie remains valid when evidence is insufficient.

| Component | Baseline | Refreshed |
| --- | --- | --- |
| Node / npm | 22.18.0 / 11.5.2 | 24.18.0 / 11.16.0 |
| Next / React and DOM | 16.2.3 / 19.2.5 | 16.5.3 / 19.3.1 |
| Nest core / Swagger | 11.1.18 / 11.2.7 | 11.2.16 / 11.4.8 |
| Prisma CLI, client, adapter | 7.7.0, 7.6.0, 7.7.0 | 7.10.1 throughout |
| pg / Argon2 | 8.20.0 / 0.41.1 | 8.23.1 / 0.45.3 |
| Sharp / Tesseract | 0.34.5 / 7.0.0 | 0.35.6 / 7.0.0 plus bundled English data |
| AWS S3 / Vision / Tavily | 3.1028.0 / 5.3.5 / 0.7.2 | 3.1199.0 / 5.3.7 / 0.7.14 |
| External page parser | Linkedom 0.18.12 | parse5 8.1.1 with iterative text extraction |
| Tailwind / PostCSS | 4.2.2 / 8.5.14 | 4.3.5 / 8.5.35 |
| ESLint / Prettier | 8.57.1 / 3.8.1 | 9.39.5 / 3.10.3 |
| TypeScript / Jest / ts-jest | 5.9.3 / 29.7.0 / 29.4.9 | 5.9.3 / 29.7.0 / 29.4.16 |
| Turbo / browser runner | 2.9.5 / absent | 2.11.18 / Playwright 1.66.1 |

Changes span workspace manifests and root lock, Node pins and Dockerfiles, Compose and Garage generation, Prisma startup, Nest auth/catalog/import/lookup/OCR/scan/storage, frontend authentication, theme, binder and scan components, style and lint configuration, formatting of existing tests, and local scripts and documentation. See the local branch diff against 3085318 for the exact files.

**Audit failed at the moderate threshold.** Full advisory counts went from 57 (5 critical, 25 high) to 7 moderate. Production counts went from 44 (4 critical, 24 high) to 6 moderate. Counts are npm dependency findings, not independent confirmed vulnerabilities. The remaining chain includes google-gax, gcp-metadata, gaxios, rimraf, glob and minimatch, plus the Nest CLI in development. Google Vision is disabled here. Recheck after the parent packages accept patched filesystem tools. The Prisma 7.10.1 overrides pin effect 3.22.6 and mysql2 3.27.0 within their existing majors. Revisit both when Prisma updates its pins. Only PostgreSQL is exercised.

**Deferred upgrades.** Prisma 8 needs a separate generator/runtime compatibility and performance trial. Nest 12 and its CLI require a coordinated framework and Swagger migration. Google Vision 6 and Tavily 1 require a separate integration review. TypeScript 7 is outside the installed Next lint configuration's peer range. Keep Jest 29 and ts-jest 29 together until their next combination is tested. ESLint 9 is deprecated but the installed React, import and JSX accessibility plugins exclude ESLint 10. Keep the matching JS preset until those peers support 10. Retain Node 24 types, ts-loader 9, dotenv 17 and class-validator 0.14 for this tested compiler, env loading and input validation behavior. Revisit each with its own compatibility tests. PostgreSQL 16, Garage 2.2.0 and the locked Terraform AWS provider 6.40.0 remain the rehearsal baseline. Test image upgrades against separate volumes and review provider changes before any real migration.

Reference guides used for compatibility review include [Prisma 7](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7), [Next ESLint](https://nextjs.org/docs/app/api-reference/config/eslint) and [ESLint flat config](https://eslint.org/docs/latest/use/configure/migration-guide).

## Performance

Same machine, PostgreSQL instance, synthetic records, PrismaPg default pool, serial service calls and a fresh Nest context per run. One first call, four additional warmups and 31 measured calls each. Durations in milliseconds include the database round trip and application mapping. They exclude HTTP, OCR and web lookup. These are service timings, not PostgreSQL execution plans.

| Query | Rows | First before / after | Median before / after | p95 before / after |
| --- | --- | --- | --- | --- |
| Binder, 25 returned | 100 | 77.05 / 69.82 | 7.89 / 7.72 | 10.06 / 9.83 |
| Candidate retrieval | 100 | 9.64 / 8.91 | 4.25 / 4.97 | 5.57 / 5.93 |

Nest context plus first database query took 174 ms before and 151 ms after. The candidate median rose by 0.72 ms on this small fixture. These results compare whole checkouts including the Node upgrade and cannot establish a Prisma 6 vs 7 speedup. Representative two-sided Chromium scan timings were 6,117 ms OCR, 56 ms ranking, 1 ms in the disabled lookup stage and 6,274 ms total. There was no pre-upgrade OCR timing. The binder fetches both matching lists before sorting and slicing, so repeat with a representative large collection before projecting scale.

## SPx verification

The local API served 100 distinct decodable images for all 50 checklist entries. After restarting the demo, the guest binder still had 50 entries. The Chromium test opens the gallery, switches views, searches for Jordan, checks the card back and completes a two-sided scan through review and save.

## December 29 verification status

| Result | Evidence |
| --- | --- |
| Passed | npm ci, full installed tree, 50 Jest tests / 15 suites, both type checks and production builds. ESLint completed with three image optimization warnings and zero errors. |
| Passed | Migration deploy and status, empty schema diff, real SQL, both Garage buckets, Terraform fmt check and validate. |
| Passed | Guest pagination and sorting, denied unauthenticated writes, profile upload/replacement/deletion, cross-user denial, expired sessions, revoked cookie reuse, correction persistence, CSV success and invalid-row reporting, Wanted, duplicate and concurrent confirmation, new physical copy. |
| Passed | Chromium 1440×960 sign-up to saved binder, both thumbnails decoded, Tesseract with no fallback, browser refresh and app restart, no unexpected requests or console errors. Mobile scan page checked at 390×844. |
| Failed | The dependency gate exits 1 for seven remaining moderate findings. No high or critical findings remain in either npm audit. |
| Untested | Live external credentials and integrations, production infrastructure, image builds for the Dockerized apps, physical card recognition accuracy and disaster recovery. |

The first browser pass caught invalid signup patterns and remote font requests. Subsequent checks wait for a selectable candidate and network idle before restart. The final full run reached the advisory gate after all functional stages passed.

## December 30 review checks

- `npm run verify` passed 73 backend tests in 18 suites, both type checks and both production builds. ESLint reported three image optimization warnings. Both Docker images built and the isolated container builds above passed.
- `npm run verify:integration` checks rejected browser origins, upload size and field limits, private catalog previews, guest permissions, duplicate confirmation, both Garage buckets and all 100 fixture images. The transaction test uses PostgreSQL with a stubbed provider. It checks corrected player names, provider-specific replacement, stale confirmation and rollback after a failed copy write.
- `npm run verify:e2e` checks demo login recovery, guest visibility of a newly scanned copy after logout, image failure and recovery, pagination, review polling and manual selection during discovery. The test removes its own tagged demo copy and scan. It also checks both personal photos across restart.
- `npm run audit:deps` still exits 1. The installed dependency tree passed. npm reported seven moderate findings overall, six in the production subset and no high or critical findings.
