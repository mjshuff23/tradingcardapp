import {
  buildNormalizedCardKey,
  buildNormalizedSetKey,
  deriveCatalogDraft,
  inferCardNumber,
  extractExplicitCardNumbers,
  stripExplicitCardNumberMentions,
} from "../src/common/catalog-normalization.util";

describe("catalog-normalization.util", () => {
  it("distinguishes insert identifiers from decades in card biographies", () => {
    expect(
      extractExplicitCardNumbers("SP-15 and mj-22 from the mid-90s"),
    ).toEqual(["SP-15", "MJ-22"]);
    expect(extractExplicitCardNumbers("A card from the late-1990s")).toEqual(
      [],
    );
    expect(stripExplicitCardNumberMentions("mid-90s SP-15")).toBe("mid-90s");
  });

  it("derives transitional set and card keys from legacy card data", () => {
    const draft = deriveCatalogDraft({
      name: "1986 Fleer #57",
      set: "Fleer Basketball",
      year: 1986,
      player: "Michael Jordan",
      variant: "Base",
      sport: "Basketball",
    });

    expect(draft.brand).toBe("Fleer");
    expect(draft.setName).toBe("Fleer Basketball");
    expect(draft.cardNumber).toBe("57");
    expect(draft.normalizedSetKey).toBe(
      buildNormalizedSetKey({
        brand: "Fleer",
        setName: "Fleer Basketball",
        legacySetText: "Fleer Basketball",
        yearManufactured: 1986,
        sport: "Basketball",
      }),
    );
    expect(draft.normalizedCardKey).toBe(
      buildNormalizedCardKey({
        normalizedSetKey: draft.normalizedSetKey,
        cardNumber: "57",
        name: "1986 Fleer #57",
        player: "Michael Jordan",
        variant: "Base",
        legacySetText: "Fleer Basketball",
        year: 1986,
        sport: "Basketball",
      }),
    );
  });

  it("extracts card numbers from explicit number patterns", () => {
    expect(
      inferCardNumber(
        "A1037",
        "1993-94 Upper Deck #466 Michael Jordan SKL",
        null,
      ),
    ).toBe("466");
  });

  it("strips explicit card number markers from leftover title text", () => {
    expect(
      stripExplicitCardNumberMentions("Michael Jordan card number #466 SKL"),
    ).toBe("Michael Jordan SKL");
  });

  it("does not treat card number labels inside words as explicit mentions", () => {
    expect(inferCardNumber("Michael Jordan not 466")).toBeNull();
    expect(
      stripExplicitCardNumberMentions("Michael Jordan numberplate 466"),
    ).toBe("Michael Jordan numberplate 466");
  });
});

it("does not connect a card label to a stray digit across copyright prose", () => {
  const footer =
    "SPx and the card/hologram combination are trademarks of The Upper Deck Company 5 © 1996";
  expect(extractExplicitCardNumbers(footer)).toEqual([]);
  expect(stripExplicitCardNumberMentions(footer)).toBe(footer);
  expect(
    extractExplicitCardNumbers("Card No. 24, number: 29, card 48"),
  ).toEqual(["24", "29", "48"]);
});

it.each(["Card: No. 24", "Card #: 24", "Card - Number: 24"])(
  "consumes the full marker in %s",
  (marker) => {
    expect(extractExplicitCardNumbers(marker)).toEqual(["24"]);
    expect(stripExplicitCardNumberMentions("Hoops " + marker)).toBe("Hoops");
  },
);

it("accepts a printed dash between a label and its number", () => {
  expect(extractExplicitCardNumbers("Card No. – 132")).toEqual(["132"]);
});
