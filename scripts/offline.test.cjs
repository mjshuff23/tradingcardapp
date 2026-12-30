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
