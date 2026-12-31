import { NotFoundException } from "@nestjs/common";
import { AuthService } from "../src/auth/auth.service";
import { DEFAULT_LOCAL_USER } from "../src/common/catalog-normalization.util";
import { PrismaService } from "../src/prisma/prisma.service";
import { StorageService } from "../src/storage/storage.service";

describe("Local demo sign-in", () => {
  const origin = "http://localhost:3000";
  const user = {
    findUnique: jest.fn().mockResolvedValue(DEFAULT_LOCAL_USER),
    upsert: jest.fn().mockResolvedValue(DEFAULT_LOCAL_USER),
  };
  const session = {
    findUnique: jest.fn().mockResolvedValue({
      user: DEFAULT_LOCAL_USER,
      expiresAt: new Date(Date.now() + 86400000),
    }),
  };
  const auth = new AuthService(
    { user, session } as unknown as PrismaService,
    {} as StorageService,
  );
  beforeEach(() => {
    jest.clearAllMocks();
    jest.replaceProperty(process, "env", {
      ...process.env,
      HOST: "127.0.0.1",
      LOCAL_ONLY: "true",
      TCA_INSTANCE: "tca_demo_check:backend",
      DATABASE_URL: "postgresql://demo@127.0.0.1:5433/tca_demo",
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it("uses only the reserved guest identity", async () => {
    await expect(auth.demoLogin(origin)).resolves.toEqual(DEFAULT_LOCAL_USER);
    expect(user.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: DEFAULT_LOCAL_USER.id },
        create: DEFAULT_LOCAL_USER,
        update: expect.objectContaining({
          username: DEFAULT_LOCAL_USER.username,
          email: DEFAULT_LOCAL_USER.email,
          passwordHash: DEFAULT_LOCAL_USER.passwordHash,
          pfpOriginalImageKey: null,
          pfpThumbnailImageKey: null,
        }),
      }),
    );
    await expect(auth.findUserBySessionToken("test")).resolves.toEqual(
      DEFAULT_LOCAL_USER,
    );
    await expect(
      auth.login({ email: DEFAULT_LOCAL_USER.email, password: "unused" }),
    ).rejects.toMatchObject({ status: 401 });
  });
  it("does not expose or fetch external profile images offline", async () => {
    const pfpUrl = "https://example.org/photo.jpg";
    const fetch = jest
      .spyOn(global, "fetch")
      .mockRejectedValue(new Error("unexpected fetch"));
    expect(
      auth.toAuthUserDto({ ...DEFAULT_LOCAL_USER, pfpUrl } as never).pfpUrl,
    ).toBeNull();
    user.findUnique.mockResolvedValueOnce({
      ...DEFAULT_LOCAL_USER,
      pfpThumbnailImageKey: pfpUrl,
    });
    await expect(
      auth.getProfileImage(DEFAULT_LOCAL_USER.id),
    ).rejects.toMatchObject({ status: 404 });
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each([undefined, "https://example.com", "http://localhost:9123"])(
    "rejects origin %s",
    async (value) => {
      await expect(auth.demoLogin(value)).rejects.toThrow(NotFoundException);
      expect(user.upsert).not.toHaveBeenCalled();
    },
  );
  it.each(["HOST", "LOCAL_ONLY", "TCA_INSTANCE", "DATABASE_URL"])(
    "fails closed without %s even for an existing session",
    async (key) => {
      delete process.env[key];
      await expect(auth.demoLogin(origin)).rejects.toThrow(NotFoundException);
      await expect(auth.findUserBySessionToken("test")).resolves.toBeNull();
      expect(user.upsert).not.toHaveBeenCalled();
    },
  );
});
