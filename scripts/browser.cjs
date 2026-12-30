const { root, backend, verifyServices, owned } = require("./fixture.cjs");
const { chromium, request } = require("playwright");
const { randomUUID } = require("node:crypto");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { Client } = require("pg");
const fs = require("node:fs");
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
const front = root + "/.demo/front.jpg",
  back = root + "/.demo/back.jpg";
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
async function scan(client, both) {
  const { scanId } = await ok(
    await client.post(api + "/scans", {
      multipart: {
        image: fs.createReadStream(front),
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
  assert.match(job.ocrText, /rivera/i);
  assert.equal(job.candidates[0].player, "Alex Rivera");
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
          "<h1>Test</h1><style>hidden</style><script>hidden</script><p>Card</p>",
        ),
      ),
      "Test Card",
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
    const { user } = await ok(
      await a.post(api + "/auth/signup", { data: account() }),
    );
    await ok(await b.post(api + "/auth/signup", { data: account() }));
    assert.equal(
      (
        await a.post(api + "/scans", {
          multipart: { backImage: fs.createReadStream(back) },
        })
      ).status(),
      400,
    );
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
      assert.equal((await b.get(url + "/image/front")).status(), 404);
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
      await a.get(api + "/cards?q=Rivera&collectionStatus=OWNED"),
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
              "name,collectionStatus,imageUrl\nSample Wish,WANTED,https://invalid.example/image\nSample Owned,OWNED,\n,OWNED,\n",
            ),
          },
        },
      }),
    );
    assert.equal(csv.summary.createdCount, 2);
    assert.equal(csv.summary.errorCount, 1);
    const wanted = await ok(
      await a.get(api + "/cards?collectionStatus=WANTED"),
    );
    assert.equal(wanted.items.length, 1);
    assert.equal(wanted.items[0].definition.name, "Sample Wish");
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
          " failed",
      );
  });
  page.setDefaultTimeout(15000);
  try {
    await page.goto(web + "/signup");
    await page.getByText("Demo collection", { exact: true }).first().waitFor();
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
    await page.getByText("Demo collection", { exact: true }).first().waitFor();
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
    for (const side of ["front", "back"])
      await page.getByAltText("Uploaded " + side).evaluate((el) => el.decode());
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
      await page.locator("#binder-search").fill("Rivera");
      await page.locator("#binder-search").press("Enter");
      await page
        .getByText(/Alex Rivera/i)
        .first()
        .waitFor();
      await page.waitForLoadState("networkidle");
      assert.match(await page.title(), /Binder/i);
      assert.equal(await page.locator("nextjs-portal").count(), 0);
      const saved = await ok(await client.get(detail));
      assert.equal(saved.record.notes, correction);
      assert.equal(saved.collectionStatus, "OWNED");
      assert((await client.get(origin + saved.imageUrl)).ok());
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
