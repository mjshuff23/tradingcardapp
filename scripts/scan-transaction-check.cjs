// Runs against the isolated rehearsal database. Stub only the external search.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const {
  cardResultTitle,
  webHint,
} = require("../apps/backend/dist/lookup/discovery");
const { LookupService } = require("../apps/backend/dist/lookup/lookup.service");
const { ScanService } = require("../apps/backend/dist/scan/scan.service");

module.exports = async function checkScanTransactions(app, db, userId) {
  const lookup = app.get(LookupService);
  const scans = app.get(ScanService);
  const scan = await db.scanJob.create({
    data: {
      userId,
      status: "NEEDS_REVIEW",
      ocrText: "MICHAEL JORDON GUARD ©2001 MJ-22",
      candidates: {
        create: [
          { name: "Local", score: 0.1 },
          {
            name: "Other provider",
            score: 0.2,
            diagnostics: { discoveryProvider: "google_vision" },
          },
        ],
      },
    },
  });
  const scanJobId = scan.id;
  const query = 'Michael Jordan "MJ-22" Upper Deck 2001';
  const dto = { provider: "tavily", query };
  const web = (job) =>
    job.candidates.filter((c) => c.diagnostics?.discoveryProvider === "tavily");
  const provider = Object.create(lookup);
  provider.discoveryProviders = () => ["tavily"];
  provider.discover = async () => [
    webHint(
      cardResultTitle(
        "2001-02 Upper Deck MJ's Back Basketball Cards Checklist",
        "#MJ-22 Michael Jordan",
        query,
      ),
      "https://example.org/checklist",
      "tavily",
      0.6,
    ),
  ];
  const service = Object.assign(Object.create(scans), {
    lookupService: provider,
  });
  try {
    const first = await service.discover(scanJobId, userId, dto);
    assert.equal(web(first).length, 1);
    assert.equal(web(first)[0].player, "Michael Jordan");
    assert.equal(web(first)[0].cardNumber, "MJ-22");
    assert.equal(
      web(first)[0].sourceHints.find((h) => h.source === "web_lookup")?.url,
      "https://example.org/checklist",
    );
    const stale = Object.assign(Object.create(scans), {
      prisma: {
        scanJob: { findFirst: async () => first },
        $transaction: db.$transaction.bind(db),
      },
    });
    const refreshed = await service.discover(scanJobId, userId, dto);
    assert.equal(refreshed.candidates.length, 3);
    assert.equal(web(refreshed).length, 1);
    assert.notEqual(web(first)[0].id, web(refreshed)[0].id);
    await assert.rejects(
      stale.confirmScan(scanJobId, userId, { candidateId: web(first)[0].id }),
      { status: 409 },
    );
    provider.discover = async () => [];
    await assert.rejects(service.discover(scanJobId, userId, dto), {
      status: 400,
    });
    assert.equal(await db.scanCandidate.count({ where: { scanJobId } }), 3);

    // Inject a failure after the catalog upserts and candidate selection.
    const marker = randomUUID();
    const failing = Object.assign(Object.create(scans), {
      prisma: {
        scanJob: db.scanJob,
        $transaction: (fn) =>
          db.$transaction((tx) =>
            fn({
              scanJob: tx.scanJob,
              scanCandidate: tx.scanCandidate,
              cardDefinition: tx.cardDefinition,
              cardSet: tx.cardSet,
              userCard: {
                create: async () => {
                  throw Error("late write failure");
                },
              },
            }),
          ),
      },
    });
    await assert.rejects(
      failing.confirmScan(scanJobId, userId, {
        candidateId: web(refreshed)[0].id,
        draft: { name: marker, setName: marker },
      }),
      /late write failure/,
    );
    assert.equal(
      (await db.scanJob.findUnique({ where: { id: scanJobId } })).status,
      "NEEDS_REVIEW",
    );
    assert.equal(
      await db.scanCandidate.count({ where: { scanJobId, chosen: true } }),
      0,
    );
    assert.equal(await db.cardDefinition.count({ where: { name: marker } }), 0);
    assert.equal(await db.cardSet.count({ where: { setName: marker } }), 0);
    assert.equal(await db.userCard.count({ where: { scanJobId } }), 0);
    console.log(
      "Provider replacement, stale confirmation and transaction rollback passed",
    );
  } finally {
    await db.scanJob.delete({ where: { id: scanJobId } });
  }
};
