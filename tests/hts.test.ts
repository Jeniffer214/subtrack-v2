import { describe, expect, it } from "vitest";
import { digitsOf, formatHts, isWellFormedHts, matchLevel, normalizeRulingNumber, rulingNumberFromUrl } from "@/lib/hts/codes";
import { buildChecks, compareRulings } from "@/lib/hts/compare";
import { buildLines, cleanText, findLine, linesToPrompt } from "@/lib/hts/tree";
import type { Classification, UsitcRow } from "@/lib/hts/types";

// Shape copied from the USITC exportList response for heading 6109 (trimmed).
const ROWS: UsitcRow[] = [
  { htsno: "6109", indent: "0", description: "T-shirts, singlets, tank tops and similar garments, knitted or crocheted:", general: "" },
  { htsno: "6109.10.00", indent: "1", description: "Of cotton", general: "16.5%", special: "Free (AU,BH)", other: "90%", units: [] },
  { htsno: "", indent: "2", description: "Men's or boys':" },
  { htsno: "6109.10.00.04", indent: "3", description: "T-shirts, all white, short hemmed sleeves (352)", units: ["doz.", "kg"] },
  { htsno: "", indent: "3", description: "Other T-shirts:" },
  { htsno: "6109.10.00.12", indent: "4", description: "Men's (338)", units: ["doz.", "kg"], footnotes: [{ value: "See 9903.88.15." }] },
  { htsno: "6109.90", indent: "1", description: "Of other textile materials:" },
  { htsno: "6109.90.10", indent: "2", description: "Of man-made fibers", general: "32%", other: "90%" },
  { htsno: "6109.90.10.07", indent: "3", description: "Men's (638)" },
];

const LINES = buildLines(ROWS);
const LOADED = new Map([["6109", LINES]]);

function classification(code: string, extra: Partial<Classification> = {}): Classification {
  return { code, confidence: "高", summary: "", productFacts: [], griSteps: [], legalNotes: [], alternatives: [], missingInfo: [], ...extra };
}

describe("codes", () => {
  it("normalizes and formats", () => {
    expect(digitsOf("6109.10.00.12")).toBe("6109100012");
    expect(formatHts("6109100012")).toBe("6109.10.00.12");
    expect(formatHts("6109.10.0012")).toBe("6109.10.00.12");
    expect(isWellFormedHts("6109.10")).toBe(true);
    expect(isWellFormedHts("6109.1")).toBe(false);
  });

  it("measures agreement at HTS breakpoints", () => {
    expect(matchLevel("6109.10.00.12", "6109.10.00.12")).toBe(10);
    expect(matchLevel("6109.10.00.12", "6109.10.00.04")).toBe(8);
    expect(matchLevel("6109.10.00.12", "6109.90.10.07")).toBe(4);
    expect(matchLevel("6109.10.00.12", "6110.20.20.10")).toBe(2);
    expect(matchLevel("6109.10.00.12", "8518.30.20.00")).toBe(0);
    expect(matchLevel("6109.10.00.12", "6109.10")).toBe(6);
  });

  it("parses ruling numbers and CROSS URLs", () => {
    expect(normalizeRulingNumber("NY N338512")).toBe("N338512");
    expect(normalizeRulingNumber("HQ 961234")).toBe("961234");
    expect(normalizeRulingNumber("ny j81234")).toBe("J81234");
    expect(normalizeRulingNumber("12345")).toBeNull();
    expect(rulingNumberFromUrl("https://rulings.cbp.gov/ruling/N338512")).toBe("N338512");
    expect(rulingNumberFromUrl("https://example.com/ruling/N338512")).toBeNull();
  });
});

describe("tree", () => {
  it("strips USITC markup", () => {
    expect(cleanText("weighing not more than <il>10 kg</il>")).toBe("weighing not more than 10 kg");
  });

  it("keeps unnumbered superior lines in the path and inherits rates", () => {
    const l = findLine(LINES, "6109.10.00.12")!;
    expect(l.path).toEqual([
      "T-shirts, singlets, tank tops and similar garments, knitted or crocheted:",
      "Of cotton",
      "Men's or boys':",
      "Other T-shirts:",
      "Men's (338)",
    ]);
    expect(l.general).toBe("16.5%");
    expect(l.other).toBe("90%");
    expect(l.isLeaf).toBe(true);
    expect(l.footnotes).toEqual(["See 9903.88.15."]);
    expect(findLine(LINES, "6109.90.10.07")!.general).toBe("32%");
  });

  it("marks lines with children as non-leaf", () => {
    expect(findLine(LINES, "6109.10.00")!.isLeaf).toBe(false);
    expect(findLine(LINES, "6109")!.isLeaf).toBe(false);
  });

  it("prompts with declarable lines starred", () => {
    const text = linesToPrompt(LINES);
    expect(text).toContain("6109.10.00.12 * Of cotton > Men's or boys': > Other T-shirts: > Men's (338) [General 16.5%]");
    expect(text).toContain("6109.10.00 Of cotton");
  });
});

describe("compare", () => {
  const rulings = [
    { rulingNumber: "N111111", url: "", title: "", date: null, product: "", codes: ["6109.10.00.12"] },
    { rulingNumber: "N222222", url: "", title: "", date: null, product: "", codes: ["6110.20.20.10", "6109.90.10.07"] },
    { rulingNumber: "N333333", url: "", title: "", date: null, product: "", codes: ["6109.10.00.99"] },
  ];

  it("picks each ruling's best code, sorts by agreement and flags stale codes", () => {
    const rows = compareRulings("6109.10.00.12", rulings, LOADED);
    expect(rows.map((r) => [r.rulingNumber, r.level, r.bestCode])).toEqual([
      ["N111111", 10, "6109.10.00.12"],
      ["N333333", 8, "6109.10.00.99"],
      ["N222222", 4, "6109.90.10.07"],
    ]);
    expect(rows.find((r) => r.rulingNumber === "N333333")!.staleCodes).toEqual(["6109.10.00.99"]);
    // 6110 is not loaded, so we cannot call its code stale.
    expect(rows.find((r) => r.rulingNumber === "N222222")!.staleCodes).toEqual([]);
  });

  it("fails a code that is not in the official data", () => {
    const checks = buildChecks({
      classification: classification("6109.10.00.55"),
      line: findLine(LINES, "6109.10.00.55"),
      candidateHeadings: ["6109"],
      rulings: [],
      rulingSearchOk: true,
    });
    expect(checks[0]).toMatchObject({ name: "税号存在于现行 HTSUS", status: "fail" });
  });

  it("passes a supported code and surfaces chapter 99 footnotes", () => {
    const rows = compareRulings("6109.10.00.12", rulings.slice(0, 1), LOADED);
    const checks = buildChecks({
      classification: classification("6109.10.00.12"),
      line: findLine(LINES, "6109.10.00.12"),
      candidateHeadings: ["6109"],
      rulings: rows,
      rulingSearchOk: true,
    });
    const by = Object.fromEntries(checks.map((c) => [c.name, c.status]));
    expect(by["税号存在于现行 HTSUS"]).toBe("pass");
    expect(by["可申报的 10 位统计编码"]).toBe("pass");
    expect(by["CROSS 裁定比对"]).toBe("pass");
    expect(by["第 99 章附加关税"]).toBe("warn");
  });

  it("warns when a ruling puts the goods in another heading", () => {
    const rows = compareRulings("6109.10.00.12", [{ ...rulings[0], codes: ["6110.20.20.10"] }, rulings[0]], LOADED);
    const check = buildChecks({
      classification: classification("6109.10.00.12"),
      line: findLine(LINES, "6109.10.00.12"),
      candidateHeadings: ["6109"],
      rulings: rows,
      rulingSearchOk: true,
    }).find((c) => c.name === "CROSS 裁定比对")!;
    expect(check.status).toBe("warn");
  });
});

describe("searchRulings", () => {
  // Minimal stand-in for the SDK: one web search returning two CROSS pages.
  function fakeClient(answer: string) {
    const message = {
      stop_reason: "end_turn",
      content: [
        {
          type: "web_search_tool_result",
          content: [
            { type: "web_search_result", url: "https://rulings.cbp.gov/ruling/N338512", title: "NY N338512 - cotton T-shirt" },
            { type: "web_search_result", url: "https://rulings.cbp.gov/ruling/H123456", title: "HQ H123456" },
          ],
        },
        { type: "text", text: answer },
      ],
    };
    return { beta: { messages: { stream: () => ({ finalMessage: async () => message }) } } } as never;
  }

  it("keeps only rulings whose CROSS page was in the search results", async () => {
    const { searchRulings } = await import("@/lib/hts/classify");
    const answer = JSON.stringify([
      { rulingNumber: "NY N338512", date: "2024-01-05", product: "男式棉质针织T恤", codes: ["6109.10.0012"] },
      { rulingNumber: "N999999", date: null, product: "编造的裁定", codes: ["6109.10.0012"] },
      { rulingNumber: "H123456", date: "bad-date", product: "无税号", codes: ["61"] },
    ]);
    const out = await searchRulings(fakeClient(answer), { description: "cotton t-shirt" }, "cotton t-shirt");
    expect(out).toEqual([
      {
        rulingNumber: "N338512",
        url: "https://rulings.cbp.gov/ruling/N338512",
        title: "NY N338512 - cotton T-shirt",
        date: "2024-01-05",
        product: "男式棉质针织T恤",
        codes: ["6109.10.00.12"],
      },
    ]);
  });

  it("returns nothing when the answer is not JSON", async () => {
    const { searchRulings } = await import("@/lib/hts/classify");
    expect(await searchRulings(fakeClient("Sorry, no results."), { description: "x" }, "x")).toEqual([]);
  });
});
