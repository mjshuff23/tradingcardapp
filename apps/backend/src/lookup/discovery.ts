import { extractExplicitCardNumbers } from "../common/catalog-normalization.util";
import { StructuredCardHints } from "../common/card-hints.util";
import { normalizeText } from "../common/normalize.util";
import { SourceHint } from "../common/source-hint.type";

export function playerFromText(text: string) {
  const match = text.match(
    /\b([A-Z]{3,20} [A-Z]{3,24})\s+(?:GUARD|FORWARD|CENTER|PITCHER|CATCHER|OUTFIELD(?:ER)?|INFIELD(?:ER)?)\b/,
  );
  return match?.[1].toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function discoveryQuery(
  text: string,
  hints: StructuredCardHints,
  player?: string,
) {
  const number = hints.cardNumbers[0];
  return [
    playerFromText(text) ?? player,
    number && '"' + number + '"',
    hints.brands[0]?.replace(/\b[a-z]/g, (c) => c.toUpperCase()),
    hints.subsets[0],
    hints.copyrightYear ?? hints.seasons[0] ?? hints.years[0],
  ]
    .filter(Boolean)
    .join(" ");
}

// A checklist title may name only the set. Use a short, literal checklist
// entry when it actually contains the requested identifier and player.
export function cardResultTitle(title: string, content: string, query: string) {
  const number = extractExplicitCardNumbers(query)[0];
  if (!number || extractExplicitCardNumbers(title).length) return title;
  const name = query.split(/["#]/, 1)[0].trim();
  if (!/^[a-z'.-]+(?: [a-z'.-]+){1,3}$/i.test(name)) return title;
  const wanted = normalizeText(number + " " + name);
  const entry = content
    .match(/#[a-z0-9-]{1,12}\s+[a-z'.-]+(?: [a-z'.-]+){1,3}/gi)
    ?.find((part) =>
      (" " + normalizeText(part) + " ").includes(" " + wanted + " "),
    );
  if (!entry) return title;
  return (
    title +
    " - " +
    entry
      .split(/\s+/)
      .slice(0, 1 + name.split(" ").length)
      .join(" ")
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
