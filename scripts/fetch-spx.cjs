// Separate online step. No application environment, database or uploads.
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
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
        try {
          readPhoto(card, side);
          continue;
        } catch (error) {
          if (error.code) throw error;
          console.warn("Replacing damaged cache entry", name);
        }
      }
      const url = "https://imhcollection.com/1996SPX/" + name;
      const response = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw Error(name + " HTTP " + response.status);
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > 10 * 1024 * 1024) throw Error("Oversized photo " + name);
        chunks.push(chunk);
      }
      const bytes = verifyPhoto(card, side, Buffer.concat(chunks));
      const temporary = out + "." + randomUUID();
      try {
        fs.writeFileSync(temporary, bytes, { flag: "wx", mode: 0o600 });
        fs.renameSync(temporary, out);
      } finally {
        fs.rmSync(temporary, { force: true });
      }
      await wait(350);
    }
    console.log(card.number, card.player);
  }
}
download().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
