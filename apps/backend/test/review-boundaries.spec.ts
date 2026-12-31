import sharp from "sharp";
import { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import { AuthService } from "../src/auth/auth.service";
import { AUTH_COOKIE_NAME } from "../src/auth/auth.constants";
import { RequireSessionGuard } from "../src/auth/require-session.guard";
import { CatalogIndexService } from "../src/catalog/catalog-index.service";
import { TitleNormalizationService } from "../src/catalog/title-normalization.service";
import { DEFAULT_LOCAL_USER } from "../src/common/catalog-normalization.util";
import { LookupService } from "../src/lookup/lookup.service";
import { LinkPreviewService } from "../src/scan/link-preview.service";
import { ScanEnrichmentService } from "../src/scan/scan-enrichment.service";
import { ScanController } from "../src/scan/scan.controller";
import { OcrService } from "../src/ocr/ocr.service";

const config = (values: Record<string, string>) =>
  ({ get: (key: string) => values[key] }) as ConfigService;

describe("Runtime boundaries", () => {
  beforeEach(() => {
    jest.replaceProperty(process, "env", {
      ...process.env,
      LOCAL_ONLY: "true",
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it("skips outbound lookups, previews and AI refinement offline", async () => {
    const fetch = jest
      .spyOn(global, "fetch")
      .mockRejectedValue(Error("unexpected call"));
    const lookup = new LookupService(
      config({
        LOOKUP_PROVIDERS: "google_vision,duckduckgo",
        GOOGLE_VISION_API_KEY: "fixture",
      }),
    );
    expect(lookup.getActiveProviders()).toEqual([]);
    expect(await lookup.lookup({} as never)).toEqual({ corpus: "", hints: [] });
    const enrichment = new ScanEnrichmentService(
      {} as never,
      config({
        TAVILY_API_KEY: "fixture",
        CARD_METADATA_ENRICHMENT_PROVIDER_ORDER: "tavily,duckduckgo",
      }),
      {} as never,
    );
    expect(enrichment["getProviderOrder"]()).toEqual([]);
    const links = new LinkPreviewService();
    expect(await links.getPreviewImage("https://example.org")).toBeNull();
    expect(links.shouldProxyPreviewImage("https://i.ebayimg.com/x")).toBe(
      false,
    );
    const titles = new TitleNormalizationService(
      config({
        TITLE_NORMALIZER_AI_ENABLED: "true",
        OPENAI_API_KEY: "test",
        TITLE_NORMALIZER_AI_MODEL: "mock",
      }),
    );
    const refine = jest
      .spyOn(titles as any, "refineWithAi")
      .mockResolvedValue(null);
    await titles.normalize("unknown");
    expect(refine).not.toHaveBeenCalled();
    process.env.LOCAL_ONLY = "false";
    await titles.normalize("unknown");
    expect(enrichment["getProviderOrder"]()).toEqual(["tavily", "duckduckgo"]);
    expect(refine).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("stops a local rehearsal before a 26th provider request", async () => {
    const service = new LookupService(
      config({ CARD_DISCOVERY: "true", TAVILY_API_KEY: "fixture" }),
    );
    const fetch = jest
      .spyOn(global, "fetch")
      .mockImplementation(async () => Response.json({ results: [] }));
    for (let i = 0; i < 25; i++) await service.discover("tavily", "example");
    await expect(service.discover("tavily", "example")).rejects.toThrow(
      /demo search limit/i,
    );
    expect(fetch).toHaveBeenCalledTimes(25);
  });

  it("replaces noisy front text with the accepted TSV words", async () => {
    const ocr = new OcrService(config({}));
    const row = (value: string, confidence: number) =>
      ["5", 0, 0, 0, 0, 0, 0, 0, 0, 0, confidence, value].join("\t");
    const worker = {
      recognize: async () => ({
        data: {
          text: "noise",
          confidence: 40,
          tsv: [row("Michael", 60), row("noise", 59), row("Jordan", 95)].join(
            "\n",
          ),
        },
      }),
    };
    await expect(
      ocr["runAttempt"](
        worker as never,
        Buffer.alloc(0),
        "front:1",
        "6" as never,
      ),
    ).resolves.toMatchObject({ text: "Michael Jordan" });
  });

  it("keeps the sparse back identifiers alongside the regular read", async () => {
    const ocr = new OcrService(config({}));
    const buffer = await sharp({
      create: { width: 16, height: 16, channels: 3, background: "white" },
    })
      .png()
      .toBuffer();
    jest.spyOn(ocr as any, "getWorker").mockResolvedValue({});
    jest
      .spyOn(ocr as any, "createImageVariants")
      .mockResolvedValue([{ name: "fixture", buffer }]);
    jest
      .spyOn(ocr as any, "runAttempt")
      .mockResolvedValueOnce({ text: "MJ-22 Upper Deck irrelevant ©2001" })
      .mockResolvedValue({ quality: 1, text: "Michael Jordan" });
    expect((await ocr["extractTextFromSingleImage"](buffer, "back")).text).toBe(
      "MJ-22 upper deck ©2001 Michael Jordan",
    );
  });

  it("caps paid discovery and allows requests again after an hour", async () => {
    process.env.LOCAL_ONLY = "false";
    const lookup = new LookupService(
      config({ CARD_DISCOVERY: "true", TAVILY_API_KEY: "fixture" }),
    );
    const fetch = jest
      .spyOn(global, "fetch")
      .mockImplementation(async () => Response.json({ results: [] }));
    const clock = jest.spyOn(Date, "now").mockReturnValue(1000);
    for (let n = 0; n < 5; n++) await lookup.discover("tavily", "test");
    await expect(lookup.discover("tavily", "test")).rejects.toMatchObject({
      status: 429,
    });
    expect(fetch).toHaveBeenCalledTimes(5);
    for (let n = 0; n < 20; n++)
      await lookup.discover("tavily", "test", undefined, String(n));
    await expect(
      lookup.discover("tavily", "test", undefined, "fresh-user"),
    ).rejects.toMatchObject({
      status: 429,
    });
    expect(fetch).toHaveBeenCalledTimes(25);
    clock.mockReturnValue(3601000);
    await lookup.discover("tavily", "test");
    expect(fetch).toHaveBeenCalledTimes(26);
  });

  it("keeps front OCR when the confidence filter drops every word", async () => {
    const worker = {
      recognize: jest.fn().mockResolvedValue({
        data: {
          text: "Michael Jordan",
          confidence: 41,
          tsv: "5\t0\t0\t0\t0\t0\t0\t0\t0\t0\t40\tMichael",
        },
      }),
    };
    const ocr = new OcrService(config({ OCR_LANG: "fra" }));
    await expect(ocr["getWorker"]()).rejects.toThrow("OCR_LANG=eng");
    expect(
      await ocr["runAttempt"](
        worker as never,
        Buffer.alloc(0),
        "front:1",
        "6" as never,
      ),
    ).toMatchObject({ text: "Michael Jordan" });
  });

  it("drops failed, non-HTML and unreachable enrichment pages", async () => {
    const service = new ScanEnrichmentService(
      {} as never,
      config({}),
      {} as never,
    );
    const fetch = jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ card: "unexpected" }))
      .mockRejectedValueOnce(new Error("connection failed"));
    for (let attempt = 0; attempt < 3; attempt++) {
      await expect(
        service["fetchPageEvidence"]("https://example.org/card"),
      ).resolves.toBeNull();
    }
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("keeps source preview responses private", async () => {
    const image = { contentType: "image/jpeg", buffer: Buffer.from("data") };
    const controller = new ScanController(
      { getCandidatePreviewImage: async () => image } as never,
      {} as never,
    );
    const response = { setHeader: jest.fn(), send: jest.fn() };
    await controller.getCandidatePreviewImage(
      2,
      3,
      "https://example.org",
      DEFAULT_LOCAL_USER as never,
      response as never,
    );
    expect(response.setHeader).toHaveBeenCalledWith(
      "Cache-Control",
      "private, no-store",
    );
    expect(response.send).toHaveBeenCalledWith(image.buffer);
  });

  it("requires explicit opt-in for demo routes", async () => {
    const auth = {
      findUserBySessionToken: jest.fn().mockResolvedValue(DEFAULT_LOCAL_USER),
    } as unknown as AuthService;
    const guard = new RequireSessionGuard(auth, new Reflector());
    const req = { cookies: { [AUTH_COOKIE_NAME]: "test" } };
    const context = (controller: unknown) =>
      ({
        getHandler: () => function handler() {},
        getClass: () => controller,
        switchToHttp: () => ({ getRequest: () => req }),
      }) as never;
    await expect(
      guard.canActivate(context(class Private {})),
    ).rejects.toMatchObject({ status: 403 });
    await expect(guard.canActivate(context(ScanController))).resolves.toBe(
      true,
    );
    expect(req).toHaveProperty("currentUser", DEFAULT_LOCAL_USER);
    const collector = { id: "collector" };
    jest
      .mocked(auth.findUserBySessionToken)
      .mockResolvedValueOnce(collector as never);
    await expect(guard.canActivate(context(class Private {}))).resolves.toBe(
      true,
    );
    expect(req).toHaveProperty("currentUser", collector);
  });

  it("preserves both existing nodes for a demo scan and updates personal scans", async () => {
    const db = {
      cardSet: { upsert: jest.fn().mockResolvedValue({ id: 7 }) },
      cardDefinition: { upsert: jest.fn() },
    };
    const index = new CatalogIndexService(db as never);
    const data = {
      name: "Jordan",
      brand: "Upper Deck",
      setName: "SPx",
      year: 1996,
      cardNumber: "8",
    };
    for (const preserveExisting of [true, false]) {
      await index.upsertCatalogNodes(data, db as never, { preserveExisting });
      for (const model of Object.values(db)) {
        const { update, create } = model.upsert.mock.calls.at(-1)![0];
        expect(Object.keys(create).length).toBeGreaterThan(0);
        expect(Object.keys(update).length === 0).toBe(preserveExisting);
      }
    }
  });
});
