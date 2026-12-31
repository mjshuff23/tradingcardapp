const { test } = require("node:test");
const assert = require("node:assert/strict");
const net = require("node:net");

// Stub the transport before loading the preload script. No network or real credentials.
test("only a configured demo backend can use its search provider over HTTPS", (t) => {
  const original = net.Socket.prototype.connect;
  const env = process.env;
  t.after(() => {
    net.Socket.prototype.connect = original;
    process.env = env;
  });
  t.mock.method(console, "error", () => {});
  const connect = t.mock.fn(() => "allowed");
  net.Socket.prototype.connect = connect;
  process.env = {};
  require("./offline.cjs");
  const socket = new net.Socket();
  const options = { host: "api.tavily.com", port: 443 };
  const blocked = (input) =>
    assert.throws(() => socket.connect(input), /disabled/);
  assert.equal(
    socket.connect(3001, () => {}),
    "allowed",
  );
  assert.equal(socket.connect({ port: 3001 }), "allowed");
  blocked({ host: "localhost", port: 3001, lookup: () => {} });
  blocked(options);
  process.env.CARD_DISCOVERY = "true";
  process.env.TCA_INSTANCE = "tca_demo_test:backend";
  blocked(options);
  process.env.TAVILY_API_KEY = "fixture";
  assert.equal(socket.connect(options), "allowed");
  blocked({ ...options, port: 80 });
  blocked({ ...options, host: "example.org" });
  const vision = { ...options, host: "vision.googleapis.com" };
  blocked(vision);
  process.env.GOOGLE_VISION_API_KEY = "fixture";
  assert.equal(socket.connect(vision), "allowed");
  process.env.TCA_INSTANCE = "tca_demo_test:frontend";
  blocked(options);
  process.env.TCA_INSTANCE = "tca_demo_test:backend";
  process.env.CARD_DISCOVERY = "false";
  blocked(options);
  assert.equal(connect.mock.callCount(), 4);
});

test("regenerating the same Garage config preserves the Docker bind mount", (t) => {
  const fs = require("node:fs");
  const path = require("node:path");
  const { execFileSync } = require("node:child_process");
  const dir = fs.mkdtempDisposableSync(
    path.join(require("node:os").tmpdir(), "garage-"),
  );
  t.after(() => dir.remove());
  const script = path.join(dir.path, "scripts/generate-garage-config.js");
  const output = path.join(dir.path, "garage.toml");
  fs.mkdirSync(path.dirname(script));
  fs.copyFileSync(path.join(__dirname, "generate-garage-config.js"), script);
  fs.writeFileSync(
    path.join(dir.path, "garage.toml.template"),
    'token = "${TEST_TOKEN}"',
  );
  const generate = (token) =>
    execFileSync(process.execPath, [script], { env: { TEST_TOKEN: token } });

  generate("first");
  const mounted = fs.statSync(output);
  generate("first");
  assert.equal(fs.statSync(output).ino, mounted.ino);
  generate("rotated");
  assert.equal(fs.readFileSync(output, "utf8"), 'token = "rotated"');
  if (process.platform !== "win32") {
    fs.chmodSync(output, 0o644);
    generate("rotated");
    assert.equal(fs.statSync(output).mode & 0o777, 0o600);
  }
});

test("Railway staging reports usage when the destination is missing", () => {
  const { spawnSync } = require("node:child_process");
  const result = spawnSync("bash", ["infra/railway/stage.sh", "backend"], {
    cwd: require("node:path").resolve(__dirname, ".."),
    encoding: "utf8",
  });
  assert.ifError(result.error);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /destination directory/);
});
