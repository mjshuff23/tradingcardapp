import { parseStructuredCardHints } from "../src/common/card-hints.util";

describe("parseStructuredCardHints", () => {
  it("extracts years, card numbers, and brands from text", () => {
    const hints = parseStructuredCardHints(
      "Michael Jordan",
      "1993 Upper Deck Card #23 Chicago Bulls",
    );

    expect(hints.years).toContain(1993);
    expect(hints.cardNumbers).toContain("23");
    expect(hints.brands).toContain("upper deck");
  });

  it("extracts season years and subset hints from text", () => {
    const hints = parseStructuredCardHints(
      "Front text",
      "1997-98 Upper Deck SPx Michael Jordan die-cut sample",
    );

    expect(hints.seasons).toContain("1997-98");
    expect(hints.years).toEqual(expect.arrayContaining([1997, 1998]));
    expect(hints.brands).toContain("upper deck");
    expect(hints.subsets).toEqual(expect.arrayContaining(["spx", "die cut"]));
  });

  it("extracts card numbers from raw slab-style markers before normalization strips the pound sign", () => {
    const hints = parseStructuredCardHints(
      "Front text",
      "1993-94 Upper Deck #466 Michael Jordan SKL",
    );

    expect(hints.cardNumbers).toContain("466");
  });

  it("avoids pulling random stat numbers as card numbers", () => {
    const hints = parseStructuredCardHints(
      "Front text",
      "PTS 30.1 REB 6.6 AST 5.4 1997 season",
    );

    expect(hints.cardNumbers).toHaveLength(0);
  });
});

describe("printed season notation", () => {
  it.each(["1992–93", "1992—93", "1992/1993", "1992 93", "92-93"])(
    "reads %s next to a product",
    (printed) => {
      const hints = parseStructuredCardHints(printed + " NBA Hoops");
      expect(hints.seasons).toEqual(["1992-93"]);
      expect(hints.years).toEqual([1992, 1993]);
    },
  );
  it("rolls 1999-00 into the correct century", () => {
    expect(parseStructuredCardHints("1999-00 Topps").years).toEqual([
      1999, 2000,
    ]);
  });
  it.each([
    "1992-95",
    "1992 93 REB 11",
    "88-89 San Antonio",
    "Born 1962-07-22",
    "1992/03/14",
  ])("does not treat %s as a product season", (printed) => {
    expect(parseStructuredCardHints(printed).seasons).toEqual([]);
  });
});

it("does not lose the season after a two-digit card number", () => {
  expect(parseStructuredCardHints("Jordan #23 1992-93 Hoops").seasons).toEqual([
    "1992-93",
  ]);
});

it("finds a dropped dash even after the card number", () => {
  expect(parseStructuredCardHints("Jordan #23 1992 93 Hoops").seasons).toEqual([
    "1992-93",
  ]);
});

it.each([
  "12/13/14 Topps",
  "03/04/05 Topps",
  "12-13-14 Hoops",
  "Topps 2013/14/15",
])("rejects a partial season inside %s", (value) => {
  expect(parseStructuredCardHints(value).seasons).toEqual([]);
  expect(parseStructuredCardHints("13/14 Topps").seasons).toEqual(["2013-14"]);
});

it.each(["#132 - 1992-93 Hoops", "#23 – 1992-93 Hoops", "1992-93 - 132 Hoops"])(
  "keeps the season separated from a card number in %s",
  (value) => {
    expect(parseStructuredCardHints(value).seasons).toEqual(["1992-93"]);
  },
);

it("does not extract a season from a slash date ending in a full year", () => {
  expect(parseStructuredCardHints("Topps 01/02/2024").seasons).toEqual([]);
  expect(parseStructuredCardHints("Topps 01-02").seasons).toEqual(["2001-02"]);
});

it("distinguishes a separated short card number from a calendar day", () => {
  expect(parseStructuredCardHints("1992-93 - 23 Hoops").seasons).toEqual([
    "1992-93",
  ]);
  expect(parseStructuredCardHints("Topps 01-02-2024").seasons).toEqual([]);
  expect(parseStructuredCardHints("Topps 01-02 - 2024").seasons).toEqual([]);
  expect(parseStructuredCardHints("Topps 2012-13-14").seasons).toEqual([]);
});
