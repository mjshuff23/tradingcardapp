// Separate online step. No application environment, database or uploads.
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { cards, dir, filename, verifyPhoto, readPhoto } = require("./spx.cjs");

async function download() {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const card of cards) {
    for (const side of ["front", "back"]) {
      const name = filename(card, side);
      const out = path.join(dir, name);
      if (fs.existsSync(out)) {
        readPhoto(card, side);
        continue;
      }
      const url = "https://imhcollection.com/1996SPX/" + name;
      const response = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw Error(name + " HTTP " + response.status);
      const bytes = verifyPhoto(
        card,
        side,
        Buffer.from(await response.arrayBuffer()),
      );
      fs.writeFileSync(out, bytes, { flag: "wx", mode: 0o600 });
      await wait(350);
    }
    console.log(card.number, card.player);
  }
}
download().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
