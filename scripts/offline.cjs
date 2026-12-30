// Additional process-level guard for the local rehearsal, including OCR workers.
const net = require("node:net");
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const options = typeof first === "object" ? first : undefined;
  const host =
    (options
      ? options.host
      : typeof args[1] === "string"
        ? args[1]
        : undefined) ?? "localhost";
  // Do not let caller-provided DNS override the loopback boundary.
  if (
    options?.lookup ||
    options?.path ||
    (typeof first === "string" && !/^\d+$/.test(first))
  )
    throw Error("Custom network routing disabled");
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
  if (host === "localhost") {
    // Pin both the default host and explicit localhost to a loopback literal.
    const local = options?.family === 6 ? "::1" : "127.0.0.1";
    if (options) {
      options.host = local;
    } else if (typeof args[1] === "string") {
      args[1] = local;
    } else {
      args.splice(1, 0, local);
    }
  }
  return connect.apply(this, args);
};
