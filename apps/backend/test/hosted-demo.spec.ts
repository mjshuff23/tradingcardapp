import type { ExecutionContext } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { AuthenticatedRequest } from "../src/auth/authenticated-request.type";
import { AuthService } from "../src/auth/auth.service";
import { DEFAULT_LOCAL_USER } from "../src/common/catalog-normalization.util";
import { LookupService } from "../src/lookup/lookup.service";
import type { PrismaService } from "../src/prisma/prisma.service";
import { HostedScanGuard } from "../src/scan/hosted-scan.guard";
import type { StorageService } from "../src/storage/storage.service";

describe("Hosted demo", () => {
  const origin = "https://cards.example.org";
  const db = {
    user: { upsert: jest.fn().mockResolvedValue(DEFAULT_LOCAL_USER) },
    session: { findUnique: jest.fn().mockResolvedValue({ id: "session-a" }) },
    scanJob: { findFirst: jest.fn() },
  };
  const prisma = db as unknown as PrismaService;
  const auth = new AuthService(prisma, {} as StorageService);
  function context(scanId?: string) {
    const request = {
      method: scanId ? "GET" : "POST",
      params: { scanId },
      currentUser: DEFAULT_LOCAL_USER,
      sessionToken: "valid-token",
    } as unknown as AuthenticatedRequest;
    return {
      request,
      ctx: {
        switchToHttp: () => ({ getRequest: () => request }),
      } as ExecutionContext,
    };
  }
  beforeEach(() => {
    jest.clearAllMocks();
    jest.replaceProperty(process, "env", {
      ...process.env,
      NODE_ENV: "production",
      LOCAL_ONLY: "false",
      HOSTED_DEMO_ORIGIN: origin,
      CORS_ORIGIN: origin,
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it("requires the configured HTTPS origin for guest login", async () => {
    await expect(auth.demoLogin(origin)).resolves.toEqual(DEFAULT_LOCAL_USER);
    await expect(auth.demoLogin("http://localhost:3000")).rejects.toMatchObject(
      { status: 404 },
    );
    await expect(auth.demoLogin(undefined)).rejects.toMatchObject({
      status: 404,
    });
    process.env.CORS_ORIGIN = "https://different.example.org";
    expect(auth.demoLoginAvailable()).toBe(false);
    process.env.CORS_ORIGIN = process.env.HOSTED_DEMO_ORIGIN =
      "http://cards.example.org";
    expect(auth.demoLoginAvailable()).toBe(false);
  });

  it("uses the database session ID and restricts access to that session", async () => {
    const guard = new HostedScanGuard(prisma);
    const { ctx, request } = context();
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(request.demoSessionId).toBe("session-a");
    db.scanJob.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 7 });
    await expect(guard.canActivate(context("7").ctx)).rejects.toMatchObject({
      status: 404,
    });
    expect(db.scanJob.findFirst).toHaveBeenCalledWith({
      where: {
        id: 7,
        userId: DEFAULT_LOCAL_USER.id,
        demoSessionId: "session-a",
      },
      select: { id: true },
    });
    await expect(guard.canActivate(context("7").ctx)).resolves.toBe(true);
  });

  it("limits scan creation per minute and hour and recovers as uploads expire", async () => {
    jest.useFakeTimers();
    const guard = new HostedScanGuard(prisma);
    const { ctx } = context();
    for (let minute = 0; minute < 10; minute++) {
      for (let n = 0; n < 6; n++) await guard.canActivate(ctx);
      await expect(guard.canActivate(ctx)).rejects.toMatchObject({
        status: 429,
      });
      jest.advanceTimersByTime(60000);
    }
    await expect(guard.canActivate(ctx)).rejects.toMatchObject({ status: 429 });
    jest.advanceTimersByTime(50 * 60000);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });

  it("can offer a deliberate web query while leaving automatic scan lookups off", () => {
    const lookup = new LookupService(
      new ConfigService({
        LOOKUP_PROVIDERS: "none",
        CARD_DISCOVERY: "true",
        TAVILY_API_KEY: "fake",
      }),
    );
    expect(lookup.getActiveProviders()).toEqual([]);
    expect(lookup.discoveryProviders()).toEqual(["tavily"]);
  });
});
