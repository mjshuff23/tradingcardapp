const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const cards = require("./spx-1996.json");
const dir = path.join(__dirname, "../.demo/spx");

function filename(card, side) {
  return card.number.padStart(3, "0") + (side === "front" ? "A" : "B") + ".jpg";
}

function verifyPhoto(card, side, bytes) {
  if (createHash("sha256").update(bytes).digest("hex") !== card[side])
    throw Error(
      "Scan changed, review before importing: " + filename(card, side),
    );
  return bytes;
}

function readPhoto(card, side) {
  const file = path.join(dir, filename(card, side));
  if (!fs.existsSync(file))
    throw Error("Missing " + file + ". Run npm run demo:fetch-spx first.");
  return verifyPhoto(card, side, fs.readFileSync(file));
}

module.exports = { cards, dir, filename, verifyPhoto, readPhoto };
