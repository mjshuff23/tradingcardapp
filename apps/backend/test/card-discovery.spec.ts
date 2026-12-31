import { ConfigService } from "@nestjs/config";
import { LookupService } from "../src/lookup/lookup.service";
import {
  cardResultTitle,
  discoveryQuery,
  playerFromText,
} from "../src/lookup/discovery";
import { parseStructuredCardHints } from "../src/common/card-hints.util";
import { ValidationService } from "../src/validation/validation.service";
import { ScanService } from "../src/scan/scan.service";
import { TitleNormalizationService } from "../src/catalog/title-normalization.service";

const text =
  "MJ-22 MICHAEL JORDAN GUARD He scored in 1996-97 and took the No. 5 slot. ©2001 Upper Deck";
const hints = parseStructuredCardHints("", text);
const query = discoveryQuery(text, hints);
const title = "2001-02 Upper Deck MJ's Back Basketball Cards";
const config = (values: Record<string, string>) =>
  ({ get: (k: string) => values[k] }) as ConfigService;

describe("Review discovery", () => {
  afterEach(() => jest.restoreAllMocks());

  it("extracts the identifier and copyright without treating biography text as a brand or number", () => {
    expect(hints.cardNumbers).toEqual(["MJ-22"]);
    expect(hints.brands).toEqual(["upper deck"]);
    expect(hints.copyrightYear).toBe(2001);
    expect(query).toBe('Michael Jordan "MJ-22" Upper Deck 2001');
    expect(
      parseStructuredCardHints("He scored in 1996-97").copyrightYear,
    ).toBeUndefined();
  });

  it("requires the actual player and number together in the source", () => {
    expect(
      cardResultTitle(
        title,
        "#MJ-22 Another Player #MJ-23 Michael Jordan",
        query,
      ),
    ).toBe(title);
    expect(cardResultTitle(title, "#MJ-22 Michael Jordan 2 from", query)).toBe(
      title + " - #MJ-22 Michael Jordan",
    );
  });

  it("handles team text, lowercase identifiers and quoted numeric searches", () => {
    expect(playerFromText("LOS ANGELES LAKERS FORWARD")).toBeUndefined();
    expect(parseStructuredCardHints("mj-22").cardNumbers).toEqual(["MJ-22"]);
    const numeric = 'Michael Jordan "23" Upper Deck 1993';
    expect(
      cardResultTitle("Basketball Checklist", "#23 Michael Jordan", numeric),
    ).toBe("Basketball - #23 Michael Jordan");
    const long = cardResultTitle(
      "x".repeat(350),
      "#23 Michael Jordan",
      numeric,
    );
    expect(long).toHaveLength(350);
    expect(long).toMatch(/#23 Michael Jordan$/);
  });

  it("can discover a card with an empty catalog and rank it above a different printing", () => {
    const service = new ScanService(
      {} as never,
      {} as never,
      {} as never,
      new ValidationService(),
      {} as never,
      {} as never,
      {} as never,
      new TitleNormalizationService(config({})),
    );
    const hint = {
      source: "web_lookup" as const,
      provider: "tavily",
      title: cardResultTitle(title, "#MJ-22 Michael Jordan", query),
      score: 0.6,
      url: "https://example.org/collection",
    };
    expect(
      service["isLookupHintCardLike"]({
        ...hint,
        title: "Google Vision page: " + hint.title,
      }),
    ).toBe(true);
    for (const refs of [
      [],
      [
        {
          name: "Michael Jordan",
          player: "Michael Jordan",
          brand: "Upper Deck",
          year: 1996,
          set: "SPx",
          setName: "SPx",
          legacySetText: null,
          season: null,
          variant: "Base",
          sport: "Basketball",
          source: "catalog_card",
          cardNumber: "8",
        },
      ],
    ]) {
      const result = service["rankCandidates"](
        {
          text,
          backText: text,
          hints,
          lookup: { hints: [hint], corpus: hint.title },
        },
        refs,
      );
      expect(result[0]).toMatchObject({
        player: "Michael Jordan",
        setName: "MJ's Back",
        year: 2001,
        cardNumber: "MJ-22",
        source: "lookup_hint",
      });
      expect(result[0].sourceHints).toContainEqual(hint);
      const search = {
        text,
        backText: text,
        hints,
        lookup: { hints: [hint], corpus: hint.title },
      };
      expect(
        service["rankCandidates"](search, refs, { webOnly: true }),
      ).toEqual([result[0]]);
      expect(
        service["rankCandidates"](
          { ...search, lookup: { hints: [], corpus: "" } },
          refs,
          { webOnly: true },
        ),
      ).toEqual([]);
      if (refs.length) {
        expect(result[1].diagnostics.ranking.yearBonus).toBe(0);
        expect(result[1].score).toBeLessThan(result[0].score);
      }
    }
  });

  it("does not call a provider just because a key exists", async () => {
    const fetch = jest.spyOn(global, "fetch");
    const lookup = new LookupService(config({ TAVILY_API_KEY: "test" }));
    await expect(lookup.discover("tavily", query)).rejects.toThrow(
      "unavailable",
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sends only the editable search text to Tavily and rejects unsafe result URLs", async () => {
    const lookup = new LookupService(
      config({ TAVILY_API_KEY: "test", CARD_DISCOVERY: "true" }),
    );
    const fetch = jest.spyOn(global, "fetch").mockResolvedValue(
      Response.json({
        results: [
          { title, url: "javascript:void(0)" },
          {
            title,
            url: "https://example.org",
            content: "#MJ-22 Michael Jordan",
          },
        ],
      }),
    );
    const result = await lookup.discover("tavily", query, Buffer.from("photo"));
    const request = JSON.parse(String(fetch.mock.calls[0][1]?.body));
    expect(request.query).toBe(query);
    expect(request).not.toHaveProperty("image");
    expect(result).toHaveLength(1);
    expect(result[0].title).toContain("MJ-22 Michael Jordan");
  });

  it("requests Google Web Detection only for the supplied preview and handles provider errors", async () => {
    const lookup = new LookupService(
      config({ GOOGLE_VISION_API_KEY: "test", CARD_DISCOVERY: "true" }),
    );
    const fetch = jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce(
        Response.json({
          responses: [
            {
              webDetection: {
                pagesWithMatchingImages: [
                  { pageTitle: "<b>Card</b>", url: "https://example.org" },
                ],
              },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({ responses: [{ error: { code: 403 } }] }),
      );
    const image = Buffer.from("preview");
    expect(await lookup.discover("google_vision", "", image)).toMatchObject([
      { title: "Card", provider: "google_vision" },
    ]);
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body)).requests).toEqual([
      {
        image: { content: image.toString("base64") },
        features: [{ type: "WEB_DETECTION", maxResults: 10 }],
      },
    ]);
    await expect(lookup.discover("google_vision", "", image)).rejects.toThrow(
      "Search failed",
    );
  });
});
