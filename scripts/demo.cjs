const {
  backend,
  frontend,
  infra,
  root,
  verifyServices,
  owned,
} = require("./fixture.cjs");
const fs = require("node:fs");
const { spawn, execFileSync } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const path = require("node:path");
const dir = path.join(root, ".demo");
const project = infra.COMPOSE_PROJECT_NAME;
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  COMPOSE_PROJECT_NAME: project,
  NEXT_TELEMETRY_DISABLED: "1",
  PRISMA_HIDE_UPDATE_MESSAGE: "1",
};
const run = (cmd, args, vars = {}) =>
  execFileSync(cmd, args, {
    cwd: root,
    env: { ...env, ...vars },
    stdio: "inherit",
  });
const compose = (...args) => run("docker", ["compose", "-p", project, ...args]);
// Keep API keys in the backend process only. Offline starts ignore this file.
function searchSettings() {
  if (process.argv[2] !== "online") return {};
  const file = process.argv[3] ?? path.join(dir, "lookup.env");
  const settings = require("node:util").parseEnv(fs.readFileSync(file, "utf8"));
  const selected = { CARD_DISCOVERY: "true" };
  for (const name of ["TAVILY_API_KEY", "GOOGLE_VISION_API_KEY"]) {
    if (settings[name]) selected[name] = settings[name];
  }
  if (Object.keys(selected).length === 1)
    throw Error(
      "Set TAVILY_API_KEY or GOOGLE_VISION_API_KEY in the search settings file.",
    );
  return selected;
}
const apps = [
  [
    "backend",
    ["--require", root + "/scripts/offline.cjs", "dist/main.js"],
    { ...backend, ...searchSettings(), HOST: "127.0.0.1", OCR_CACHE_PATH: dir },
    "http://127.0.0.1:3001/health",
  ],
  [
    "frontend",
    [
      root + "/node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      "3000",
    ],
    frontend,
    "http://127.0.0.1:3000/",
  ],
];
async function stop() {
  for (const [name] of apps) {
    const file = dir + "/" + name + ".pid";
    if (!fs.existsSync(file)) continue;
    const pid = Number(fs.readFileSync(file, "utf8"));
    if (owned(pid, name)) {
      process.kill(pid, "SIGTERM");
      for (let i = 0; i < 100 && owned(pid, name); i++) await delay(100);
      // An idle browser connection can keep the stateless Next server
      // draining after it has stopped listening. Recheck ownership first.
      if (name === "frontend" && owned(pid, name)) {
        process.kill(pid, "SIGKILL");
        for (let i = 0; i < 20 && owned(pid, name); i++) await delay(100);
      }
      if (owned(pid, name)) throw Error("Could not stop " + name);
    }
    fs.unlinkSync(file);
  }
}
async function start() {
  for (const [name, args, vars, url] of apps) {
    const log = fs.openSync(dir + "/" + name + ".log", "a", 0o600);
    const child = spawn(process.execPath, args, {
      cwd: root + "/apps/" + name,
      env: {
        ...env,
        ...vars,
        NODE_ENV: "production",
        TCA_INSTANCE: project + ":" + name,
      },
      stdio: ["ignore", log, log],
      detached: true,
    });
    fs.closeSync(log);
    fs.writeFileSync(dir + "/" + name + ".pid", String(child.pid));
    child.unref();
    for (let i = 0; i < 120; i++) {
      await delay(250);
      if (!owned(child.pid, name))
        throw Error(name + " exited. Inspect private .demo log.");
      try {
        if ((await fetch(url, { signal: AbortSignal.timeout(2500) })).ok) break;
      } catch {}
      if (i === 119) throw Error(name + " readiness timeout");
    }
    console.log(name + " ready at " + url.replace("127.0.0.1", "localhost"));
  }
}
async function main(action) {
  if (!["online", "start", "stop", "restart-apps"].includes(action))
    throw Error("Expected start, online, stop or restart-apps");
  process.umask(0o077);
  fs.mkdirSync(dir, { recursive: true });
  await stop();
  if (action === "stop") return compose("stop", "db", "garage");
  if (action === "start" || action === "online") {
    run("npm", ["run", "infra:up"]);
    compose("up", "-d", "--wait", "--wait-timeout", "90", "db", "garage");
    verifyServices();
    run("bash", ["scripts/demo-storage.sh"]);
    if (backend.S3_ACCESS_KEY === "change-me") {
      return run(process.execPath, [
        "scripts/demo.cjs",
        ...process.argv.slice(2),
      ]);
    }
    run(process.execPath, ["scripts/fixture.cjs"]);
    run("npm", ["run", "db:prepare", "-w", "apps/backend"], backend);
    run(
      "npm",
      ["exec", "-w", "apps/backend", "--", "prisma", "migrate", "status"],
      backend,
    );
    run(
      "npm",
      [
        "exec",
        "-w",
        "apps/backend",
        "--",
        "prisma",
        "migrate",
        "diff",
        "--from-config-datasource",
        "--to-schema",
        "prisma/schema.prisma",
        "--exit-code",
      ],
      backend,
    );
    run(process.execPath, ["scripts/catalog-check.cjs", "seed"]);
    run(process.execPath, ["scripts/catalog-check.cjs", "storage"]);
  }
  try {
    await start();
  } catch (error) {
    await stop();
    throw error;
  }
}
main(process.argv[2]).catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
