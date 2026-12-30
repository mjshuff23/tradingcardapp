// Additional process-level guard for the local rehearsal, including OCR workers.
const net = require("node:net");
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof first === "object" ? first.host : args[1];
  const allowSearch =
    process.env.CARD_DISCOVERY === "true" &&
    /^tca_demo_[a-z0-9]+:backend$/.test(process.env.TCA_INSTANCE ?? "") &&
    Number(first?.port ?? first) === 443 &&
    ((host === "api.tavily.com" && process.env.TAVILY_API_KEY) ||
      (host === "vision.googleapis.com" && process.env.GOOGLE_VISION_API_KEY));
  if (!allowSearch && !["127.0.0.1", "localhost", "::1"].includes(host)) {
    console.error("Blocked outbound TCP in local rehearsal");
    throw Error("External network disabled");
  }
  return connect.apply(this, args);
};
