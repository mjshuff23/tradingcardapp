import {
  parseStructuredCardHints,
  StructuredCardHints,
} from "../common/card-hints.util";

type Word = {
  text: string;
  left: number;
  right: number;
  x: number;
  y: number;
  height: number;
  confidence: number;
};

// Coordinates only have meaning within a single uncropped OCR attempt.
function page(tsv: string) {
  const words: Word[] = [];
  let width = 0;
  let height = 0;
  for (const line of tsv.split("\n")) {
    const row = line.split("\t");
    const [left, top, w, h, confidence] = row.slice(6, 11).map(Number);
    if (row[0] === "1") {
      width = w;
      height = h;
    }
    const text = row[11]?.trim();
    if (row[0] !== "5" || !text || !(w > 0 && h > 0 && confidence >= 40))
      continue;
    words.push({
      text,
      left,
      right: left + w,
      x: left + w / 2,
      y: top + h / 2,
      height: h,
      confidence,
    });
  }
  return { words: words.sort((a, b) => a.y - b.y), width, height };
}

// Tesseract may interleave two columns or put each token in a separate block.
// Group by baseline proximity, splitting a row at large horizontal gaps.
function segments(words: Word[]) {
  const rows: Word[][] = [];
  for (const word of words) {
    const row = rows[rows.length - 1];
    if (row && word.y - row[0].y <= Math.min(word.height, row[0].height) * 0.55)
      row.push(word);
    else rows.push([word]);
  }
  const groups: Word[][] = [];
  for (const row of rows) {
    let last: Word | undefined;
    for (const word of row.sort((a, b) => a.left - b.left)) {
      if (
        !last ||
        word.left - last.right > Math.max(word.height, last.height) * 2
      )
        groups.push([]);
      groups[groups.length - 1].push(word);
      last = word;
    }
  }
  return groups;
}

function stackedPlayer(groups: Word[][]) {
  const names = new Set<string>();
  for (const [position] of groups) {
    if (
      !/^(?:guard|forward|center|pitcher|catcher|outfielder|infielder)$/i.test(
        position.text,
      )
    )
      continue;
    const stack: string[] = [];
    let prev = position;
    for (const group of groups) {
      const word = group[0];
      if (word.y <= prev.y) continue;
      if (word.y - prev.y > prev.height * 2.6) break;
      if (Math.abs(word.x - position.x) > position.height * 1.25) continue;
      if (
        group.length !== 1 ||
        word.confidence < 70 ||
        !/^[A-Z][A-Z'-]{1,23}$/.test(word.text) ||
        /^(?:BORN|DRAFTED|HEIGHT|WEIGHT|COLLEGE|TEAM|YEAR|TOTALS)$/.test(
          word.text,
        )
      )
        break;
      stack.push(word.text);
      prev = word;
    }
    if (stack.length === 2 || stack.length === 3) {
      names.add(
        [stack[0], stack[stack.length - 1]]
          .join(" ")
          .toLowerCase()
          .replace(/\b[a-z]/g, (c) => c.toUpperCase()),
      );
    }
  }
  return names.size === 1 ? [...names][0] : undefined;
}

export function layoutHints(tsv: string, side: "front" | "back") {
  const { words, width, height } = page(tsv);
  if (!words.length || !width || !height) return undefined;
  const groups = segments(words);
  const labels: StructuredCardHints[] = [];
  const corners = new Set<string>();
  for (const group of groups) {
    const first = group[0];
    if (
      side === "back" &&
      group.length === 1 &&
      first.confidence >= 80 &&
      /^\d{1,3}$/.test(first.text) &&
      first.y < height * 0.16 &&
      (first.x < width * 0.18 || first.x > width * 0.82) &&
      !words.some(
        (other) =>
          other !== first &&
          Math.abs(other.x - first.x) < first.height * 2 &&
          Math.abs(other.y - first.y) < first.height * 1.8,
      )
    )
      corners.add(first.text);

    const line = group.map((w) => w.text).join(" ");
    if (
      !/\d{2}/.test(line) ||
      /\b(?:born|dob|drafted|pts|reb|ast|avg|gp|fg|totals)\b/i.test(line)
    )
      continue;
    const parsed = parseStructuredCardHints(line);
    if (parsed.copyrightYear || (parsed.brands.length && parsed.years.length))
      labels.push(parsed);
  }
  return {
    player: side === "back" ? stackedPlayer(groups) : undefined,
    number: corners.size === 1 ? [...corners][0] : undefined,
    labels,
  };
}

export function mergeLayoutHints(
  raw: StructuredCardHints,
  front?: ReturnType<typeof layoutHints>,
  back?: ReturnType<typeof layoutHints>,
): StructuredCardHints {
  if (!front && !back) return raw;
  const labels = [...(front?.labels ?? []), ...(back?.labels ?? [])];
  const copyrightYear =
    labels.find((h) => h.copyrightYear)?.copyrightYear ?? raw.copyrightYear;
  const seasons = [...new Set(labels.flatMap((h) => h.seasons))];
  const years = [...new Set(labels.flatMap((h) => h.years))];
  return {
    ...raw,
    ...(back?.player ? { player: back.player } : {}),
    cardNumbers:
      raw.cardNumbers.length || !back?.number ? raw.cardNumbers : [back.number],
    brands: [...new Set([...labels.flatMap((h) => h.brands), ...raw.brands])],
    ...(copyrightYear ? { copyrightYear } : {}),
    years: copyrightYear ? [copyrightYear] : years,
    seasons: copyrightYear
      ? seasons.filter((s) => s.startsWith(copyrightYear + "-"))
      : seasons,
  };
}
