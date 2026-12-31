import { extractExplicitCardNumbers } from "./catalog-normalization.util";
import { normalizeText } from "./normalize.util";

export type StructuredCardHints = {
  player?: string;
  frontSeason?: string;
  years: number[];
  copyrightYear?: number;
  seasons: string[];
  cardNumbers: string[];
  brands: string[];
  subsets: string[];
};

const BRAND_KEYWORDS = [
  "upper deck",
  "topps",
  "panini",
  "skybox",
  "donruss",
  "prizm",
  "hoops",
  "fleer",
  "bowman",
  "score",
  "pokemon",
  "sp authentic",
  "chrome",
  "optic",
];

const SUBSET_KEYWORDS = [
  "spx",
  "sp authentic",
  "die cut",
  "refractor",
  "holo",
  "silver",
  "chrome",
  "finest",
  "stadium club",
];

function unique<T>(items: T[]): T[] {
  return Array.from(new Set(items));
}

// Short dates and OCR-dropped punctuation are ambiguous outside a product label.
const product =
  "\\b(?:(?:nba|nhl|mlb|nfl) )?(?:" +
  [...new Set([...BRAND_KEYWORDS, ...SUBSET_KEYWORDS])].join("|") +
  ")\\b";
const beforeProduct = new RegExp("^" + product, "i");
const afterProduct = new RegExp(product + "$", "i");

function printedSeasons(text: string): string[] {
  const seasons: string[] = [];
  // Look ahead so a number immediately before the season cannot consume it.
  const matches = text.matchAll(
    /\b(?=(((?:19|20)?\d{2})(\s*[-/‐‑‒–—−]\s*|\s+)((?:19|20)?\d{2}))\b)/g,
  );
  for (const match of matches) {
    const [, printed, first, separator, last] = match;
    // A dash set off by spaces can separate a season and a short card
    // number. A slash, an attached dash or a full year can finish a date.
    const end = match.index + printed.length;
    const tail = text
      .slice(end)
      .match(/^(\s*)([-/‐‑‒–—−])\s*(\d{1,2}|(?:19|20)\d{2})\b/);
    if (tail && (!tail[1] || tail[2] === "/" || tail[3].length === 4)) continue;
    // A leading card number may be separated from a season by a dash.
    // Only a short start can be the tail of a calendar date like 12/13/14.
    if (
      first.length === 2 &&
      (!separator.trim() ||
        /(?:^|[^\d#])(?:\d{1,2}|(?:19|20)\d\d)\s*[-/‐‑‒–—−]\s*$/.test(
          text.slice(0, match.index),
        ))
    )
      continue;
    if (first.length === 2 || !separator.trim()) {
      const before = text
        .slice(Math.max(0, match.index - 25), match.index)
        .trimEnd();
      const after = text.slice(end, end + 25).trimStart();
      if (!afterProduct.test(before) && !beforeProduct.test(after)) continue;
    }
    const season = consecutiveSeason(first, last);
    if (season) seasons.push(season);
  }
  return unique(seasons);
}

function consecutiveSeason(first: string, last: string) {
  let year = Number(first);
  if (first.length === 2) {
    // Resolve the two-digit year to the latest plausible release.
    year += 2000;
    if (year > new Date().getFullYear() + 1) year -= 100;
  }
  if (String(year + 1).slice(-last.length) === last)
    return year + "-" + last.slice(-2);
}

// A dedicated catalog field supplies the context missing from raw OCR.
// Only accept a single complete range, including its century when present.
export function normalizeStoredSeason(value: string | null | undefined) {
  const parts = value
    ?.trim()
    .match(/^((?:19|20)?\d{2})(?:\s*[-/‐‑‒–—−]\s*|\s+)((?:19|20)?\d{2})$/);
  return parts ? consecutiveSeason(parts[1], parts[2]) : undefined;
}

export function isSurnameParticle(word: string) {
  return /^(?:van|von|de|di|da|du|del|la|le|st\.?|al)$/i.test(word);
}

export function matchesCopyright(season: string, year?: number) {
  const start = Number(season.slice(0, 4));
  return !year || year === start || year === start + 1;
}

export function parseStructuredCardHints(
  frontText: string,
  backText?: string,
): StructuredCardHints {
  const primaryText = [frontText, backText].filter(Boolean).join(" ");
  const normalized = normalizeText(primaryText);
  const lowered = primaryText.toLowerCase();

  const seasons = printedSeasons(primaryText);
  const seasonYears = seasons.flatMap((season) => {
    const start = Number(season.slice(0, 4));
    return [start, start + 1];
  });

  const years = unique(
    [
      ...Array.from(normalized.matchAll(/\b(19\d{2}|20\d{2})\b/g)).map(
        (match) => Number(match[1]),
      ),
      ...seasonYears,
    ].filter((year) => year >= 1900 && year <= 2099),
  );

  const copyright = primaryText.match(
    /(?:©|copyright|\(c\))\s*((?:19|20)\d{2})\b/i,
  );
  const explicitCardNumbers = extractExplicitCardNumbers(
    primaryText.replace(
      /\bno\.?\s*\d+\s+(?:slot|spot|pick|position|rank)\b/gi,
      " ",
    ),
  );

  const slabStyleNumbers = Array.from(
    lowered.matchAll(/#\s*([a-z0-9]{3,8})\b(?!-)/g),
  ).map((match) => match[1].toUpperCase());

  const cardNumbers = unique([...explicitCardNumbers, ...slabStyleNumbers])
    .filter((value) => !/^(19\d{2}|20\d{2})$/.test(value))
    .slice(0, 12);

  const brands = BRAND_KEYWORDS.filter((brand) =>
    (" " + normalized + " ").includes(" " + brand + " "),
  );
  const subsets = SUBSET_KEYWORDS.filter((subset) =>
    (" " + normalized + " ").includes(" " + subset + " "),
  );

  return {
    ...(copyright ? { copyrightYear: Number(copyright[1]) } : {}),
    years,
    seasons,
    cardNumbers,
    brands,
    subsets,
  };
}
