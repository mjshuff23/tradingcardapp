const { backend, root, verifyServices } = require("./fixture.cjs");
verifyServices();
require("./offline.cjs");
const assert = require("node:assert/strict");
Object.assign(process.env, backend);
process.chdir(root + "/apps/backend");
const { NestFactory } = require("@nestjs/core");
const { AppModule } = require("../apps/backend/dist/app.module");
const { PrismaService } = require("../apps/backend/dist/prisma/prisma.service");
const { ScanService } = require("../apps/backend/dist/scan/scan.service");
const {
  CatalogService,
} = require("../apps/backend/dist/catalog/catalog.service");
const {
  CatalogIndexService,
} = require("../apps/backend/dist/catalog/catalog-index.service");
const {
  StorageService,
} = require("../apps/backend/dist/storage/storage.service");
const {
  DEFAULT_LOCAL_USER,
} = require("../apps/backend/dist/common/catalog-normalization.util");
const { cards, readPhoto } = require("./spx.cjs");
async function run() {
  const start = performance.now();
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: false,
    abortOnError: false,
  });
  try {
    const db = app.get(PrismaService);
    const userId = DEFAULT_LOCAL_USER.id;
    const tables = await db.$queryRawUnsafe(
      "SELECT current_database() AS name",
    );
    assert.equal(tables[0].name, "tca_demo");
    console.log(
      "Context + first DB query ms",
      Math.round(performance.now() - start),
    );
    if (process.argv[2] === "seed") {
      // Validate the complete, reviewed set before changing the demo.
      const samples = cards.map((card) => ({
        ...card,
        front: readPhoto(card, "front"),
        back: readPhoto(card, "back"),
      }));
      const storage = app.get(StorageService);
      const index = app.get(CatalogIndexService);
      await db.user.upsert({
        where: { id: userId },
        create: DEFAULT_LOCAL_USER,
        update: {},
      });
      let added = 0;
      for (const { number, player, front, back } of samples) {
        const { cardDefinition: d } = await index.upsertCatalogNodes({
          name: player,
          player,
          year: 1996,
          brand: "Upper Deck",
          set: "1996 Upper Deck SPx",
          setName: "SPx",
          sport: "Basketball",
          cardNumber: number,
          variant: "Base",
        });
        // Don't replace a collector's selected canonical image.
        if (
          (!d.canonicalImageUrl || /^https?:\/\//i.test(d.canonicalImageUrl)) &&
          !d.canonicalSelectedByUserId &&
          (!(await storage.objectExists(d.canonicalOriginalImageKey, "card")) ||
            !(await storage.objectExists(d.canonicalThumbnailImageKey, "card")))
        ) {
          const photo = await storage.uploadCanonicalCardImage(
            front,
            "front.jpg",
          );
          await db.cardDefinition.update({
            where: { id: d.id },
            data: {
              canonicalOriginalImageKey: photo.originalKey,
              canonicalThumbnailImageKey: photo.thumbnailKey,
              canonicalSelectedAt: new Date(),
              metadata: {
                ...d.metadata,
                imageSource: "https://imhcollection.com/1996SPX.html",
              },
            },
          });
        }
        const where = { userId, cardDefinitionId: d.id, scanJobId: null };
        const existing = await db.userCard.findFirst({ where });
        if (
          existing &&
          (await storage.objectExists(existing.backImageKey, "card"))
        )
          continue;
        const photo = await storage.uploadCardImage(back, "back.jpg");
        // UserCard has one slot for the reverse. Keep the original in the local download.
        const data = { backImageKey: photo.thumbnailKey };
        if (existing) {
          await db.userCard.update({ where: { id: existing.id }, data });
        } else {
          await db.userCard.create({ data: { ...where, ...data } });
          added++;
        }
        await storage.deleteCardImage(photo.originalKey);
      }
      console.log("Verified 1996 SPx base set, guest copies added:", added);
    } else if (process.argv[2] === "transactions") {
      await require("./scan-transaction-check.cjs")(app, db, userId);
    } else if (process.argv[2] === "bench") {
      for (const [label, fn] of Object.entries({
        binder: () =>
          app.get(CatalogService).listCards({ userId, pageSize: 25 }),
        references: () => app.get(ScanService).loadCandidateReferences(),
      })) {
        const samples = [];
        let result;
        for (let i = 0; i < 36; i++) {
          const t = performance.now();
          result = await fn();
          samples.push(performance.now() - t);
        }
        const sorted = samples.slice(5).sort((a, b) => a - b);
        console.log(label, {
          rows: result.length ?? result.pagination?.total ?? result.total,
          first: samples[0],
          median: sorted[15],
          p95: sorted[29],
          n: sorted.length,
        });
      }
    } else {
      const service = app.get(StorageService),
        bytes = readPhoto(cards[0], "front");
      for (const kind of ["Profile", "Card"]) {
        const img = await service["upload" + kind + "Image"](
          bytes,
          "front.jpg",
        );
        for (const k of [img.originalKey, img.thumbnailKey]) {
          assert(!k.startsWith("local/"));
          const file = await service["read" + kind + "Image"](k);
          assert(file.buffer.length > 0);
          if (k === img.originalKey) assert(file.buffer.equals(bytes));
          await service["delete" + kind + "Image"](k);
        }
      }
      console.log("Postgres and both Garage buckets verified");
    }
  } finally {
    await app.close();
  }
}
run().catch((e) => {
  console.error(e.code || e.name, e.message.split("\n").at(-1));
  process.exitCode = 1;
});
