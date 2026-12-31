import { extractExplicitCardNumbers } from "../common/catalog-normalization.util";
import {
  isSurnameParticle,
  matchesCopyright,
  parseStructuredCardHints,
  StructuredCardHints,
} from "../common/card-hints.util";
import { normalizeText } from "../common/normalize.util";
import { SourceHint } from "../common/source-hint.type";

export function playerFromText(text: string) {
  const match = text.match(
    /\b([A-Z]{3,20} [A-Z]{3,24})\s+(?:GUARD|FORWARD|CENTER|PITCHER|CATCHER|OUTFIELD(?:ER)?|INFIELD(?:ER)?)\b/,
  );
  // Avoid reading a suffix of an all-caps team line as a player.
  if (match && /[A-Z]{2,}\s+$/.test(text.slice(0, match.index)))
    return undefined;
  return match?.[1].toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function discoveryQuery(
  text: string,
  hints: StructuredCardHints,
  player?: string,
) {
  const number = hints.cardNumbers[0];
  const season = hints.seasons.find((s) =>
    matchesCopyright(s, hints.copyrightYear),
  );
  return [
    hints.player ?? playerFromText(text) ?? player,
    number && '"' + number + '"',
    hints.brands[0]?.replace(/\b[a-z]/g, (c) => c.toUpperCase()),
    hints.subsets[0],
    season ?? hints.copyrightYear ?? hints.years[0],
  ]
    .filter(Boolean)
    .join(" ");
}

// Only the structured "player #number" or 'player "number"' form gives
// an explicit player. Product-first and free-form queries remain editable.
export function searchPlayer(query: string, evidence: string[] = []) {
  const marker = query.search(/[#"]/);
  if (marker < 1 || !/^[#"]\s*[a-z0-9-]*\d/i.test(query.slice(marker))) return;
  const words = query.slice(0, marker).trim().split(/\s+/);
  // Ignore common listing terms at the edges without swallowing an unknown
  // product or assigning the entire free-text query to the player field.
  const descriptor = /^(?:select|rookie|rc|auto|autograph|jersey|patch)$/i;
  while (words.length && descriptor.test(words[0])) words.shift();
  while (words.length && descriptor.test(words[words.length - 1])) words.pop();
  if (
    words.length < 2 ||
    words.length > 4 ||
    words.some((word) => !/^[\p{L}][\p{L}'.’-]*$/u.test(word))
  )
    return;
  // A listing that just repeats an ambiguous multi-word prefix does not
  // distinguish product from player. Look for a separate occurrence of
  // the shorter name. Keep surname particles and suffixes intact.
  if (
    words.length > 2 &&
    !isSurnameParticle(words[1]) &&
    !/^(?:jr|sr|ii|iii|iv|v)\.?$/i.test(words[words.length - 1])
  ) {
    const titles = evidence.map((text) => " " + normalizeText(text) + " ");
    while (words.length > 2) {
      const longer = " " + normalizeText(words.join(" ")) + " ";
      words.shift();
      const phrase = " " + normalizeText(words.join(" ")) + " ";
      if (
        titles.some(
          (title) => title.includes(phrase) && !title.includes(longer),
        )
      )
        break;
      if (words.length === 2 || isSurnameParticle(words[1])) return;
    }
  }
  const name = words.join(" ");
  const { brands, subsets } = parseStructuredCardHints(name);
  if (
    brands.length ||
    subsets.length ||
    /\b(?:nba|nfl|mlb|nhl|basketball|baseball|football|hockey|cards?)\b/i.test(
      name,
    )
  )
    return;
  return name;
}

// A checklist title may name only the set. Use a short, literal checklist
// entry when it actually contains the requested identifier and player.
export function cardResultTitle(title: string, content: string, query: string) {
  const number =
    extractExplicitCardNumbers(query)[0] ?? query.match(/"(\d{1,6})"/)?.[1];
  if (!number) return title;
  const name = searchPlayer(query, [title, content]);
  if (!name) return title;
  const wanted = normalizeText(number + " " + name);
  const hasNumber = extractExplicitCardNumbers(title).length > 0;
  if (hasNumber && !/\bchecklist\b/i.test(title)) return title;
  const entry = (hasNumber ? title : content)
    .match(/#[a-z0-9-]{1,12}\s+[a-z'.-]+(?: [a-z'.-]+){1,3}/gi)
    ?.find((part) =>
      (" " + normalizeText(part) + " ").includes(" " + wanted + " "),
    );
  if (!entry) return title;
  if (hasNumber)
    return title
      .replace(/\bchecklist\b/gi, "")
      .replace(/\s+/g, " ")
      .trim();
  const suffix =
    " - " +
    entry
      .split(/\s+/)
      .slice(0, 1 + name.split(" ").length)
      .join(" ");
  // Only a verified entry can turn a generic checklist into a candidate.
  return (
    title
      .replace(/\bchecklist\b/gi, "")
      .trim()
      .slice(0, 350 - suffix.length) + suffix
  );
}

export function webHint(
  title: string,
  url: string,
  provider: string,
  score: number,
): SourceHint | null {
  if (!/^https?:\/\//i.test(url) || !title) return null;
  return {
    source: "web_lookup",
    title: title.slice(0, 350),
    url,
    provider,
    score,
  };
}
