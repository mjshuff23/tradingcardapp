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
const sharp = require("sharp");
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
      await db.user.upsert({
        where: { id: userId },
        create: DEFAULT_LOCAL_USER,
        update: {},
      });
      const index = app.get(CatalogIndexService);
      for (let i = 1; i <= 100; i++) {
        const { cardDefinition: d } = await index.upsertCatalogNodes({
          name: i === 46 ? "Alex Rivera" : "Demo Player " + i,
          player: i === 46 ? "Alex Rivera" : "Demo Player " + i,
          year: 1996,
          brand: "Upper Deck",
          set: "1996 Upper Deck SPx",
          setName: "SPx",
          sport: "Basketball",
          cardNumber: String(i),
          variant: "Base",
        });
        if (
          !(await db.userCard.findFirst({
            where: { userId, cardDefinitionId: d.id },
          }))
        )
          await db.userCard.create({
            data: { userId, cardDefinitionId: d.id },
          });
      }
      require("node:fs").mkdirSync(root + "/.demo", {
        recursive: true,
        mode: 0o700,
      });
      for (const [side, lines] of Object.entries({
        front: ["1996 UPPER DECK", "SPX BASKETBALL", "ALEX RIVERA", "CARD #46"],
        back: ["CARD #46", "ALEX RIVERA", "1996 UPPER DECK", "SPX BASKETBALL"],
      })) {
        const svg =
          '<svg width="1000" height="1400" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/>' +
          lines
            .map(
              (s, i) =>
                '<text x="500" text-anchor="middle" y="' +
                (160 + i * 345) +
                '" font-family="DejaVu Sans" font-size="83" font-weight="bold">' +
                s +
                "</text>",
            )
            .join("") +
          "</svg>";
        await sharp(Buffer.from(svg))
          .jpeg({ quality: 97 })
          .toFile(root + "/.demo/" + side + ".jpg");
      }
      console.log(
        "Seeded 100 synthetic definitions and generated front/back JPEGs",
      );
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
        bytes = require("node:fs").readFileSync(root + "/.demo/front.jpg");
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
