import { describe, expect, it } from "vitest";
import { buildChecks } from "@/lib/hts/compare";
import { containsQuote, docKeyOf, NOTES_REVISION, notesForHeadings, verifyCitations } from "@/lib/hts/notes";
import { parseChapterText, parseGriText } from "@/lib/hts/notes-parse";

// Layout text in the shape `pdftotext -layout` gives for a section's first chapter.
const FIXTURE = `                         Harmonized Tariff Schedule of the United States Revision 23 (2026)
                                       Annotated for Statistical Reporting Purposes
                                              SECTION XI
                                    TEXTILES AND TEXTILE ARTICLES
                                                                                     XI-1
Notes
1.    This section does not cover:
     (a) Animal brush-making bristles (heading 0502);
\f                         Harmonized Tariff Schedule of the United States Revision 23 (2026)
                                       Annotated for Statistical Reporting Purposes
                                              CHAPTER 61
                     ARTICLES OF APPAREL AND CLOTHING ACCESSORIES, KNITTED OR CROCHETED
                                                                                         XI
                                                                                       61-1
Notes:

1.   This chapter applies only to made up knitted or crocheted articles.
                         Harmonized Tariff Schedule of the United States Revision 23 (2026)
                                       Annotated for Statistical Reporting Purposes
XI
61-2
Notes (con.)

5.   Heading 6109 does not cover garments with a drawstring.

Additional U.S. Note

1.   For the purpose of heading 6111, the term "sets" means two or more different garments.
  Heading/ Stat.                                       Unit              Rates of Duty
6101               Men's or boys' overcoats
`;

describe("notes-parse", () => {
  const parsed = parseChapterText(FIXTURE);

  it("splits section and chapter notes and drops page furniture", () => {
    expect(parsed.revision).toBe("Revision 23 (2026)");
    expect(parsed.section).toEqual({
      roman: "XI",
      title: "TEXTILES AND TEXTILE ARTICLES",
      notes: "Notes\n1.    This section does not cover:\n     (a) Animal brush-making bristles (heading 0502);",
    });
    expect(parsed.chapter.number).toBe("61");
    expect(parsed.chapter.title).toBe("ARTICLES OF APPAREL AND CLOTHING ACCESSORIES, KNITTED OR CROCHETED");
  });

  it("keeps all note kinds and stops at the tariff table", () => {
    const n = parsed.chapter.notes;
    expect(n.startsWith("Notes:")).toBe(true);
    expect(n).toContain("5.   Heading 6109 does not cover garments with a drawstring.");
    expect(n).toContain("Additional U.S. Note");
    expect(n).not.toMatch(/Harmonized Tariff|Annotated for|\(con\.\)|61-2|Overcoats|Heading\/ Stat/i);
  });

  it("parses the GRI page", () => {
    expect(parseGriText("Harmonized Tariff Schedule\n  GENERAL RULES OF INTERPRETATION\n  1. The table of contents...\n")).toBe("1. The table of contents...");
  });
});

describe("notes data", () => {
  it("is built from a named revision", () => {
    expect(NOTES_REVISION).toMatch(/Revision \d+ \(\d{4}\)|Basic Edition/);
  });

  it("collects GRI, section and chapter notes for headings, deduplicated", () => {
    const docs = notesForHeadings(["6109", "6105", "6205"]);
    expect(docs.map((d) => d.key)).toEqual(["GRI", "Section XI", "Chapter 61", "Chapter 62"]);
    expect(docs[2].text).toContain("Heading 6109 does not cover garments with a drawstring");
  });

  it("maps citation sources to documents", () => {
    expect(docKeyOf("Chapter 61 Note 5")).toBe("Chapter 61");
    expect(docKeyOf("Section xvi Note 3")).toBe("Section XVI");
    expect(docKeyOf("GRI 3(b)")).toBe("GRI");
    expect(docKeyOf("Explanatory Note")).toBeNull();
  });
});

describe("citation verification (real notes text)", () => {
  const docs = notesForHeadings(["6109"]);

  it("matches across quote styles, line-break hyphens and ellipses", () => {
    const ch61 = docs.find((d) => d.key === "Chapter 61")!.text;
    expect(containsQuote(ch61, "shorts (other than swimwear), a skirt")).toBe(true);
    expect(containsQuote(ch61, "The term “suit” means a set of garments ... in identical fabric")).toBe(true);
    expect(containsQuote(ch61, "short")).toBe(false); // too short to mean anything
  });

  it("verifies, flags wrong sources and rejects paraphrases", () => {
    const out = verifyCitations(
      [
        { source: "Chapter 61 Note 5", quote: "Heading 6109 does not cover garments with a drawstring, ribbed waistband", relevance: "" },
        { source: "Section XI Note 1", quote: "Heading 6109 does not cover garments with a drawstring", relevance: "" },
        { source: "Chapter 61 Note 5", quote: "Heading 6109 excludes any garment that has a drawstring", relevance: "" },
        { source: "Chapter 62 Note 1", quote: "This chapter applies only to made up articles of any textile fabric other than wadding", relevance: "" },
      ],
      docs,
    );
    expect(out.map((c) => [c.status, c.foundIn])).toEqual([
      ["verified", "Chapter 61"],
      ["wrong_source", "Chapter 61"],
      ["not_found", null],
      ["verified", "Chapter 62"], // not sent to the model, still checked
    ]);
  });

  it("turns citation results into a check", () => {
    const base = { code: "6109.10.00.12", confidence: "高" as const, summary: "", productFacts: [], griSteps: [], alternatives: [], missingInfo: [] };
    const run = (legalNotes: ReturnType<typeof verifyCitations>) =>
      buildChecks({ classification: { ...base, legalNotes }, line: null, candidateHeadings: ["6109"], rulings: [], rulingSearchOk: true }).find(
        (c) => c.name === "类注 / 章注引用核对",
      )!;
    const ok = verifyCitations([{ source: "Chapter 61 Note 1", quote: "This chapter applies only to made up knitted or crocheted articles", relevance: "" }], docs);
    expect(run(ok).status).toBe("pass");
    expect(run([{ ...ok[0], status: "not_found", foundIn: null }]).status).toBe("fail");
    expect(run([]).status).toBe("warn");
  });
});
