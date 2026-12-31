import { ConfigService } from "@nestjs/config";
import { LookupService } from "../src/lookup/lookup.service";
import {
  cardResultTitle,
  discoveryQuery,
  playerFromText,
  searchText,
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

  it("retains quoted insert IDs when matching a checklist", () => {
    expect(
      cardResultTitle(
        "Upper Deck Checklist",
        "#P20 Danny Manning",
        'Danny Manning "P20" Upper Deck 1993',
      ),
    ).toBe("Upper Deck - #P20 Danny Manning");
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

describe("review with spatial hints", () => {
  afterEach(() => jest.restoreAllMocks());
  const typed = "Alvin Robertson #132 1992-93 NBA Hoops";
  const wrong =
    "1991 92 Upper Deck ALVIN ROBERTSON Award Winners Hologram #AW2 | eBay";
  const spatial = {
    ...parseStructuredCardHints("#132"),
    player: "Alvin Robertson",
  };
  const flat = "ALVIN 88-89 CYRRALE ROBERTSON BORN: 1962";
  const preview = Buffer.from("front preview");
  function fixture(thumbnailImageKey: string | null = "preview") {
    const job = {
      id: 3,
      userId: "owner",
      status: "NEEDS_REVIEW",
      thumbnailImageKey,
      originalImageKey: "original",
      ocrText: flat,
      candidates: [],
      diagnostics: { ocr: { hints: spatial, backTextLength: flat.length } },
    };
    const service = new ScanService(
      { scanJob: { findFirst: async () => job } } as never,
      {} as never,
      {
        readImage: async (key: string) => ({
          buffer: key === "preview" ? preview : Buffer.from("full-size"),
        }),
      } as never,
      new ValidationService(),
      new LookupService(
        config({
          CARD_DISCOVERY: "true",
          GOOGLE_VISION_API_KEY: "local-test",
          LOOKUP_PROVIDERS: "none",
        }),
      ),
      {} as never,
      {} as never,
      new TitleNormalizationService(config({})),
    );
    return service;
  }
  it("retains the spatial query on review instead of re-parsing the flattened biography", async () => {
    expect((await fixture().getScan(3, "owner")).discovery).toMatchObject({
      cardNumbers: ["132"],
      query: 'Alvin Robertson "132"',
      providers: ["google_vision"],
    });
  });
  it("blocks image discovery if only the full-resolution original remains", async () => {
    const transport = jest
      .spyOn(global, "fetch")
      .mockRejectedValue(new Error("unexpected request"));
    await expect(
      fixture(null).discover(3, "owner", { provider: "google_vision" }),
    ).rejects.toThrow(/preview/i);
    expect(transport).not.toHaveBeenCalled();
  });
  it("keeps a usable OCR draft when the only catalog entry conflicts with player and number", () => {
    const list = fixture()["rankCandidates"](
      {
        text: flat,
        backText: flat,
        hints: spatial,
        lookup: { hints: [], corpus: "" },
      },
      [
        {
          name: "Shaquille O'Neal",
          player: "Shaquille O'Neal",
          brand: "Upper Deck",
          set: "SPx",
          year: 1996,
          cardNumber: "35",
          source: "catalog_card",
        },
      ] as never,
    );
    expect(list).toMatchObject([
      {
        source: "ocr_fallback",
        player: "Alvin Robertson",
        cardNumber: "132",
        year: null,
      },
    ]);
  });
  it.each(["tavily", "google_vision"])(
    "discards wrong-number %s pages even when nothing else matches",
    (provider) => {
      const manual = provider === "tavily";
      const input = {
        text: manual ? typed : flat,
        backText: "",
        hints: manual ? parseStructuredCardHints(typed) : spatial,
        lookup: {
          corpus: "",
          hints: [
            {
              source: "web_lookup" as const,
              provider,
              url: "https://example.org/card",
              title: wrong,
              score: 0.55,
            },
          ],
        },
      };
      const options = {
        webOnly: true,
        searchQuery: manual ? typed : undefined,
      };
      expect(fixture()["rankCandidates"](input, [], options)).toEqual([]);
      input.lookup.hints[0].title = "1992–93 Hoops Alvin Robertson #132";
      expect(fixture()["rankCandidates"](input, [], options)).toMatchObject([
        { player: "Alvin Robertson", season: "1992-93", cardNumber: "132" },
      ]);
    },
  );

  it("ranks a matching number and surname above a teammate in the biography", () => {
    const text =
      "Ratliff led Detroit in blocked shots and started fast breaks for Grant Hill. ©1996 Upper Deck SPx";
    const refs = [
      ["Grant Hill", "15"],
      ["Theo Ratliff", "16"],
    ].map(([player, cardNumber]) => ({
      player,
      name: player,
      cardNumber,
      year: 1996,
      set: "SPx",
      brand: "Upper Deck",
      source: "catalog_card",
    }));
    const list = fixture()["rankCandidates"](
      {
        text,
        backText: text,
        hints: { ...parseStructuredCardHints(text), cardNumbers: ["16"] },
        lookup: { corpus: "", hints: [] },
      },
      refs as never,
    );
    expect(list[0]).toMatchObject({ player: "Theo Ratliff", cardNumber: "16" });
  });

  it("allows a full middle name for a matching spatial first name, surname and number", () => {
    const refs = [
      "Alvin Cyrrale Robertson",
      "Alvin Williams",
      "Michael Robertson",
    ].map((player) => ({
      name: player,
      player,
      cardNumber: "132",
      year: 1992,
      brand: "Hoops",
      set: "Hoops",
      source: "catalog_card",
    }));
    const list = fixture()["rankCandidates"](
      {
        text: flat,
        backText: flat,
        hints: spatial,
        lookup: { corpus: "", hints: [] },
      },
      refs as never,
    );
    expect(list).toMatchObject([
      {
        source: "catalog_card",
        player: "Alvin Cyrrale Robertson",
        cardNumber: "132",
      },
    ]);
  });

  it.each([
    ["Tim Hardaway", "Tim Duane Hardaway"],
    ["Tim Hardaway Jr", "Tim Duane Hardaway Jr"],
  ])(
    "retains %s with and without a middle name when the number matches",
    (short, full) => {
      const refs = [short, full, full + " Sr"].map((player, i) => ({
        name: player,
        player,
        cardNumber: "132",
        year: i === 1 ? 1992 : 1991,
        brand: "Hoops",
        set: "Hoops",
        source: "catalog_card",
      }));
      const text = full + " #132 1992 Hoops";
      const list = fixture()["rankCandidates"](
        {
          text,
          backText: text,
          hints: { ...parseStructuredCardHints(text), player: short },
          lookup: { corpus: "", hints: [] },
        },
        refs as never,
      );
      expect(list.map((c) => c.player)).toEqual([full, short]);
      expect(list[0].diagnostics.ranking.playerLockBonus).toBeGreaterThan(0);
    },
  );
  it("supports a surname-first title without allowing an unrelated player", () => {
    expect(
      manualResults(typed, "Robertson, Alvin - 1992-93 Hoops #132"),
    ).toMatchObject([{ player: "Alvin Robertson" }]);
    expect(
      manualResults(typed, "Williams, Alvin - 1992-93 Hoops #132"),
    ).toEqual([]);
  });
  it.each([
    "Select Michael Jordan #23",
    "Michael Jordan rookie #23",
    "Michael    Jordan  #23",
  ])("keeps only the name for %s", (query) => {
    expect(
      manualResults(query, "1996 Upper Deck Michael Jordan #23"),
    ).toMatchObject([{ player: "Michael Jordan" }]);
    expect(
      manualResults(query, "1996 Upper Deck Michael Williams #23"),
    ).toEqual([]);
  });
  it("withholds an exact number bonus when only the subset conflicts", () => {
    const result = manualResults(
      "Michael Jordan #23 SPx",
      "1996 Topps Michael Jordan #23",
    );
    expect(result[0].diagnostics.ranking.numberBonus).toBe(0);
  });

  it("does not confirm a product search on the strength of an unbranded number match", () => {
    const [hit] = manualResults(
      "Michael Jordan #23 SPx",
      "1996 Michael Jordan #23",
    );
    expect(hit.diagnostics.ranking.numberBonus).toBe(0);
    expect(hit.score).toBeLessThan(0.75);
  });
  it("keeps a spatial lookup locked to the printed player even for mixed page titles", () => {
    const input = {
      text: flat,
      backText: flat,
      hints: spatial,
      lookup: {
        corpus: "",
        hints: [
          {
            source: "web_lookup" as const,
            provider: "google_vision",
            score: 0.6,
            title: "1992-93 Hoops Alvin Robertson #132 - Michael Jordan",
            url: "https://example.org/card",
          },
          {
            source: "web_lookup" as const,
            provider: "google_vision",
            score: 0.6,
            title: "1992-93 Hoops Michael Jordan #132",
            url: "https://example.org/other",
          },
        ],
      },
    };
    expect(
      fixture()["rankCandidates"](input, [], { webOnly: true }),
    ).toMatchObject([{ player: "Alvin Robertson", cardNumber: "132" }]);
  });

  it.each([
    "Mystique Michael Jordan #23",
    "Unlisted Collection Michael Jordan #23",
  ])("uses the player corroborated by the title for %s", (query) => {
    expect(
      manualResults(query, "1996 Upper Deck Michael Jordan #23"),
    ).toMatchObject([{ player: "Michael Jordan" }]);
    expect(
      cardResultTitle("1996 Basketball Checklist", "#23 Michael Jordan", query),
    ).toContain("#23 Michael Jordan");
  });
  it.each([
    "1996 Upper Deck Kobe Bryant #23",
    "1996 Upper Deck Mystique Michael Jordan #23",
  ])(
    "withholds automatic selection for ambiguous player evidence in %s",
    (title) => {
      const [hit] = manualResults(
        "Mystique Michael Jordan #23 1996 Upper Deck",
        title,
      );
      // The review page can select on set alone when OCR missed the number.
      expect(hit.diagnostics.ranking).toMatchObject({
        numberBonus: 0,
        setBonus: 0,
      });
      expect(hit.score).toBeLessThan(0.75);
    },
  );
  it("keeps a corroborated compound surname intact", () => {
    expect(
      manualResults("Nick Van Exel #9", "1996 Hoops Nick Van Exel #9"),
    ).toMatchObject([{ player: "Nick Van Exel" }]);
    expect(
      manualResults("Nick Van Exel #9", "1996 Hoops Other Van Exel #9"),
    ).toEqual([]);
  });
  it("preserves a punctuated surname particle", () => {
    const [hit] = manualResults(
      "John St. John #12",
      "1996 Upper Deck John St. John #12",
    );
    expect(hit.player).toBe("John St. John");
    expect(hit.diagnostics.ranking.numberBonus).toBeGreaterThan(0);
    expect(
      manualResults("John St. John #12", "1996 Upper Deck John John #12"),
    ).toEqual([]);
  });
  it("verifies the entire name in a numbered checklist", () => {
    expect(
      cardResultTitle(
        "1992 Hoops Basketball Checklist",
        "#132 Alvin Lee Robertson",
        'Alvin Lee Robertson "132"',
      ),
    ).toBe("1992 Hoops Basketball - #132 Alvin Lee Robertson");
  });
  it("retains the player for a corroborated name-only query", () => {
    const text = "Michael Jordan";
    const hints = ["Michael Jordan", "Kobe Bryant"].map((p, i) => ({
      source: "web_lookup" as const,
      provider: "tavily",
      url: "https://example.org/" + i,
      title: "1996 Upper Deck " + p + " #23",
      score: 0.55,
    }));
    expect(
      fixture()["rankCandidates"](
        {
          text,
          backText: "",
          hints: parseStructuredCardHints(text),
          lookup: { corpus: "", hints },
        },
        [],
        { webOnly: true, searchQuery: text },
      ),
    ).toMatchObject([{ player: "Michael Jordan" }]);
  });
  it("keeps confirmed publisher evidence on an unselected draft without turning a copyright into a season", () => {
    const hints = {
      ...parseStructuredCardHints("©1993 Upper Deck"),
      player: "Danny Manning",
      cardNumbers: ["P20"],
    };
    const job = {
      text: "DANNY MANNING FORWARD",
      backText: "",
      hints,
      lookup: { corpus: "", hints: [] },
    };
    const other = {
      player: "Other Player",
      name: "Other Player",
      brand: "Upper Deck",
      set: "SPx",
      year: 1996,
      cardNumber: "2",
      source: "catalog_card",
    };
    const [draft] = fixture()["rankCandidates"](job, [other] as never);
    expect(draft).toMatchObject({
      player: "Danny Manning",
      cardNumber: "P20",
      source: "ocr_fallback",
      brand: "Upper Deck",
      year: null,
      season: null,
    });
    expect(draft.diagnostics.ranking.numberBonus).toBe(0);
    const [withSeason] = fixture()["rankCandidates"](
      { ...job, hints: { ...hints, frontSeason: "1992-93" } },
      [],
    );
    expect(withSeason.season).toBe("1992-93");
  });
  it("matches a quoted insert against the release season and rejects a different insert", () => {
    const q = 'Danny Manning "P20" Upper Deck 1993';
    expect(
      manualResults(q, "1992-93 Upper Deck Danny Manning #P20"),
    ).toMatchObject([
      { cardNumber: "P20", player: "Danny Manning", season: "1992-93" },
    ]);
    expect(manualResults(q, "1992-93 Upper Deck Danny Manning #P21")).toEqual(
      [],
    );
  });
  it.each([
    ["1991-92", 1992, false],
    ["1993-94", 1993, false],
    [null, 1993, false],
    ["1992-93", 1992, true],
    ["1992-93", 1993, true],
    ["92-93", 1993, true],
    ["1992 93", 1993, true],
    ["1992/1993", 1993, true],
    ["1992-94", 1993, false],
    ["1992-93 / 1993-94", 1993, false],
    ["1992-93", 1995, false],
  ] as const)(
    "requires confirmation of the front season before suggesting %s (%i)",
    (season, year, confirmed) => {
      const text = "Danny Manning #P20 Upper Deck 1992-93";
      const hints = {
        ...parseStructuredCardHints(text),
        player: "Danny Manning",
        frontSeason: "1992-93",
        copyrightYear: 1993,
      };
      const card = {
        player: "Danny Manning",
        name: "Danny Manning",
        brand: "Upper Deck",
        set: "Upper Deck",
        season,
        year,
        cardNumber: "P20",
        source: "catalog_card",
      };
      const [result] = fixture()["rankCandidates"](
        { text, backText: "", hints, lookup: { corpus: "", hints: [] } },
        [card] as never,
      );
      const { numberBonus, setBonus } = result.diagnostics.ranking;
      expect(numberBonus > 0).toBe(confirmed);
      expect(setBonus > 0).toBe(confirmed);
    },
  );
  it.each([
    ["1992-93 Hoops Alvin Robertson #132", true],
    ["1992 Hoops Alvin Robertson #132", false],
    ["Hoops Alvin Robertson #132", false],
  ] as const)(
    "requires the typed season before suggesting %s",
    (title, confirmed) => {
      const [hit] = manualResults(typed, title);
      expect(hit.player).toBe("Alvin Robertson");
      expect(hit.diagnostics.ranking.setBonus > 0).toBe(confirmed);
      expect(hit.diagnostics.ranking.numberBonus > 0).toBe(confirmed);
      if (!confirmed) expect(hit.score).toBeLessThan(0.75);
    },
  );

  function manualResults(query: string, title: string) {
    const text = searchText(query);
    return fixture()["rankCandidates"](
      {
        text,
        backText: "",
        hints: parseStructuredCardHints(text),
        lookup: {
          corpus: "",
          hints: [
            {
              source: "web_lookup",
              provider: "tavily",
              url: "https://example.org/card",
              title,
              score: 0.55,
            },
          ],
        },
      },
      [],
      { webOnly: true, searchQuery: query },
    );
  }
  it.each([
    "1992-93 Hoops Michael Jordan #132",
    "1992-93 Hoops Alvin Robertsonson #132",
    "1992-93 Hoops Basketball #15 Michael Jordan #132 Alvin Robertson",
    "1991-92 Upper Deck Alvin Robertson #132",
    "1990 Hoops Alvin Robertson #132",
  ])(
    "does not substitute a conflicting title for an explicit search (%s)",
    (title) => {
      expect(manualResults(typed, title)).toEqual([]);
      expect(
        manualResults('Alvin Robertson "132" Hoops 1992-93', title),
      ).toEqual([]);
    },
  );
  it("ranks a corroborated product ahead of a number match with a different brand", () => {
    const exact = manualResults(typed, "1992-93 Hoops Alvin Robertson #132")[0];
    const other = manualResults(
      typed,
      "1992-93 Upper Deck Alvin Robertson #132",
    )[0];
    expect(other.score).toBeLessThan(exact.score);
    expect(other.score).toBeLessThan(0.75);
    expect(other.diagnostics.ranking).toMatchObject({
      numberBonus: 0,
      setBonus: 0,
    });
    // The publisher alone can still give the collector a useful lead.
    expect(
      manualResults(typed, "1992-93 SkyBox Alvin Robertson #132"),
    ).toHaveLength(1);
  });
  it("supports number padding and a set-first query without assigning the set as player", () => {
    const title = "1992-93 Hoops Alvin Robertson #0132";
    expect(manualResults(typed, title)).toMatchObject([
      { player: "Alvin Robertson" },
    ]);
    const product = manualResults(
      "NBA Hoops #132",
      title.replace("#0132", "#132"),
    );
    expect(product).toHaveLength(1);
    expect(product[0].player).not.toBe("Nba Hoops");
  });
  it("keeps Google page matches when an adjacent result has no title, and ranks full image matches first", async () => {
    const service = new LookupService(
      config({ CARD_DISCOVERY: "true", GOOGLE_VISION_API_KEY: "local-test" }),
    );
    jest.spyOn(global, "fetch").mockResolvedValue(
      Response.json({
        responses: [
          {
            webDetection: {
              pagesWithMatchingImages: [
                {
                  pageTitle: "Partial",
                  url: "https://example.org/partial",
                  partialMatchingImages: [{}],
                },
                { pageTitle: null, url: "https://example.org/empty" },
                {
                  pageTitle: "Exact",
                  url: "https://example.org/full",
                  fullMatchingImages: [{}],
                },
              ],
            },
          },
        ],
      }),
    );
    const found = await service.discover("google_vision", "", preview);
    expect(found.map((h) => h.title)).toEqual(["Exact", "Partial"]);
  });
  it("does not restore a rejected birth year as a ranking bonus", () => {
    const list = fixture()["rankCandidates"](
      {
        text: flat,
        backText: flat,
        hints: spatial,
        lookup: { hints: [], corpus: "" },
      },
      [
        {
          name: "Alvin Robertson",
          player: "Alvin Robertson",
          brand: "Hoops",
          set: "Hoops",
          year: 1962,
          cardNumber: "132",
          source: "catalog_card",
        },
      ] as never,
    );
    expect(list[0].diagnostics.ranking.yearBonus).toBe(0);
  });
  it("does not treat a Vision timeout as an empty search or expose the provider message", async () => {
    const lookup = new LookupService(
      config({ CARD_DISCOVERY: "true", GOOGLE_VISION_API_KEY: "local-test" }),
    );
    jest
      .spyOn(global, "fetch")
      .mockRejectedValue(new DOMException("sensitive detail", "TimeoutError"));
    await expect(
      lookup.discover("google_vision", "", preview),
    ).rejects.toMatchObject({
      message: "Search timed out. Please try again.",
    });
  });
});
