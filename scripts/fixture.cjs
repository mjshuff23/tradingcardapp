const { parseEnv } = require("node:util");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const root = join(__dirname, "..");
const read = (file) => parseEnv(fs.readFileSync(join(root, file), "utf8"));
const backend = read("apps/backend/.env"),
  infra = read(".env"),
  frontend = read("apps/frontend/.env");
const check = (ok, key) =>
  assert.ok(ok, "Unsafe or missing demo setting: " + key);
check(/^tca_demo_[a-z0-9]+$/.test(infra.COMPOSE_PROJECT_NAME), "project");
check((backend.PORT ?? "3001") === "3001", "PORT");
check(
  backend.LOCAL_ONLY === "true" &&
    backend.OCR_PROVIDER === "tesseract" &&
    backend.OCR_LANG === "eng",
  "offline OCR",
);
check(
  frontend.NEXT_PUBLIC_API_URL === "http://localhost:3001" &&
    backend.CORS_ORIGIN === "http://localhost:3000",
  "origins",
);
check(
  infra.POSTGRES_PORT === "5433" &&
    infra.POSTGRES_DB === "tca_demo" &&
    infra.POSTGRES_USER === "demo" &&
    /^[a-f0-9]{64}$/.test(infra.POSTGRES_PASSWORD),
  "postgres",
);
check(
  backend.DATABASE_URL === infra.DATABASE_URL &&
    backend.DATABASE_URL ===
      "postgresql://demo:" +
        infra.POSTGRES_PASSWORD +
        "@127.0.0.1:5433/tca_demo",
  "DATABASE_URL",
);
for (const key of [
  "GARAGE_ADMIN_TOKEN",
  "GARAGE_METRICS_TOKEN",
  "GARAGE_RPC_SECRET",
])
  check(/^[a-f0-9]{64}$/.test(infra[key]), key);
for (const [k, v] of Object.entries({
  S3_ENDPOINT: "http://127.0.0.1:3900",
  S3_CARD_BUCKET: "tca-card",
  S3_PROFILE_BUCKET: "tca-profile",
  S3_REGION: "garage",
}))
  check(infra[k] === v && backend[k] === v, k);
for (const k of ["S3_ACCESS_KEY", "S3_SECRET_KEY"])
  check(backend[k] && backend[k] === infra[k], k);
for (const settings of [infra, backend])
  check(
    !settings.CARD_DISCOVERY || settings.CARD_DISCOVERY === "false",
    "CARD_DISCOVERY",
  );
for (const k of [
  "TARGET_DATABASE_URL",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "GOOGLE_CLOUD_PROJECT",
  "TAVILY_API_KEY",
  "GOOGLE_VISION_API_KEY",
  "OPENAI_API_KEY",
])
  check(!backend[k] && !infra[k], k);
check(
  Object.keys(frontend).every((k) =>
    [
      "NEXT_PUBLIC_API_URL",
      "NEXT_PUBLIC_S3_ENDPOINT",
      "NEXT_PUBLIC_S3_BUCKET",
    ].includes(k),
  ),
  "public variables",
);
// Refuse writes if Compose is stopped or another project owns these ports.
function verifyServices() {
  const { execFileSync } = require("node:child_process");
  const compose = (...args) =>
    execFileSync(
      "docker",
      [
        "compose",
        "-f",
        join(root, "docker-compose.yml"),
        "-p",
        infra.COMPOSE_PROJECT_NAME,
        ...args,
      ],
      {
        cwd: root,
        encoding: "utf8",
        env: { PATH: process.env.PATH, HOME: process.env.HOME },
      },
    ).trim();
  const running = compose("ps", "--status", "running", "--services").split(
    "\n",
  );
  for (const [service, port, external] of [
    ["db", 5432, 5433],
    ["garage", 3900, 3900],
  ]) {
    check(running.includes(service), service + " running");
    const address = compose("port", service, String(port));
    check(address === "127.0.0.1:" + external, service + " port");
  }
}
function owned(pid, name) {
  if (!Number.isSafeInteger(pid) || pid < 2) return false;
  try {
    return fs
      .readFileSync("/proc/" + pid + "/environ", "utf8")
      .split("\0")
      .includes("TCA_INSTANCE=" + infra.COMPOSE_PROJECT_NAME + ":" + name);
  } catch (err) {
    if (err.code === "ENOENT" || err.code === "ESRCH") return false;
    throw err;
  }
}
module.exports = { root, backend, infra, frontend, verifyServices, owned };
if (require.main === module) {
  check(
    backend.S3_ACCESS_KEY !== "change-me" &&
      backend.S3_SECRET_KEY !== "change-me",
    "Garage key",
  );
  console.log(
    "Local endpoints, credentials and provider configuration OK. External keys disabled, validity untested.",
  );
}
