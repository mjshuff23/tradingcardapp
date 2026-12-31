# Railway release

The production services use separate builds from the workspace root. The frontend proxies API calls and health checks to the backend over Railway private networking. Browsers keep their secure session cookie on the UI origin. The development Compose files remain independent.

## Runtime settings

- Both services use port 8080. Set the frontend build arguments `NEXT_PUBLIC_API_URL` to its own public HTTPS origin and `API_PROXY_TARGET` to the private API origin including its port. Use no trailing slash. Changing either requires a frontend build.
- The backend needs `DATABASE_URL` for a provisioned PostgreSQL database and a private S3-compatible bucket configured with `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY` and `S3_SECRET_KEY`. Keep secrets in backend variables. Back up the database and object store together. The service applies migrations at startup. It never seeds a binder or replaces existing cards.
- Use `NODE_ENV=production`, `LOCAL_ONLY=false`, and `CORS_ORIGIN` equal to the exact UI origin. Set `HOSTED_DEMO_ORIGIN` to the same single HTTPS origin to allow demo sessions. Unset it to close demo login and invalidate demo access while keeping guest browsing.
- Demo cards and notes become public on save. Each hosted demo session can review only its own scans. While the hosted demo is enabled, the backend accepts six upload attempts per minute and sixty per hour across all accounts on each replica. The limit resets on restart. Unfinished scans and their images persist and need a retention policy before wider use.
- Set `OCR_PROVIDER=tesseract` and `OCR_LANG=eng` for bundled English OCR. `LOOKUP_PROVIDERS=none` disables automatic scan-time web queries. For user-initiated text lookup, set `CARD_DISCOVERY=true` and supply `TAVILY_API_KEY` on the backend. Use `CARD_METADATA_ENRICHMENT_PROVIDER_ORDER=duckduckgo` to keep Tavily out of finalize enrichment. Set `CARD_METADATA_ENRICHMENT_ENABLED=false` to disable model-based enrichment. Discovery limits are per process and do not replace provider spending controls.

## Deploy from GitHub

Both production services build from the repository root on `main`. Select the Dockerfile matching each service and use the image's start command.

| Service | Dockerfile | HTTP health check |
| --- | --- | --- |
| backend | `apps/backend/Dockerfile.railway` | `/health` |
| frontend | `apps/frontend/Dockerfile.railway` | `/health` |

The frontend health check goes through the API proxy. Check the deployment commit for both services after a release. The first hosted release adds the nullable `ScanJob.demoSessionId` column via a committed migration. A database already running the CLI release should report no pending migrations.

## Deploy from a clean checkout

The staging script selects tracked workspace files, omits environment files, test fixtures and seed data, and installs the production Dockerfile at the root of each upload. Use an absolute path outside the checkout. Verify the target Railway project, environment, and service names before publishing. Set `PROJECT_ID` in the shell.

```bash
set -eu
release=$(mktemp -d)
for service in backend frontend; do
  ./infra/railway/stage.sh "$service" "$release/$service"
  railway up --project "$PROJECT_ID" --environment production --service "$service" --path-as-root "$release/$service" --detach
done
```

A CLI upload leaves GitHub deployment triggers in place. A matching push to the linked branch can supersede a CLI release. Keep the hosted changes on the branch used for future builds and use the corresponding production Dockerfile path for repository-based builds.

Verify both health routes, guest images on both sides of a card, sign-in, upload, review, logout and account isolation. Avoid saving verification copies to the public collection.
