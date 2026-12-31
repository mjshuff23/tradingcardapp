const { root, backend, verifyServices, owned } = require("./fixture.cjs");
const { chromium, request } = require("playwright");
const { randomUUID } = require("node:crypto");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { Client } = require("pg");
const fs = require("node:fs");
if (process.argv.length !== 3 || !["browser", "api"].includes(process.argv[2]))
  throw Error("Expected browser or api");
verifyServices();
for (const name of ["backend", "frontend"]) {
  const pid = Number(fs.readFileSync(root + "/.demo/" + name + ".pid", "utf8"));
  assert(
    owned(pid, name),
    "Start the isolated demo before running browser tests",
  );
}
const web = "http://localhost:3000";
const origin = "http://localhost:3001";
const api = origin + "/api/v1";
const front = root + "/.demo/spx/008A.jpg",
  back = root + "/.demo/spx/008B.jpg";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function account() {
  const username = "test_" + randomUUID().slice(0, 8);
  return {
    username,
    email: username + "@example.com",
    password: randomUUID() + "Za2!",
  };
}
async function ok(response) {
  if (!response.ok())
    throw Error(
      new URL(response.url()).pathname + " HTTP " + response.status(),
    );
  return response.json();
}
async function scan(client, both, filename) {
  const { scanId } = await ok(
    await client.post(api + "/scans", {
      multipart: {
        // For the single-image test, use the side with readable text.
        image: filename
          ? {
              name: filename,
              mimeType: "image/jpeg",
              buffer: fs.readFileSync(front),
            }
          : fs.createReadStream(both ? front : back),
        ...(both ? { backImage: fs.createReadStream(back) } : {}),
      },
    }),
  );
  for (let i = 0; i < 120; i++) {
    const job = await ok(await client.get(api + "/scans/" + scanId));
    if (job.status === "NEEDS_REVIEW") {
      verifyScan(job, both);
      return job;
    }
    assert.notEqual(job.status, "FAILED");
    await wait(500);
  }
  throw Error("Scan timeout");
}
function verifyScan(job, both = true) {
  assert.equal(job.status, "NEEDS_REVIEW");
  assert.equal(job.diagnostics.ocr.usedFallback, false);
  assert.equal(job.diagnostics.ocr.provider, "tesseract");
  assert.deepEqual(job.diagnostics.lookup.providersUsed, []);
  assert.match(job.ocrText, /jordan/i);
  assert.equal(job.candidates[0].player, "Michael Jordan");
  assert.equal(job.candidates[0].cardNumber, "8");
  assert(job.candidates[0].catalogImageUrl);
  const hints = job.candidates[0].sourceHints;
  for (const source of ["ebay_sold", "psa"])
    assert(hints.some((hint) => hint.source === source && !hint.imageUrl));
  assert(
    job.candidates[0].diagnostics?.ranking &&
      typeof job.candidates[0].validationScore === "number",
  );
  assert(job.frontImageUrl && (!both || job.backImageUrl));
  assert(!job.thumbnailImageKey.startsWith("local/"));
  console.log("OCR and candidate verified", job.diagnostics.timingsMs);
}
async function integration() {
  const a = await request.newContext(),
    b = await request.newContext();
  const db = new Client({ connectionString: backend.DATABASE_URL });
  try {
    const { parse } = await import("parse5");
    const {
      extractPageText,
    } = require("../apps/backend/dist/scan/scan-enrichment.service");
    assert.equal(
      extractPageText(
        parse(
          "<h1>Test</h1><style>hidden</style><script>hidden</script><template>Nested <b>value</b></template><p>Card</p>",
        ),
      ),
      "Test Nested value Card",
    );
    assert.equal(
      extractPageText(parse("<p>   A    B\n   " + "x".repeat(4000) + "</p>")),
      "A B " + "x".repeat(3196),
    );
    assert.equal((await a.get(origin + "/health")).status(), 200);
    assert.equal((await a.get(origin + "/api/docs")).status(), 200);
    assert.equal((await a.post(api + "/scans")).status(), 401);
    const guest = await ok(
      await a.get(
        api + "/cards?page=2&pageSize=10&sortBy=title&sortDirection=asc",
      ),
    );
    assert.equal(guest.items.length, 10);
    const manifest = require("./spx-1996.json");
    const examples = [];
    for (let page = 1; ; page++) {
      const binder = await ok(
        await a.get(
          api +
            "/cards?pageSize=100&sortBy=cardNumber&sortDirection=asc&page=" +
            page,
        ),
      );
      examples.push(
        ...binder.items.filter(
          (card) =>
            card.record.scanJobId === null &&
            card.definition.metadata?.imageSource,
        ),
      );
      if (page >= binder.pagination.totalPages) break;
    }
    assert.equal(examples.length, manifest.length);
    const unique = new Set();
    for (const [i, card] of examples.entries()) {
      const expected = manifest[i];
      assert.equal(card.definition.player, expected.player);
      assert.equal(card.definition.cardNumber, expected.number);
      assert.equal(card.title, "1996 · " + expected.player);
      for (const url of [card.imageUrl, card.backImageUrl]) {
        assert(url?.startsWith("/api/v1/cards/"));
        const photo = await a.get(origin + url);
        assert(photo.ok());
        const bytes = await photo.body();
        await require("sharp")(bytes).stats();
        unique.add(
          require("node:crypto")
            .createHash("sha256")
            .update(bytes)
            .digest("hex"),
        );
      }
    }
    assert.equal(unique.size, 100);
    console.log("50 SPx records, 100 distinct decoded images");
    assert(
      !(
        "access-control-allow-origin" in
        (
          await a.get(api + "/auth/me", {
            headers: { Origin: "http://localhost:9234" },
          })
        ).headers()
      ),
    );
    const demoLogin = () =>
      a.post(api + "/auth/demo", { headers: { Origin: web } });
    assert.equal(
      (
        await a.post(api + "/auth/demo", {
          headers: { Origin: "https://example.com" },
        })
      ).status(),
      403,
    );
    const allowed = await a.get(api + "/auth/me", { headers: { Origin: web } });
    assert.equal(allowed.headers()["access-control-allow-origin"], web);
    assert.equal(
      (
        await a.post(api + "/auth/signup", {
          headers: { Origin: "http://localhost:9234" },
          data: account(),
        })
      ).status(),
      403,
    );
    assert.equal(
      (await ok(await a.get(api + "/auth/me"))).authenticated,
      false,
    );
    assert.equal((await ok(await demoLogin())).user.isDemo, true);
    assert.equal(
      (
        await a.patch(api + "/cards/" + examples[0].id, {
          data: { notes: "blocked" },
        })
      ).status(),
      403,
    );
    assert.equal((await a.post(api + "/import/cards/csv")).status(), 403);
    assert.equal(
      (
        await a.post(api + "/scans/2147483647/confirm", {
          data: { promoteToCanonical: true },
        })
      ).status(),
      400,
    );
    assert.equal(
      (
        await a.post(api + "/scans/2147483647/confirm", {
          data: { collectionStatus: "WANTED" },
        })
      ).status(),
      400,
    );
    await ok(await a.post(api + "/auth/logout"));
    assert.equal((await a.post(api + "/scans")).status(), 401);
    const { user } = await ok(
      await a.post(api + "/auth/signup", { data: account() }),
    );
    assert.equal((await demoLogin()).status(), 409);
    assert.equal((await ok(await a.get(api + "/auth/me"))).user.id, user.id);
    await ok(await b.post(api + "/auth/signup", { data: account() }));
    assert.equal(
      (
        await a.post(api + "/scans", {
          multipart: { backImage: fs.createReadStream(back) },
        })
      ).status(),
      400,
    );
    for (const [path, field] of [
      ["/auth/me/pfp", "image"],
      ["/cards/1/images/front", "image"],
      ["/import/cards/csv", "file"],
      ["/scans", "image"],
    ]) {
      const file = {
        name: field === "image" ? "large.jpg" : "large.csv",
        mimeType: field === "image" ? "image/jpeg" : "text/csv",
        buffer: Buffer.alloc(10 * 1024 * 1024 + 1),
      };
      const response = await a.post(api + path, {
        multipart: { [field]: file },
      });
      assert.equal(response.status(), 413, path);
      const extra = await a.post(api + path, {
        multipart: {
          unexpected: "extra",
          [field]: { ...file, buffer: Buffer.alloc(1) },
        },
      });
      assert.equal(extra.status(), 400, path);
    }
    for (const sample of [front, back]) {
      await ok(
        await a.post(api + "/auth/me/pfp", {
          multipart: { image: fs.createReadStream(sample) },
        }),
      );
      assert((await a.get(api + "/auth/me/pfp")).ok());
    }
    assert.equal((await b.get(api + "/auth/me/pfp")).status(), 404);
    await ok(await a.delete(api + "/auth/me/pfp"));
    assert.equal((await a.get(api + "/auth/me/pfp")).status(), 404);
    for (const both of [false, true]) {
      const job = await scan(a, both);
      const url = api + "/scans/" + job.id;
      assert.equal((await b.get(url)).status(), 404);
      const search = { data: { provider: "tavily", query: "basketball card" } };
      assert.equal((await b.post(url + "/discover", search)).status(), 404);
      if (!job.discovery.providers.includes("tavily")) {
        assert.equal((await a.post(url + "/discover", search)).status(), 400);
      }
      assert.equal((await b.get(url + "/image/front")).status(), 404);
      const preview = origin + job.candidates[0].catalogImageUrl;
      const photo = await a.get(preview);
      assert(photo.ok());
      assert.equal(photo.headers()["cache-control"], "private, no-store");
      assert.equal((await b.get(preview)).status(), 404);
      const confirm = () =>
        a.post(url + "/confirm", {
          data: {
            candidateId: job.candidates[0].id,
            collectionStatus: "OWNED",
          },
        });
      const results = await Promise.all([confirm(), confirm()]);
      assert.equal(results.filter((r) => r.ok()).length, 1);
      assert.equal(results.filter((r) => r.status() === 409).length, 1);
      const { id } = await ok(results.find((r) => r.ok()));
      assert.equal((await confirm()).status(), 409);
      assert.equal((await b.get(api + "/cards/" + id)).status(), 404);
      assert.equal(
        (
          await b.patch(api + "/cards/" + id, { data: { notes: "test" } })
        ).status(),
        404,
      );
      assert.equal(
        (await b.get(api + "/cards/" + id + "/image")).status(),
        404,
      );
      const edited = await ok(
        await a.patch(api + "/cards/" + id, {
          data: { notes: "checked copy" },
        }),
      );
      assert.equal(edited.record.notes, "checked copy");
    }
    const copies = await ok(
      await a.get(api + "/cards?q=Jordan&collectionStatus=OWNED"),
    );
    assert.equal(copies.pagination.total, 2);
    assert.equal(new Set(copies.items.map((x) => x.definition.id)).size, 1);
    const csv = await ok(
      await a.post(api + "/import/cards/csv", {
        multipart: {
          file: {
            name: "demo.csv",
            mimeType: "text/csv",
            buffer: Buffer.from(
              "name,collectionStatus,imageUrl\nPikachu WOTC Promo #1,WANTED,https://invalid.example/image\nMewtwo WOTC Promo #3,OWNED,\n,OWNED,\n",
            ),
          },
        },
      }),
    );
    assert.equal(csv.summary.createdCount, 2);
    const smallPage = await ok(await a.get(api + "/cards?pageSize=1&page=2"));
    assert.equal(smallPage.items.length, 1);
    assert.deepEqual(smallPage.summary, {
      owned: 3,
      wanted: 1,
      tradeOrSale: 0,
    });
    assert.equal(csv.summary.errorCount, 1);
    const wanted = await ok(
      await a.get(api + "/cards?collectionStatus=WANTED"),
    );
    assert.equal(wanted.items.length, 1);
    assert.equal(wanted.items[0].definition.name, "Pikachu WOTC Promo #1");
    const card = await ok(await a.get(api + "/cards/" + wanted.items[0].id));
    assert.equal(card.collectionStatus, "WANTED");
    await db.connect();
    await db.query(
      'UPDATE "Session" SET "expiresAt" = now() WHERE "userId" = $1',
      [user.id],
    );
    assert.equal((await a.get(api + "/auth/me/pfp")).status(), 401);
    assert.equal(
      (await ok(await a.get(api + "/auth/me"))).authenticated,
      false,
    );
    console.log(
      "Guest, isolation, profile, duplicate, second copy, CSV, Wanted and expiry checks passed",
    );
  } finally {
    await db.end();
    await a.dispose();
    await b.dispose();
  }
}
async function demoCopy(page, client) {
  const file = "rehearsal-" + randomUUID() + ".jpg";
  const job = await scan(client, true, file);
  const db = new Client({ connectionString: backend.DATABASE_URL });
  await db.connect();
  try {
    await page.goto(
      web +
        "/review/" +
        job.id +
        "/finalize?candidateId=" +
        job.candidates[0].id,
    );
    await page.getByText(/This saves a new copy tagged/).waitFor();
    assert(
      await page
        .getByRole("button", { name: "Owned", exact: true })
        .isDisabled(),
    );
    assert.equal(
      await page.getByText("Image handling", { exact: true }).count(),
      0,
    );
    await page.getByRole("button", { name: "Save card", exact: true }).click();
    await page.waitForURL(/\/cards\/\d+$/);
    const id = Number(page.url().split("/").pop());
    await page.getByText("Viewing the demo card in read-only mode").waitFor();
    assert.equal(await page.locator("input[type=file]").count(), 0);
    assert.equal(
      await page
        .locator("form :is(input,textarea,button[type=submit]):enabled")
        .count(),
      0,
    );
    await page.waitForLoadState("networkidle");
    await page.goto(web + "/profile");
    await page
      .getByText("Log out of the demo to manage a personal profile.")
      .waitFor();
    assert.equal(await page.locator("input[type=file]").count(), 0);
    assert.equal(await page.getByText("Username", { exact: true }).count(), 0);
    await page.getByRole("button", { name: "Log out" }).click();
    await page
      .getByRole("heading", { name: "Sign in to manage your profile" })
      .waitFor();
    const header = page.locator("header").first();
    await header.getByRole("button", { name: "Demo login" }).waitFor();
    assert.equal(
      await header.getByText("Demo session", { exact: true }).count(),
      0,
    );
    assert.equal(
      (await ok(await client.get(api + "/auth/me"))).authenticated,
      false,
    );
    const card = await ok(await client.get(api + "/cards/" + id));
    assert.equal(card.record.scanJobId, job.id);
    await page.goto(web + "/binder");
    await page.waitForLoadState("networkidle");
    await page.locator("#binder-search").fill("Jordan");
    await page.locator("#binder-search").press("Enter");
    await page
      .locator('a[href="/cards/' + id + '"]')
      .getByText("Original scan")
      .waitFor();
    await page.getByText("Example", { exact: true }).first().waitFor();
    await page.waitForLoadState("networkidle");
    const photo = page.locator('a[href="/cards/' + id + '"] img');
    await photo.scrollIntoViewIfNeeded();
    await photo.evaluate((el) => el.decode());
    await page.goto("about:blank");
  } finally {
    // Remove only this run's tagged upload. Never reset the shared guest binder.
    try {
      await db.query("BEGIN");
      const { rows } = await db.query(
        'SELECT * FROM "ScanJob" WHERE id=$1 AND "sourceFilename"=$2 FOR UPDATE',
        [job.id, file],
      );
      assert.equal(rows.length, 1);
      await db.query('DELETE FROM "UserCard" WHERE "scanJobId"=$1', [job.id]);
      await db.query('DELETE FROM "ScanJob" WHERE id=$1', [job.id]);
      await db.query("COMMIT");
      const {
        StorageService,
      } = require("../apps/backend/dist/storage/storage.service");
      const storage = new StorageService({ get: (key) => backend[key] });
      for (const key of [
        "originalImageKey",
        "thumbnailImageKey",
        "backOriginalImageKey",
        "backThumbnailImageKey",
      ])
        await storage.deleteCardImage(rows[0][key]);
    } finally {
      await db.end();
    }
  }
}
async function checkUiFailures(context) {
  const page = await context.newPage();
  try {
    await page.route("**/api/v1/auth/demo", async (route) => {
      await wait(350);
      await route.fulfill({
        status: 503,
        json: { message: "Demo unavailable" },
      });
    });
    await page.goto(web + "/scan");
    const button = page.getByRole("button", { name: "Scan as demo" });
    await button.click();
    await page
      .getByRole("button", { name: "Opening scanner…", disabled: true })
      .first()
      .waitFor();
    await page.getByRole("alert").first().waitFor();
    assert(await button.isEnabled());
    await page.route("**/api/v1/cards/*/image", (route) =>
      route.fulfill({
        status: 200,
        contentType: "image/jpeg",
        body: "invalid",
      }),
    );
    await page.goto(web + "/binder");
    await page.getByText("No image", { exact: true }).first().waitFor();
    await page.unroute("**/api/v1/cards/*/image");
    await page.reload();
    const first = page.locator('section[aria-label="Card photos"] img').first();
    await first.evaluate((el) => el.decode());
    // Exercise a second page without padding the shared binder with fake cards.
    await page.route("**/api/v1/cards?*", async (route) => {
      const pageNumber = new URL(route.request().url()).searchParams.get(
        "page",
      );
      const json = await ok(
        await context.request.get(api + "/cards?pageSize=1&page=" + pageNumber),
      );
      json.pagination.total = 101;
      json.pagination.totalPages = 2;
      await route.fulfill({ json });
    });
    await page.reload();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByText("Page 2 of 2").waitFor();
    await page.getByRole("button", { name: "Previous", exact: true }).click();
    await page.getByText("Page 1 of 2").waitFor();
  } finally {
    await page.close();
  }
}
// Exercise recovery without a real provider request or a shared scan mutation.
async function checkReviewRecovery(context, job) {
  const page = await context.newPage();
  try {
    const first = job.candidates[0];
    const second = { ...first, id: -1, score: 0.1, cardNumber: "other" };
    const fixture = {
      ...job,
      discovery: {
        ...job.discovery,
        providers: ["tavily"],
        query: "Michael Jordan",
      },
      candidates: [first, second],
    };
    let requests = 0;
    await page.route(api + "/scans/" + job.id, (route) =>
      ++requests === 1
        ? route.fulfill({ status: 503, json: { message: "Retry" } })
        : route.fulfill({ json: fixture }),
    );
    let release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    await page.route(api + "/scans/" + job.id + "/discover", async (route) => {
      await pending;
      await route.fulfill({ json: fixture });
    });
    await page.goto(web + "/review/" + job.id);
    await page.getByRole("button", { name: "Search web" }).click();
    await page.getByRole("button", { name: "Searching…" }).waitFor();
    const selection = page.getByRole("radio").nth(1);
    await selection.check();
    release();
    await page.getByRole("button", { name: "Search web" }).waitFor();
    assert(await selection.isChecked());
    const again = page.waitForResponse(api + "/scans/" + job.id + "/discover");
    await page.getByRole("button", { name: "Search web" }).click();
    await again;
    await page.waitForLoadState("networkidle");
    assert(await selection.isChecked());
    assert.equal(requests, 2);
  } finally {
    await page.close();
  }
}
async function browserCheck() {
  const browser = await chromium.launch({ headless: true });
  const who = account(),
    errors = [];
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    serviceWorkers: "block",
  });
  const page = await context.newPage(),
    client = context.request;
  const clickSubmit = () => page.locator("button[type=submit]").first().click();
  const shot = async (label) =>
    page.screenshot({
      path: require("node:path").join(
        require("node:os").tmpdir(),
        "tca-" + label + ".png",
      ),
      mask: [
        page.getByText(who.email, { exact: true }),
        page.getByText(who.username, { exact: true }),
      ],
    });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      [web, origin].includes(url.origin) ||
      ["blob:", "data:"].includes(url.protocol)
    )
      return route.continue();
    errors.push("nonlocal request " + url.hostname);
    return route.abort();
  });
  page.on("console", (m) => {
    if (["error", "warning"].includes(m.type()))
      errors.push(m.text().slice(0, 130));
  });
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 120)));
  page.on("response", (r) => {
    if (r.status() >= 400)
      errors.push(new URL(r.url()).pathname + " " + r.status());
  });
  page.on("requestfailed", (r) => {
    if (r.failure()?.errorText !== "net::ERR_ABORTED")
      errors.push(
        new URL(page.url()).pathname +
          " " +
          new URL(r.url()).pathname +
          " failed " +
          r.failure()?.errorText,
      );
  });
  page.setDefaultTimeout(15000);
  try {
    await checkUiFailures(context);
    await page.goto(web + "/binder");
    const photos = page.locator('section[aria-label="Card photos"] img');
    await photos.nth(49).waitFor({ state: "attached" });
    assert((await photos.count()) >= 50);
    await page.waitForLoadState("networkidle");
    await photos.first().evaluate((el) => el.decode());
    await shot("spx-binder");
    await page.setViewportSize({ width: 390, height: 844 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await shot("spx-mobile");
    await page.getByRole("button", { name: "Inventory view" }).click();
    await page.locator("article img[alt$=thumbnail]").first().waitFor();
    await page.setViewportSize({ width: 1440, height: 960 });
    assert((await page.locator("tbody img[alt$=thumbnail]").count()) >= 50);
    await page.getByRole("button", { name: "Photo view" }).click();
    await page.locator("#binder-search").fill("Jordan");
    await page.locator("#binder-search").press("Enter");
    await page.waitForLoadState("networkidle");
    await page
      .locator('section[aria-label="Card photos"] a')
      .filter({ hasText: "Example" })
      .getByAltText("1996 · Michael Jordan thumbnail")
      .click();
    await page
      .getByAltText("1996 · Michael Jordan back")
      .evaluate((el) => el.decode());
    await page.waitForLoadState("networkidle");
    await shot("spx-detail");
    await page.goto(web + "/scan");
    const startDemo = page.getByRole("button", { name: "Scan as demo" });
    await startDemo.waitFor();
    await shot("demo-entry");
    await startDemo.click();
    await page.getByText("Image upload", { exact: true }).waitFor();
    assert.equal(
      (await ok(await client.get(api + "/auth/me"))).user.isDemo,
      true,
    );
    await page.reload();
    await page.getByText("Demo session", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Log out" }).click();
    await startDemo.waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await shot("demo-entry-mobile");
    await page.goto(web + "/login");
    const header = page.locator("header").first();
    await header.getByRole("button", { name: "Demo login" }).click();
    await page.waitForURL(web + "/scan");
    await header.getByText("Demo session", { exact: true }).waitFor();
    assert.equal(
      await header.getByRole("button", { name: "Demo login" }).count(),
      0,
    );
    await page.getByText("Image upload", { exact: true }).waitFor();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await shot("demo-scanner-mobile");
    await demoCopy(page, client);
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(web + "/signup");
    await page.getByRole("button", { name: "Demo login" }).waitFor();
    await page.fill("#username", who.username);
    await page.fill("#email", who.email);
    await page.fill("#password", who.password);
    await clickSubmit();
    await page.waitForURL(web + "/binder");
    const cookie = (await context.cookies()).find(
      (c) => c.name === "trading_card_session",
    );
    assert(cookie?.httpOnly && cookie.secure && cookie.sameSite === "Lax");
    assert(Math.abs(cookie.expires - Date.now() / 1000 - 30 * 86400) < 60);
    await page.getByRole("button", { name: "Log out" }).click();
    await page.getByRole("button", { name: "Demo login" }).waitFor();
    assert.equal(
      (await ok(await client.get(api + "/auth/me"))).authenticated,
      false,
    );
    assert.equal(
      (
        await ok(
          await client.get(api + "/auth/me", {
            headers: { Cookie: cookie.name + "=" + cookie.value },
          }),
        )
      ).authenticated,
      false,
    );
    await page.goto(web + "/login");
    await page.fill("#email", who.email);
    await page.fill("#password", who.password);
    await clickSubmit();
    await page.waitForURL(web + "/binder");
    await page.getByRole("button", { name: "Toggle theme" }).click();
    await page.reload();
    await page.waitForSelector("html[data-theme=light]");
    const otherTab = await context.newPage();
    try {
      await otherTab.goto(web + "/binder");
      await otherTab.waitForSelector("html[data-theme=light]");
      await otherTab.getByRole("button", { name: "Toggle theme" }).click();
      await page.waitForSelector("html[data-theme=dark]");
    } finally {
      await otherTab.close();
    }
    await page.getByRole("button", { name: "Log out" }).waitFor();
    await page.goto(web + "/scan");
    const inputs = page.locator("input[type=file]:not([capture])");
    await inputs.nth(0).setInputFiles(front);
    await inputs.nth(1).setInputFiles(back);
    await page.getByAltText("Back card preview").waitFor();
    await clickSubmit();
    await page.waitForURL(/\/review\/\d+$/);
    const id = page.url().split("/").pop();
    await page
      .locator("button:enabled")
      .filter({ hasText: "Continue to finalize" })
      .waitFor({ timeout: 60000 });
    const job = await ok(await client.get(api + "/scans/" + id));
    verifyScan(job);
    await checkReviewRecovery(context, job);
    for (const side of ["front", "back"])
      await page.getByAltText("Uploaded " + side).evaluate((el) => el.decode());
    await page
      .getByAltText("Michael Jordan preview")
      .evaluate((el) => el.decode());
    await shot("review");
    await page.getByText("Continue to finalize").click();
    await page.waitForURL(/finalize/);
    await page.locator("#notes").waitFor();
    await page
      .getByText(/Web metadata (found|auto-filled)/)
      .first()
      .waitFor();
    const correction = "Reviewed copy " + id;
    await page.fill("#notes", correction);
    await clickSubmit();
    await page.waitForURL(/\/cards\/\d+$/);
    const detail = api + "/cards/" + page.url().split("/").pop();
    async function binder() {
      await page.goto(web + "/binder");
      await page.reload();
      await page.locator("#binder-search").fill("Jordan");
      await page.locator("#binder-search").press("Enter");
      await page
        .getByText(/Michael Jordan/i)
        .first()
        .waitFor();
      await page.waitForLoadState("networkidle");
      assert.match(await page.title(), /Binder/i);
      assert.equal(await page.locator("nextjs-portal").count(), 0);
      const saved = await ok(await client.get(detail));
      assert.equal(saved.record.notes, correction);
      assert.equal(
        await page.getByText("Original scan", { exact: true }).count(),
        0,
      );
      assert.equal(await page.getByText("Example", { exact: true }).count(), 0);
      assert.equal(saved.collectionStatus, "OWNED");
      for (const photo of [saved.personalImageUrl, saved.backImageUrl]) {
        assert(photo?.startsWith("/api/v1/cards/"));
        assert((await client.get(origin + photo)).ok());
      }
      assert.equal(
        (await ok(await client.get(api + "/cards"))).pagination.total,
        1,
      );
    }
    await binder();
    await page.waitForLoadState("networkidle");
    await page.goto("about:blank");
    execFileSync(process.execPath, ["scripts/demo.cjs", "restart-apps"], {
      stdio: "inherit",
    });
    await binder();
    await shot("binder");
    await page.waitForLoadState("networkidle");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(web + "/scan");
    await page.getByText("Choose photo/files").first().waitFor();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.waitForLoadState("networkidle");
    await shot("mobile");
    assert.deepEqual(errors, []);
    console.log(
      "Chromium signup, logout, login, scan, corrections, binder, restart and mobile passed",
    );
  } catch (e) {
    console.error("Failure at", new URL(page.url()).pathname, errors);
    await shot("failure").catch(() => {});
    throw e;
  } finally {
    await browser.close();
  }
}
const before = fs.statSync(root + "/.demo/backend.log").size;
const run = process.argv[2] === "browser" ? browserCheck : integration;
run()
  .then(() => {
    const log = fs
      .readFileSync(root + "/.demo/backend.log")
      .subarray(before)
      .toString();
    assert(
      !log.includes("Blocked outbound TCP"),
      "Unexpected external network attempt",
    );
  })
  .catch((e) => {
    console.error(e.stack?.slice(0, 1100));
    process.exitCode = 1;
  });
