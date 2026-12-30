// Additional process-level guard for the local rehearsal, including OCR workers.
const net = require("node:net");
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof first === "object" ? first.host : args[1];
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
    console.error("Blocked outbound TCP in local rehearsal");
    throw Error("External network disabled");
  }
  return connect.apply(this, args);
};
