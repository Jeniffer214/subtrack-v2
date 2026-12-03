/**
 * Extract Section and Chapter Notes from the text of a USITC chapter PDF
 * (`pdftotext -layout`). Notes come before the tariff table; the first chapter
 * of a section also carries that section's notes.
 *
 * No imports, so the build script can run this file with plain `node`.
 */

export interface ParsedChapter {
  revision: string | null;
  section: { roman: string; title: string; notes: string } | null;
  chapter: { number: string; title: string; notes: string };
}

const PAGE_HEADER = [
  /Harmonized Tariff Schedule of the United States/,
  /Annotated for Statistical Reporting Purposes/,
  /^\s*(?:[IVXL]+|[IVXL]+-\d+|\d+-\d+|GN p\.\s*\d+)\s*$/, // "XI", "XI-1", "61-2", "GN p.1"
  /^\s*[IVXL]+\s+\d+-\d+\s*$/,
  /\(con\.\)\s*$/, // "Notes (con.)" repeated on continuation pages
];

const TABLE_START = /^\s*Heading\/\s+Stat\./;

/** Trim trailing spaces, drop the common left margin, squeeze blank runs. */
function tidy(lines: string[]): string {
  const trimmed = lines.map((l) => l.replace(/\s+$/, ""));
  while (trimmed.length && !trimmed[0]) trimmed.shift();
  while (trimmed.length && !trimmed[trimmed.length - 1]) trimmed.pop();
  const indents = trimmed.filter(Boolean).map((l) => l.match(/^ */)![0].length);
  const margin = indents.length ? Math.min(...indents) : 0;
  return trimmed
    .map((l) => l.slice(margin))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
}

/** Title lines run from the SECTION/CHAPTER line to the first "Notes"-style heading. */
function splitTitle(lines: string[]): { title: string; body: string[] } {
  const i = lines.findIndex((l) => /^\s*(?:(?:Additional\s+)?U\.S\.\s+|Subheading\s+|Statistical\s+)?Notes?:?\s*$/.test(l));
  const cut = i === -1 ? lines.length : i;
  const title = lines
    .slice(0, cut)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ");
  return { title, body: i === -1 ? [] : lines.slice(i) };
}

export function parseChapterText(text: string): ParsedChapter {
  const revision = text.match(/Revision\s+\d+\s*\(\d{4}\)/)?.[0] ?? (text.match(/Basic Edition\s*\(\d{4}\)/)?.[0] ?? null);
  const all = text.replace(/\f/g, "\n").split("\n");

  const end = all.findIndex((l) => TABLE_START.test(l));
  const head = (end === -1 ? all : all.slice(0, end)).filter((l) => !PAGE_HEADER.some((re) => re.test(l)));

  const secAt = head.findIndex((l) => /^\s*SECTION\s+[IVXL]+\s*$/.test(l));
  const chAt = head.findIndex((l) => /^\s*CHAPTER\s+\d+\s*$/.test(l));
  if (chAt === -1) throw new Error("CHAPTER heading not found");

  let section: ParsedChapter["section"] = null;
  if (secAt !== -1 && secAt < chAt) {
    const roman = head[secAt].trim().split(/\s+/)[1];
    const { title, body } = splitTitle(head.slice(secAt + 1, chAt));
    section = { roman, title, notes: tidy(body) };
  }

  const number = head[chAt].trim().split(/\s+/)[1].padStart(2, "0");
  const { title, body } = splitTitle(head.slice(chAt + 1));
  return { revision, section, chapter: { number, title, notes: tidy(body) } };
}

/** Text of the General Rules of Interpretation PDF, page furniture removed. */
export function parseGriText(text: string): string {
  const lines = text
    .replace(/\f/g, "\n")
    .split("\n")
    .filter((l) => !PAGE_HEADER.some((re) => re.test(l)));
  const start = lines.findIndex((l) => /GENERAL RULES OF INTERPRETATION/.test(l));
  return tidy(start === -1 ? lines : lines.slice(start + 1));
}
