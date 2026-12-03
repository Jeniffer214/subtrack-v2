import { digitsOf, formatHts } from "./codes";
import type { HtsLine, UsitcRow } from "./types";

/** Remove the light HTML the USITC API embeds (e.g. "<il>10 kg</il>"). */
export function cleanText(s: string | null | undefined): string {
  return (s ?? "")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function footnoteTexts(row: UsitcRow): string[] {
  return (row.footnotes ?? []).map((f) => cleanText(f.value)).filter(Boolean);
}

/**
 * Resolve every numbered line in an exportList slice into an HtsLine: its full
 * description path (unnumbered superior lines like "Men's or boys':" included),
 * the duty rate it inherits, and whether it is a declarable leaf.
 */
export function buildLines(rows: UsitcRow[]): HtsLine[] {
  const stack: { indent: number; description: string; general: string; special: string; other: string }[] = [];
  const lines: HtsLine[] = [];

  for (const row of rows) {
    const indent = Number(row.indent) || 0;
    const description = cleanText(row.description);
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const parent = stack[stack.length - 1];

    const general = cleanText(row.general) || parent?.general || "";
    const special = cleanText(row.special) || parent?.special || "";
    const other = cleanText(row.other) || parent?.other || "";
    stack.push({ indent, description, general, special, other });

    const digits = digitsOf(row.htsno ?? "");
    if (!digits) continue;
    lines.push({
      code: formatHts(digits),
      digits: digits.length,
      indent,
      description,
      path: stack.map((s) => s.description),
      general,
      special,
      other,
      units: row.units ?? [],
      footnotes: footnoteTexts(row),
      isLeaf: true,
    });
  }

  // A line is a leaf unless a later line with a longer code extends it.
  for (let i = 0; i < lines.length; i++) {
    const d = digitsOf(lines[i].code);
    const next = lines[i + 1];
    if (next && digitsOf(next.code).startsWith(d) && digitsOf(next.code).length > d.length) {
      lines[i].isLeaf = false;
    }
  }
  return lines;
}

/** Exact line for a code, or null when the code is not in the loaded data. */
export function findLine(lines: HtsLine[], code: string): HtsLine | null {
  const d = digitsOf(code);
  return lines.find((l) => digitsOf(l.code) === d) ?? null;
}

/** Compact text of a heading tree for the model: one line per numbered code. */
export function linesToPrompt(lines: HtsLine[]): string {
  return lines
    .map((l) => {
      const rate = l.isLeaf && l.general ? ` [General ${l.general}]` : "";
      const leaf = l.isLeaf ? " *" : "";
      // Full path below the heading, so unnumbered lines like "Men's or boys':" are kept.
      const text = l.digits === 4 ? l.description : l.path.slice(1).join(" > ");
      return `${l.code}${leaf} ${text}${rate}`;
    })
    .join("\n");
}
