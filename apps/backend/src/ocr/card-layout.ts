import {
  isSurnameParticle,
  matchesCopyright,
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
  const uncertain = new Set<string>();
  const confirmed = new Set<string>();
  let tallWords = 0;
  let totalWords = 0;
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
    if (row[0] !== "5" || !text || !(w > 0 && h > 0)) continue;
    if (text.length >= 3) {
      totalWords++;
      if (h > 1.6 * w) tallWords++;
    }
    const number = text.match(/^#(\d{1,6})$/)?.[1];
    if (number) (confidence < 40 ? uncertain : confirmed).add(number);
    if (!(confidence >= 40)) continue;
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
  return {
    words: words.sort((a, b) => a.y - b.y),
    width,
    height,
    sideways: tallWords >= 6 && tallWords * 2 >= totalWords,
    confirmedNumbers: [...confirmed],
    uncertainNumbers: [...uncertain].filter((n) => !confirmed.has(n)),
  };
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

const trailingLabels = new Set(
  (
    "HAWKS CELTICS NETS HORNETS BULLS CAVALIERS MAVERICKS NUGGETS " +
    "PISTONS WARRIORS ROCKETS PACERS CLIPPERS LAKERS GRIZZLIES HEAT BUCKS TIMBERWOLVES " +
    "PELICANS KNICKS THUNDER MAGIC SIXERS SUNS BLAZERS KINGS SPURS RAPTORS JAZZ WIZARDS " +
    "SUPERSONICS SONICS BULLETS"
  ).split(" "),
);

// A front plate is a name directly above a centered position, not a
// free-form sequence of two capitalized words in the photo.
function frontPlayer(groups: Word[][]) {
  const names = new Set<string>();
  for (const line of groups) {
    if (
      line.length !== 2 ||
      !line.every(
        (w) => w.confidence >= 85 && /^[A-Z][A-Z'-]{1,23}$/.test(w.text),
      )
    )
      continue;
    if (
      trailingLabels.has(line[1].text) ||
      hasProduct(parseStructuredCardHints(line.map((w) => w.text).join(" ")))
    )
      continue;
    const [first, last] = line;
    const center = (first.left + last.right) / 2;
    if (
      groups.some(
        ([pos, other]) =>
          !other &&
          pos.confidence >= 80 &&
          /^(?:guard|forward|center|pitcher|catcher|outfielder|infielder)$/i.test(
            pos.text,
          ) &&
          pos.y > first.y &&
          pos.y - first.y < first.height * 2.8 &&
          Math.abs(pos.x - center) < first.height * 1.5,
      )
    )
      names.add(
        line
          .map((w) =>
            w.text.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()),
          )
          .join(" "),
      );
  }
  return names.size === 1 ? [...names][0] : undefined;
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
    let suffix = "";
    let prev = position;
    for (const group of groups) {
      const word = group[0];
      if (word.y <= prev.y) continue;
      if (word.y - prev.y > prev.height * 2.6) break;
      if (Math.abs(word.x - position.x) > position.height * 1.25) continue;
      if (group.length !== 1 || word.confidence < 70) break;
      if (stack.length >= 2 && /^(?:JR|SR|II|III|IV|V)\.?$/.test(word.text)) {
        suffix = " " + word.text.replace(".", "").replace(/R$/, "r");
        break;
      }
      if (
        !/^[A-Z][A-Z'-]{1,23}$/.test(word.text) ||
        /^(?:BORN|DRAFTED|HEIGHT|WEIGHT|COLLEGE|TEAM|YEAR|TOTALS)$/.test(
          word.text,
        )
      )
        break;
      if (stack.length >= 2 && trailingLabels.has(word.text)) break;
      stack.push(word.text);
      prev = word;
    }
    if (stack.length === 2 || stack.length === 3) {
      const parts =
        stack.length === 3 && !isSurnameParticle(stack[1])
          ? [stack[0], stack[2]]
          : stack;
      names.add(
        parts
          .join(" ")
          .toLowerCase()
          .replace(/\b[a-z]/g, (c) => c.toUpperCase()) + suffix,
      );
    }
  }
  return names.size === 1 ? [...names][0] : undefined;
}

// A season can be typeset on its own line immediately above or below a logo.
// Do not read across columns or attach the last row of a statistics table.
function hasStatsOnRow(groups: Word[][], target: Word) {
  return groups.some(
    (group) =>
      Math.abs(group[0].y - target.y) <= target.height * 0.55 &&
      group.some((w) =>
        /^(?:pts|reb|ast|avg|gp|fg|totals|blk|stl|ft)%?$/i.test(w.text),
      ),
  );
}

// Recognize the stacked publisher and optional two-part season on a front
// badge. Never derive a season from one digit pair or a copyright alone.
function frontBadges(groups: Word[][]) {
  const single = groups
    .filter((g) => g.length === 1 && g[0].confidence >= 75)
    .map((g) => g[0]);
  const labels: StructuredCardHints[] = [];
  const digits = single.filter(
    (w) => /^\d\d$/.test(w.text) && !hasStatsOnRow(groups, w),
  );
  for (const upper of single.filter((w) => /^upper$/i.test(w.text))) {
    const aligned = (a: Word, b: Word) =>
      b.y > a.y &&
      b.y - a.y <= Math.max(a.height, b.height) * 1.9 &&
      Math.abs(a.x - b.x) <= Math.max(a.height, b.height);
    const decks = single.filter(
      (w) => /^deck$/i.test(w.text) && aligned(upper, w),
    );
    if (decks.length !== 1) continue;
    const top = digits.filter((w) => aligned(w, upper));
    const bottom = digits.filter((w) => aligned(decks[0], w));
    const season =
      top.length === 1 && bottom.length === 1
        ? top[0].text + "-" + bottom[0].text
        : "";
    labels.push(parseStructuredCardHints("Upper Deck " + season));
  }
  return labels;
}

function stackedSeason(groups: Word[][], product: Word[]) {
  const first = product[0];
  const right = product[product.length - 1].right;
  const nearby = groups.filter(([word, other]) => {
    if (
      other ||
      word.confidence < 70 ||
      !/^(?:19|20)?\d{2}[-/‐‑‒–—−](?:19|20)?\d{2}$/.test(word.text) ||
      hasStatsOnRow(groups, word)
    )
      return false;
    const distance = Math.abs(word.y - first.y);
    return (
      distance > first.height * 0.55 &&
      distance <= Math.max(first.height, word.height) * 1.8 &&
      word.x >= first.left &&
      word.x <= right
    );
  });
  return nearby.length === 1 ? nearby[0][0].text : undefined;
}

function hasProduct(hints: StructuredCardHints) {
  return hints.brands.length > 0 || hints.subsets.length > 0;
}

export function layoutHints(tsv: string, side: "front" | "back") {
  const { words, width, height, uncertainNumbers, confirmedNumbers, sideways } =
    page(tsv);
  if (!words.length || !width || !height) return undefined;
  const groups = segments(words);
  const labels: StructuredCardHints[] =
    side === "front" ? frontBadges(groups) : [];
  const frontDates: StructuredCardHints[] = [];
  const corners = new Set<string>();
  const headings: string[][] = [];
  for (const group of groups) {
    const first = group[0];
    if (
      side === "back" &&
      group.length === 2 &&
      first.y < height * 0.25 &&
      group.every(
        (w) => w.confidence >= 90 && /^[a-z][a-z'-]{2,23}$/i.test(w.text),
      )
    ) {
      headings.push(group.map((w) => w.text));
    }
    if (
      side === "back" &&
      group.length === 1 &&
      first.confidence >= 80 &&
      /^(?:\d{1,3}|[A-Z]\d{1,4})$/.test(first.text) &&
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

    let line = group.map((w) => w.text).join(" ");
    if (
      !/\d/.test(line) &&
      group.length <= 3 &&
      hasProduct(parseStructuredCardHints(line))
    ) {
      const season = stackedSeason(groups, group);
      if (season) line = season + " " + line;
    }
    if (
      !/\d{2}/.test(line) ||
      /\b(?:born|dob|drafted|pts|reb|ast|avg|gp|fg|totals)\b/i.test(line)
    )
      continue;
    const parsed = parseStructuredCardHints(line);
    if (parsed.copyrightYear || (hasProduct(parsed) && parsed.years.length))
      labels.push(parsed);
    else if (
      side === "front" &&
      group.every((word) => word.confidence >= 80) &&
      /^(?:19|20)\d{2}(?:[-/‐‑‒–—−](?:\d{2}|\d{4}))?$/.test(
        line.replace(/\s/g, ""),
      ) &&
      (line.length === 4 || parsed.seasons.length)
    )
      frontDates.push(parsed);
  }
  if (frontDates.length === 1 && !labels.some((label) => label.years.length))
    labels.push(frontDates[0]);
  return {
    heading: headings.length === 1 ? headings[0] : undefined,
    player: side === "back" ? stackedPlayer(groups) : frontPlayer(groups),
    sideways,
    confirmedNumbers,
    number: corners.size === 1 ? [...corners][0] : undefined,
    uncertainNumbers,
    labels,
  };
}

// Reconcile parsed fields only. Coordinates from different OCR resolutions
// never share a page. Sparse identifiers fill gaps in the accepted text pass.
export function combineLayouts(
  sparse: ReturnType<typeof layoutHints>,
  full: ReturnType<typeof layoutHints>,
) {
  if (!sparse || !full) return sparse ?? full;
  return {
    heading: sparse.heading ?? full.heading,
    player: sparse.player ?? full.player,
    number: sparse.number ?? full.number,
    sideways: full.sideways || sparse.sideways,
    confirmedNumbers: [...sparse.confirmedNumbers, ...full.confirmedNumbers],
    uncertainNumbers: full.uncertainNumbers.filter(
      (n) => !sparse.confirmedNumbers.includes(n),
    ),
    labels: [...full.labels, ...sparse.labels],
  };
}

// A clean product date can survive even when only one side produced
// word boxes. Never infer a single release from mixed two-sided text.
function unambiguousReleaseDate(text: string, hints: StructuredCardHints) {
  if (
    /\b(?:born|birth|dob|drafted|record|pts|reb|ast|avg|gp|fg|totals|stats|all[- ]star|mvp|award|named)\b/i.test(
      text,
    )
  )
    return false;
  if (hints.seasons.length) {
    return (
      hints.seasons.length === 1 &&
      (hasProduct(hints) ||
        /^(?:19|20)\d\d\s*[-/‐‑‒–—−]\s*(?:(?:19|20)?\d\d)(?:\s+(?:basketball|baseball|football|hockey|soccer))?$/i.test(
          text.trim(),
        )) &&
      hints.years.every((year) => matchesCopyright(hints.seasons[0], year))
    );
  }
  return (
    hints.years.length === 1 &&
    (hasProduct(hints) || text.trim() === String(hints.years[0]))
  );
}

export function mergeLayoutHints(
  raw: StructuredCardHints,
  front?: ReturnType<typeof layoutHints>,
  back?: ReturnType<typeof layoutHints>,
  frontText = "",
  backText = "",
): StructuredCardHints {
  const frontLabels = [...(front?.labels ?? [])];
  const backLabels = [...(back?.labels ?? [])];
  const frontHints = parseStructuredCardHints(frontText);
  if (
    !raw.copyrightYear &&
    ![...frontLabels, ...backLabels].some((label) => label.years.length)
  ) {
    if (unambiguousReleaseDate(frontText, frontHints)) {
      frontLabels.push(frontHints);
    } else if ((!back || back.sideways) && backText) {
      // Upright column boundaries cannot validate a sideways footer. A
      // complete product date can still survive in clean text.
      const backHints = parseStructuredCardHints(backText);
      if (hasProduct(backHints) && unambiguousReleaseDate(backText, backHints))
        backLabels.push(backHints);
    }
  }
  const face = [...new Set(frontLabels.flatMap((h) => h.seasons))];
  const frontSeason = face.length === 1 ? face[0] : undefined;
  // Region-only reads lack page coordinates. Preserve their original hints
  // unless the front text independently establishes the release.
  if (!front && !back && !frontSeason) return raw;

  const labels = [...frontLabels, ...backLabels];
  const copyrightYear =
    labels.find((h) => h.copyrightYear)?.copyrightYear ?? raw.copyrightYear;
  // A low-confidence hash in the full read can otherwise override an
  // isolated corner. Keep the debug text and legible insert IDs intact.
  const numbers = raw.cardNumbers.filter(
    (n) =>
      frontHints.cardNumbers.includes(n) ||
      !back?.number ||
      !back.uncertainNumbers.includes(n),
  );
  const seasons = [...new Set(labels.flatMap((h) => h.seasons))];
  const player = back?.player ?? front?.player;
  const years = [...new Set(labels.flatMap((h) => h.years))];
  return {
    ...raw,
    ...(player ? { player } : {}),
    cardNumbers: numbers.length || !back?.number ? numbers : [back.number],
    brands: [...new Set([...labels.flatMap((h) => h.brands), ...raw.brands])],
    subsets: [
      ...new Set([...labels.flatMap((h) => h.subsets), ...raw.subsets]),
    ],
    ...(copyrightYear ? { copyrightYear } : {}),
    years: copyrightYear ? [copyrightYear] : years,
    seasons: copyrightYear
      ? seasons.filter((s) => matchesCopyright(s, copyrightYear))
      : seasons,
    ...(frontSeason
      ? {
          frontSeason,
          seasons: [frontSeason],
          years: [
            Number(frontSeason.slice(0, 4)),
            Number(frontSeason.slice(0, 4)) + 1,
          ],
        }
      : {}),
  };
}
