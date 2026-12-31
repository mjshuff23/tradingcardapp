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

async function readBack(words: Word[]) {
  const img = await sharp({
    create: { width: 400, height: 284, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const tsv = [
    "1\t1\t0\t0\t0\t0\t0\t0\t1200\t852\t-1\t",
    ...words.map(([word, x, y, w, h, confidence = 93], i) =>
      [5, 1, i, 1, 1, 1, x, y, w, h, confidence, word].join("\t"),
    ),
  ].join("\n");
  const text = words.map(([word]) => word).join(" ");
  const worker = {
    recognize: async (_: Buffer, options: Tesseract.WorkerParams) => ({
      data:
        options.tessedit_pageseg_mode === Tesseract.PSM.SPARSE_TEXT
          ? { text, tsv, confidence: 90 }
          : {
              text:
                "Milwaukee basketball ".repeat(8) +
                " BORN: July 22, 1962 1991-92 Milwaukee 1992 with 2.56 spg",
              confidence: 91,
            },
    }),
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
      frontBuffer: img,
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
