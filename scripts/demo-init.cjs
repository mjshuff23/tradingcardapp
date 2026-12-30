// Run once from a clean worktree. Never source the caller's env files.
const fs = require("node:fs");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const secret = () => randomBytes(32).toString("hex");
const project = "tca_demo_" + secret().slice(0, 10);
for (const folder of [".", "apps/backend", "apps/frontend"]) {
  if (
    fs
      .readdirSync(folder)
      .some((n) => n.startsWith(".env") && n !== ".env.example") ||
    fs.existsSync("garage.toml")
  )
    throw Error("Use a fresh worktree without existing env or Garage files.");
}
for (const command of ["volume", "network"]) {
  if (
    execFileSync("docker", [command, "ls", "-q", "--filter", "name=" + project])
      .length
  )
    throw Error("Project already exists");
}
const password = secret();
const storage = {
  S3_ENDPOINT: "http://127.0.0.1:3900",
  S3_REGION: "garage",
  S3_BUCKET: "tca-card",
  S3_CARD_BUCKET: "tca-card",
  S3_PROFILE_BUCKET: "tca-profile",
  S3_ACCESS_KEY: "change-me",
  S3_SECRET_KEY: "change-me",
  DATABASE_URL: "postgresql://demo:" + password + "@127.0.0.1:5433/tca_demo",
};
function write(file, values) {
  fs.writeFileSync(
    file,
    Object.entries(values)
      .map(([k, v]) => k + "=" + v + "\n")
      .join(""),
    { flag: "wx", mode: 0o600 },
  );
}
write(".env", {
  ...storage,
  POSTGRES_USER: "demo",
  POSTGRES_DB: "tca_demo",
  POSTGRES_PORT: 5433,
  POSTGRES_PASSWORD: password,
  COMPOSE_PROJECT_NAME: project,
  GARAGE_RPC_SECRET: secret(),
  GARAGE_ADMIN_TOKEN: secret(),
  GARAGE_METRICS_TOKEN: secret(),
});
write("apps/backend/.env", {
  ...storage,
  PORT: 3001,
  CORS_ORIGIN: "http://localhost:3000",
  LOCAL_ONLY: true,
  OCR_PROVIDER: "tesseract",
  OCR_LANG: "eng",
});
write("apps/frontend/.env", { NEXT_PUBLIC_API_URL: "http://localhost:3001" });
console.log(
  "Created isolated settings. Run npm run demo:start after building.",
);
