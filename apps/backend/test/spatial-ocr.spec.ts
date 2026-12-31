import { layoutHints, mergeLayoutHints } from "../src/ocr/card-layout";
import { parseStructuredCardHints } from "../src/common/card-hints.util";
import { ConfigService } from "@nestjs/config";
import sharp from "sharp";
import Tesseract from "tesseract.js";
import { OcrService } from "../src/ocr/ocr.service";
import { discoveryQuery } from "../src/lookup/discovery";

type Word = [string, number, number, number, number, number?];

// Hand-transcribed token positions from the 1200 px sparse scan. The text
// order crosses columns. The original photographs stay outside the repo.
const portrait: Word[] = [
  ["132", 90, 61, 55, 33],
  ["College", 730, 67, 87, 26],
  ["GUARD", 174, 352, 148, 30],
  ["ALVIN", 192, 405, 111, 22],
  ["87-88", 478, 405, 72, 22],
  ["CYRRALE", 156, 433, 181, 23],
  ["88-89", 478, 433, 72, 22],
  ["ROBERTSON", 124, 461, 246, 29],
  ["BORN:", 96, 516, 64, 19],
  ["1962", 264, 519, 44, 17],
  ["DRAFTED:", 96, 625, 105, 20],
  ["1992", 478, 637, 47, 20],
  ["with", 538, 642, 37, 7],
  ["1964", 359, 655, 45, 17],
];

async function readBack(
  words: Word[],
  fullBack?: Word[],
  frontPasses: Word[][] = [],
  weakBackPasses = 0,
  extraBack?: Word[],
  rotated?: Word[],
) {
  const img = await sharp({
    create: { width: 400, height: 284, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const makeTsv = (rows: Word[]) =>
    [
      "1\t1\t0\t0\t0\t0\t0\t0\t1200\t852\t-1\t",
      ...rows.map(([word, x, y, w, h, confidence = 93], i) =>
        [5, 1, i, 1, 1, 1, x, y, w, h, confidence, word].join("\t"),
      ),
    ].join("\n");
  const tsv = makeTsv(words);
  const text = words.map(([word]) => word).join(" ");
  const front = await sharp(img).rotate(90).png().toBuffer();
  let backPass = 0;
  let frontPass = 0;
  const worker = {
    recognize: async (image: Buffer, options: Tesseract.WorkerParams) => {
      const { width, height } = await sharp(image).metadata();
      if (rotated && width === 2000) {
        return {
          data: {
            text: rotated.map((w) => w[0]).join(" "),
            tsv: makeTsv(rotated),
            confidence: 91,
          },
        };
      }
      const isBack = width > height;
      if (isBack && backPass++ === 0) {
        expect(options.tessedit_pageseg_mode).toBe(Tesseract.PSM.SPARSE_TEXT);
        return { data: { text, tsv, confidence: 90 } };
      }
      const rows = isBack
        ? backPass === 3 && extraBack
          ? extraBack
          : fullBack
        : frontPasses[frontPass++];
      const weak = isBack
        ? backPass <= weakBackPasses + 1
        : frontPass < frontPasses.length;
      const line = rows?.map(([word]) => word).join(" ") ?? "";
      return {
        data: {
          text: weak
            ? line || "unclear"
            : line +
              " Milwaukee basketball ".repeat(8) +
              " BORN: July 22, 1962 1991-92 Milwaukee 1992 with 2.56 spg",
          tsv: (rows && !weak) || (rows && !isBack) ? makeTsv(rows) : undefined,
          confidence: weak ? 45 : 91,
        },
      };
    },
    terminate: async () => undefined,
  };
  jest
    .spyOn(Tesseract, "createWorker")
    .mockResolvedValue(worker as unknown as Tesseract.Worker);
  const service = new OcrService(
    new ConfigService({ OCR_PROVIDER: "tesseract" }),
  );
  try {
    const result = await service.extractText({
      frontBuffer: front,
      frontFilename: "front.jpg",
      backBuffer: img,
      backFilename: "back.jpg",
    });
    expect(result.usedFallback).toBe(false);
    return result;
  } finally {
    await service.onModuleDestroy();
    jest.restoreAllMocks();
  }
}

describe("position-aware OCR", () => {
  it("recovers the isolated corner and stacked name without searching birth, draft, stat or narrative dates", async () => {
    const result = await readBack(portrait);
    expect(discoveryQuery(result.text, result.hints)).toBe(
      'Alvin Robertson "132"',
    );
    expect(result.hints.years).toEqual([]);
    expect(result.text).toContain("1962");
  });
  it("associates the publisher and year on a footer line across interleaved columns", async () => {
    const result = await readBack([
      ...portrait,
      ["1992", 110, 765, 66, 20],
      ["1989", 875, 764, 60, 19],
      ["SKYBOX", 190, 767, 98, 20],
    ]);
    expect(discoveryQuery(result.text, result.hints)).toBe(
      'Alvin Robertson "132" Skybox 1992',
    );
    expect(result.hints.copyrightYear).toBeUndefined();
  });
  it("keeps a season aligned with the product and ignores a nearby stats column", async () => {
    const result = await readBack([
      ...portrait,
      ["1990-91", 72, 759, 95, 20],
      ["1992–93", 654, 759, 95, 20],
      ["NBA", 760, 760, 48, 20],
      ["Hoops", 820, 760, 82, 20],
    ]);
    expect(discoveryQuery(result.text, result.hints)).toBe(
      'Alvin Robertson "132" Hoops 1992-93',
    );
  });
  it("does not use a number next to a stat, an uncertain corner or a conflicting second number", async () => {
    for (const words of [
      [
        ["34", 90, 61, 55, 33],
        ["GP", 153, 62, 48, 27],
      ],
      [["34", 90, 61, 55, 33, 18]],
      [
        ["132", 90, 61, 55, 33],
        ["34", 1080, 61, 55, 33],
      ],
    ] as Word[][]) {
      const result = await readBack(words);
      expect(result.hints.cardNumbers).toEqual([]);
    }
  });
});

it("keeps the printed product season when corroborated by copyright", async () => {
  const result = await readBack([
    ...portrait,
    ["1992–93", 654, 699, 95, 20],
    ["Hoops", 770, 699, 82, 20],
    ["©", 98, 766, 20, 20],
    ["1992", 124, 766, 64, 20],
    ["SKYBOX", 196, 766, 95, 20],
  ]);
  expect(result.hints.copyrightYear).toBe(1992);
  expect(result.hints.brands).toEqual(
    expect.arrayContaining(["skybox", "hoops"]),
  );
  expect(discoveryQuery(result.text, result.hints)).toContain("1992-93");
});

it("ignores a season if the only product elsewhere on the row is separated by a gutter", async () => {
  const result = await readBack([
    ...portrait,
    ["1990-91", 80, 740, 100, 20],
    ["Hoops", 780, 740, 68, 20],
  ]);
  expect(result.hints.seasons).toEqual([]);
  expect(result.hints.years).toEqual([]);
});

it.each(["BUCKS", "CELTICS"])(
  "does not replace a stacked surname with %s",
  async (label) => {
    const result = await readBack([
      ["132", 90, 61, 55, 33],
      ["GUARD", 174, 352, 148, 30],
      ["ALVIN", 192, 405, 111, 22],
      ["ROBERTSON", 124, 433, 246, 25],
      [label, 195, 461, 104, 22],
    ]);
    expect(discoveryQuery(result.text, result.hints)).toBe(
      'Alvin Robertson "132"',
    );
  },
);

it("keeps the season directly above a product when copyright uses the second year", async () => {
  const result = await readBack([
    ...portrait,
    ["1992–93", 654, 699, 95, 20],
    ["Hoops", 660, 724, 82, 20],
    ["©", 98, 766, 20, 20],
    ["1993", 124, 766, 64, 20],
    ["SKYBOX", 196, 766, 95, 20],
  ]);
  expect(result.hints.copyrightYear).toBe(1993);
  expect(discoveryQuery(result.text, result.hints)).toContain("Hoops 1992-93");
});

it("does not pair a season from a stats column with a product below the table", async () => {
  const result = await readBack([
    ...portrait,
    ["1992–93", 654, 699, 95, 20],
    ["GP", 766, 699, 28, 20],
    ["Hoops", 660, 724, 82, 20],
  ]);
  expect(result.hints.seasons).toEqual([]);
});

it("retains a product season read only on the full back pass alongside the sparse identifier", async () => {
  const result = await readBack(portrait, [
    ["NBA", 500, 690, 66, 20],
    ["Hoops", 582, 691, 79, 20],
    ["1992–93", 675, 691, 95, 20],
  ]);
  expect(discoveryQuery(result.text, result.hints)).toBe(
    'Alvin Robertson "132" Hoops 1992-93',
  );
});

it.each([0, 2])(
  "recovers missing back-side fields from an accepted full pass after %i weak reads",
  async (weak) => {
    const result = await readBack(
      [["GUARD", 174, 352, 148, 30]],
      portrait,
      [],
      weak,
    );
    expect(discoveryQuery(result.text, result.hints)).toBe(
      'Alvin Robertson "132"',
    );
  },
);
it("uses the front layout associated with the winning text", async () => {
  const result = await readBack(portrait, undefined, [
    [
      ["1991", 200, 55, 80, 20],
      ["Topps", 286, 55, 80, 20],
    ],
    [
      ["1992", 200, 55, 80, 20],
      ["Topps", 286, 55, 80, 20],
    ],
  ]);
  expect(discoveryQuery(result.text, result.hints)).toBe(
    'Alvin Robertson "132" Topps 1992',
  );
});
it.each(["1992–93", "1992"])(
  "retains a standalone front product date %s while excluding back statistics",
  async (date) => {
    const result = await readBack(portrait, undefined, [
      [
        [date, 100, 65, 100, 20],
        ["Hoops", 760, 600, 68, 20],
      ],
    ]);
    expect(result.hints.years[0]).toBe(1992);
    expect(discoveryQuery(result.text, result.hints)).toContain(
      date.replace("–", "-"),
    );
  },
);
it.each([
  ["JR", "Jr"],
  ["III", "III"],
])("keeps a stacked surname and %s suffix", async (suffix, expected) => {
  const result = await readBack([
    ["GUARD", 174, 352, 148, 30],
    ["TIM", 192, 405, 111, 22],
    ["HARDAWAY", 124, 433, 246, 25],
    [suffix, 195, 461, 104, 22],
  ]);
  expect(result.hints.player).toBe("Tim Hardaway " + expected);
});

it("keeps the corner number over a low-confidence hash in fine print", async () => {
  const result = await readBack(
    [["36", 173, 110, 34, 35, 96]],
    [
      ["card/hologram", 100, 770, 165, 20],
      ["combination", 278, 770, 130, 20],
      ["#2", 420, 770, 40, 21, 11],
    ],
  );
  expect(result.text).toContain("#2");
  expect(result.hints.cardNumbers).toEqual(["36"]);
});
it("keeps a legible insert identifier ahead of a numeric corner", async () => {
  const result = await readBack(
    [["36", 173, 110, 34, 35, 96]],
    [["#MJ-22", 420, 770, 111, 21, 97]],
  );
  expect(result.hints.cardNumbers).toEqual(["MJ-22"]);
});

it.each([
  ["ROBINSON", 96, true],
  ["ROBINSON", 38, false],
  ["OTHER", 96, false],
] as const)(
  "recovers only a clear two-word heading supported by the body when identifiers are absent (%s, %i)",
  async (surname, confidence, expected) => {
    const result = await readBack(
      [
        ["DAV", 320, 123, 65, 20],
        ["J", 410, 123, 12, 21],
        ["D", 430, 123, 17, 21],
        ["robinson", 468, 122, 140, 27],
      ],
      [
        ["Robinson", 125, 502, 123, 18],
        ["established", 265, 502, 126, 18],
      ],
      [],
      0,
      [
        ["DAVID", 332, 124, 112, 32, 96],
        [surname, 467, 124, 123, 33, confidence],
      ],
    );
    expect(result.backText.includes("DAVID ROBINSON")).toBe(expected);
    expect(result.backText).toContain("Robinson established");
    expect(result.hints.player).toBeUndefined();
  },
);

it("retains a front-side number when the back also has a low confidence copy", async () => {
  const result = await readBack(
    [["36", 173, 110, 34, 35, 96]],
    [
      ["combination", 278, 770, 130, 20],
      ["#2", 420, 770, 40, 21, 11],
    ],
    [[["#2", 190, 200, 42, 25, 95]]],
  );
  expect(result.hints.cardNumbers).toEqual(["2"]);
});

it("does not pick the layout from a discarded fourth OCR attempt", async () => {
  const svc = new OcrService(new ConfigService({ OCR_PROVIDER: "tesseract" }));
  jest.spyOn(svc as any, "getWorker").mockResolvedValue({});
  jest
    .spyOn(svc as any, "createImageVariants")
    .mockResolvedValue([{ name: "normalized" }, { name: "thresholded" }]);
  jest.spyOn(svc as any, "createRegionBuffers").mockResolvedValue([]);
  const run = jest.spyOn(svc as any, "runAttempt");
  for (const text of ["winner", "second", "third"])
    run.mockResolvedValueOnce({ text, quality: 0.8 });
  run.mockResolvedValueOnce({
    text: "1991 Topps",
    quality: 0.1,
    layout: { labels: [{ years: [1991] }] },
  });
  const result = await svc["extractTextFromSingleImage"](
    Buffer.alloc(0),
    "front",
  );
  expect(result.text).toBe("winner second third");
  expect(result.layout).toBeUndefined();
});
it.each([
  ["O'Neal", "O’Neal"],
  ["Abdul-Jabbar", "Abdul-Jabbar"],
])(
  "matches punctuation in heading and body for %s",
  async (surname, bodyName) => {
    const result = await readBack(
      [["GUARD", 100, 120, 65, 22]],
      [
        [bodyName, 125, 502, 123, 18],
        ["scored", 265, 502, 126, 18],
      ],
      [],
      0,
      [
        ["PLAYER", 332, 124, 112, 32, 96],
        [surname, 467, 124, 123, 33, 96],
      ],
    );
    expect(result.backText).toContain("PLAYER " + surname);
  },
);

it.each([
  ["1992-93 Basketball", [1992, 1993]],
  ["1992-93", [1992, 1993]],
  ["1992-93 All-Star Team", []],
  ["Named MVP in 1992-93", []],
  ["Topps 1992-93 All-Star Team", []],
  ["Hoops 1992", [1992]],
  ["BORN: July 22, 1962", []],
  ["1991-92 GP 76", []],
  ["1992 1993 1994", []],
] as const)(
  "keeps only a single unambiguous front release date without date coordinates in %s",
  (frontText, expected) => {
    const back = layoutHints(
      "1\t1\t0\t0\t0\t0\t0\t0\t1200\t852\t-1\t\n5\t1\t1\t1\t1\t1\t90\t61\t55\t33\t97\t132",
      "back",
    );
    const merged = mergeLayoutHints(
      parseStructuredCardHints(frontText, "BORN 1962 1991-92 Milwaukee"),
      undefined,
      back,
      frontText,
    );
    expect(merged.years).toEqual(expected);
    expect(merged.cardNumbers).toEqual(["132"]);
  },
);

it.each([
  ["1996-97", 700],
  ["1996-97", 729],
  ["96-97", 729],
] as const)(
  "uses an SPx subset beside or below season %s at y=%i",
  async (date, y) => {
    const result = await readBack([
      ...portrait,
      [date, 520, 700, 90, 20],
      ["SPx", y === 700 ? 620 : 535, y, 68, 22],
    ]);
    expect(result.hints.seasons).toEqual(["1996-97"]);
    expect(result.hints.years).toEqual([1996, 1997]);
    expect(discoveryQuery(result.text, result.hints)).toContain("spx 1996-97");
  },
);

it("retains a surname particle on a stacked name", async () => {
  const result = await readBack([
    ["GUARD", 174, 352, 148, 30],
    ["NICK", 192, 405, 111, 22],
    ["VAN", 180, 433, 121, 25],
    ["EXEL", 195, 461, 104, 22],
  ]);
  expect(result.hints.player).toBe("Nick Van Exel");
});
it("reads a front season split into separate words even with a second-year back copyright", async () => {
  const result = await readBack(
    [...portrait, ["©1993", 50, 742, 105, 20]],
    undefined,
    [
      [
        ["1992", 120, 75, 86, 20],
        ["–", 214, 75, 12, 20],
        ["93", 234, 75, 42, 20],
      ],
    ],
  );
  expect(discoveryQuery(result.text, result.hints)).toContain("1992-93");
});

it("keeps a clear product date in unpositioned back text when only the front has coordinates", () => {
  const front = layoutHints(
    "1\t1\t0\t0\t0\t0\t0\t0\t1200\t852\t-1\t\n5\t1\t1\t1\t1\t1\t90\t61\t55\t33\t97\tGUARD",
    "front",
  );
  const text = "1992-93 Hoops";
  expect(
    mergeLayoutHints(
      parseStructuredCardHints("GUARD", text),
      front,
      undefined,
      "GUARD",
      text,
    ).seasons,
  ).toEqual(["1992-93"]);
});

const namePlate: Word[] = [
  ["DANNY", 350, 668, 105, 27, 95],
  ["MANNING", 472, 667, 155, 28, 97],
  ["FORWARD", 369, 716, 230, 22, 96],
];
it("uses a clear front name plate and isolated prefixed corner for a draft", async () => {
  const result = await readBack([["P20", 98, 70, 84, 47, 97]], undefined, [
    namePlate,
  ]);
  expect(result.hints).toMatchObject({
    player: "Danny Manning",
    cardNumbers: ["P20"],
  });
  expect(discoveryQuery(result.text, result.hints)).toBe('Danny Manning "P20"');
});
it.each([
  ["P20", 50, 90],
  ["P20", 95, 560],
  ["1993", 98, 96],
  ["PTS", 95, 90],
] as const)(
  "rejects %s at confidence %i or outside the corner (%i)",
  async (token, confidence, x) => {
    const result = await readBack([[token, x, 70, 84, 38, confidence]]);
    expect(result.hints.cardNumbers).toEqual([]);
  },
);
it("does not treat a team above a position as a name", async () => {
  const result = await readBack([["P20", 98, 70, 84, 47, 97]], undefined, [
    [
      ["BOSTON", 350, 668, 105, 27],
      ["CELTICS", 472, 667, 155, 28],
      namePlate[2],
    ],
  ]);
  expect(result.hints.player).toBeUndefined();
});
it.each([
  ["1993", 1993],
  ["1983", undefined],
] as const)(
  "uses sideways publisher evidence and only repeated, consistent copyright dates (%s)",
  async (second, expected) => {
    const column: Word[] = Array.from({ length: 10 }, (_, i) => [
      "abc",
      520,
      100 + 60 * i,
      15,
      52,
      58,
    ]);
    const result = await readBack(
      [["P20", 98, 70, 84, 47, 97]],
      column,
      [namePlate],
      0,
      undefined,
      [
        ["BORN", 60, 310, 60, 18],
        ["1966", 132, 310, 60, 18],
        ["©", 230, 520, 18, 20],
        ["1993", 255, 520, 60, 20],
        ["Upper", 325, 520, 75, 20],
        ["Deck", 408, 520, 60, 20],
        ["©", 480, 520, 18, 20],
        [second, 506, 520, 60, 20],
        ["#42", 42, 740, 44, 18],
      ],
    );
    expect(result.hints.brands).toEqual(["upper deck"]);
    expect(result.hints.copyrightYear).toBe(expected);
    expect(result.hints.years).toEqual(expected ? [expected] : []);
    expect(result.hints.seasons).toEqual([]);
    expect(result.hints.cardNumbers).toEqual(["P20"]);
  },
);

it.each([
  ["92", "93", 96, 180, ["1992-93"]],
  ["99", "00", 96, 180, ["1999-00"]],
  ["92", "94", 96, 180, []],
  ["92", "93", 14, 180, []],
  ["92", "93", 96, 600, []],
] as const)(
  "associates vertically split season %s / %s with a front logo only with aligned trustworthy digits (%i, %i)",
  async (start, end, confidence, x, expected) => {
    const result = await readBack([["P20", 90, 68, 48, 23]], undefined, [
      [
        [start, 180, 50, 24, 16, confidence],
        ["UPPER", 145, 73, 96, 19],
        ["DECK", 146, 97, 92, 18],
        [end, x, 122, 24, 16],
      ],
    ]);
    expect(result.hints.seasons).toEqual(expected);
    expect(result.hints.brands).toContain("upper deck");
  },
);
it("prioritizes the printed front season when the copyright disagrees", async () => {
  const result = await readBack([["©1990", 190, 656, 105, 22]], undefined, [
    [
      ["1992-93", 125, 63, 112, 23],
      ["Upper", 250, 63, 66, 23],
      ["Deck", 329, 63, 55, 23],
    ],
  ]);
  expect(result.hints.copyrightYear).toBe(1990);
  expect(discoveryQuery(result.text, result.hints)).toContain(
    "Upper Deck 1992-93",
  );
});

it("excludes the stats row across a wide column gap", async () => {
  const r = await readBack([
    ...portrait,
    ["1992–93", 654, 699, 95, 20],
    ["GP", 850, 699, 30, 20],
    ["82", 890, 699, 32, 20],
    ["Hoops", 660, 724, 82, 20],
  ]);
  expect(r.hints.seasons).toEqual([]);
});
it("reconciles a hash confirmed in another retained pass", async () => {
  const svc = new OcrService(new ConfigService({ OCR_PROVIDER: "tesseract" }));
  jest.spyOn(svc as any, "getWorker").mockResolvedValue({});
  jest
    .spyOn(svc as any, "createImageVariants")
    .mockResolvedValue([{ name: "normalized" }]);
  jest.spyOn(svc as any, "createRegionBuffers").mockResolvedValue([]);
  const image = await sharp({
    create: { width: 60, height: 100, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const tsv = (n: string, c: number) =>
    "1\t1\t0\t0\t0\t0\t0\t0\t1200\t852\t-1\t\n5\t1\t1\t1\t1\t1\t90\t61\t55\t33\t" +
    c +
    "\t" +
    n +
    "\n5\t1\t1\t1\t1\t1\t550\t710\t70\t29\t91\tcard";
  const run = jest.spyOn(svc as any, "runAttempt");
  for (const [n, c, quality] of [
    ["36", 97, 0.6],
    ["#2", 11, 0.85],
    ["#2", 97, 0.807],
  ] as const)
    run.mockResolvedValueOnce({
      text: "body " + c + " " + n,
      quality,
      layout: layoutHints(tsv(n, c), "back"),
    });
  const r = await svc["extractTextFromSingleImage"](image, "back");
  expect(
    mergeLayoutHints(parseStructuredCardHints(r.text), undefined, r.layout)
      .cardNumbers,
  ).toEqual(["2"]);
});

it("keeps the only isolated season alongside a publisher-only badge", async () => {
  const r = await readBack(portrait, undefined, [
    [
      ["UPPER", 145, 73, 96, 19],
      ["DECK", 146, 97, 92, 18],
      ["1992-93", 720, 600, 120, 24],
    ],
  ]);
  expect(r.hints.brands).toEqual(["upper deck"]);
  expect(r.hints.frontSeason).toBe("1992-93");
  expect(r.hints.years).toEqual([1992, 1993]);
});

it("retains a sideways column seen only in the sparse identifier pass", async () => {
  const column: Word[] = Array.from({ length: 8 }, (_, i) => [
    "abc",
    520,
    100 + 60 * i,
    15,
    52,
    58,
  ]);
  const r = await readBack(
    [["P20", 98, 70, 84, 47, 97], ...column],
    [["body", 510, 45, 50, 26]],
    [],
    5,
    undefined,
    [
      ["©", 230, 520, 18, 20],
      ["1993", 255, 520, 60, 20],
      ["Upper", 325, 520, 75, 20],
      ["Deck", 408, 520, 60, 20],
      ["©", 480, 520, 18, 20],
      ["1993", 506, 520, 60, 20],
    ],
  );
  expect(r.hints.cardNumbers).toEqual(["P20"]);
  expect(r.hints.copyrightYear).toBe(1993);
});

it.each([
  ["O'NEAL", "O'Neal"],
  ["ABDUL-JABBAR", "Abdul-Jabbar"],
])(
  "keeps punctuation and case in a front name plate %s",
  async (printed, expected) => {
    const [name, surname, role] = namePlate;
    const r = await readBack([["P20", 98, 70, 84, 47, 97]], undefined, [
      [name, [printed, surname[1], surname[2], surname[3], surname[4]], role],
    ]);
    expect(r.hints.player).toBe("Danny " + expected);
  },
);
it.each([
  ["1992-93 Upper Deck", ["1992-93"]],
  ["1992-93 GP 82 Upper Deck", []],
  ["Named MVP in 1992-93 Upper Deck", []],
  ["Born 1962 Upper Deck", []],
] as const)(
  "keeps an unambiguous release when a sideways label has no date (%s)",
  (text, expected) => {
    const label = parseStructuredCardHints("Upper Deck");
    const layout = layoutHints(
      "1\t1\t0\t0\t0\t0\t0\t0\t1200\t852\t-1\t\n5\t1\t1\t1\t1\t1\t90\t61\t55\t33\t97\tP20",
      "back",
    )!;
    const h = mergeLayoutHints(
      parseStructuredCardHints("", text),
      undefined,
      { ...layout, sideways: true, labels: [label] },
      "",
      text,
    );
    expect(h.seasons).toEqual(expected);
    expect(h.years).toEqual(expected.length ? [1992, 1993] : []);
  },
);

it.each([
  ["1992-93 Upper Deck", "1992-93"],
  ["1992-93", "1992-93"],
  ["1992-93 GP 82 Upper Deck", undefined],
  ["1992-93 Upper Deck 1993-94", undefined],
] as const)(
  "preserves only a clear recovered front season (%s)",
  (text, expected) => {
    const back = layoutHints(
      "1\t1\t0\t0\t0\t0\t0\t0\t1200\t852\t-1\t\n5\t1\t1\t1\t1\t1\t90\t61\t55\t33\t97\tP20",
      "back",
    );
    const h = mergeLayoutHints(
      parseStructuredCardHints(text, "P20"),
      undefined,
      back,
      text,
      "P20",
    );
    expect(h.frontSeason).toBe(expected);
    const textOnly = mergeLayoutHints(
      parseStructuredCardHints(text),
      undefined,
      undefined,
      text,
    );
    expect(textOnly.frontSeason).toBe(expected);
  },
);
