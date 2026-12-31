import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import { AppModule } from "../src/app.module";
import { AUTH_COOKIE_NAME } from "../src/auth/auth.constants";
import { AuthService } from "../src/auth/auth.service";
import { DEFAULT_LOCAL_USER } from "../src/common/catalog-normalization.util";
import { PrismaService } from "../src/prisma/prisma.service";
import { ScanService } from "../src/scan/scan.service";
import { StorageService } from "../src/storage/storage.service";

describe("Hosted scan routes", () => {
  afterEach(() => jest.restoreAllMocks());

  it("stores the owner's session, hides it in review and rejects another demo guest", async () => {
    const origin = "https://cards.example.org";
    jest.replaceProperty(process, "env", {
      ...process.env,
      NODE_ENV: "production",
      LOCAL_ONLY: "false",
      HOSTED_DEMO_ORIGIN: origin,
      CORS_ORIGIN: origin,
    });
    const job = {
      id: 7,
      userId: DEFAULT_LOCAL_USER.id,
      demoSessionId: "session-a",
      status: "QUEUED",
      candidates: [],
    };
    const create = jest.fn().mockResolvedValue(job);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AuthService)
      .useValue({ findUserBySessionToken: async () => DEFAULT_LOCAL_USER })
      .overrideProvider(PrismaService)
      .useValue({
        session: {
          findUnique: async ({ where }) => ({
            id: where.sessionToken === "first" ? "session-a" : "session-b",
          }),
        },
        scanJob: {
          create,
          findFirst: async ({ where }) =>
            Object.keys(where).every((key) => where[key] === job[key])
              ? job
              : null,
        },
      })
      .overrideProvider(StorageService)
      .useValue({ uploadScanImage: async () => ({ originalKey: "front" }) })
      .compile();
    const app = moduleRef.createNestApplication();
    app.use(cookieParser());
    // Keep the actual controller and guards, without launching background OCR.
    const worker = app.get<{ processScan: () => Promise<void> }>(ScanService);
    jest.spyOn(worker, "processScan").mockResolvedValue(undefined);
    try {
      await app.listen(0, "127.0.0.1");
      const url = (await app.getUrl()) + "/scans";
      const headers = { cookie: AUTH_COOKIE_NAME + "=first" };
      const body = new FormData();
      body.set(
        "image",
        new Blob(["front"], { type: "image/jpeg" }),
        "front.jpg",
      );
      const upload = await fetch(url, { method: "POST", headers, body });
      expect(upload.status).toBe(201);
      expect(await upload.json()).toEqual({ scanId: 7, status: "QUEUED" });
      expect(create.mock.calls[0][0].data.demoSessionId).toBe("session-a");

      const review = await fetch(url + "/7", { headers });
      expect(review.status).toBe(200);
      const data = await review.json();
      expect(data).toHaveProperty("id", 7);
      expect(data).not.toHaveProperty("demoSessionId");

      const other = await fetch(url + "/7", {
        headers: { cookie: AUTH_COOKIE_NAME + "=second" },
      });
      expect(other.status).toBe(404);
    } finally {
      await app.close();
    }
  });
});
