/** HTS code helpers: normalization, formatting and digit-level comparison. */

/** Strip everything but digits: "6109.10.00.12" -> "6109100012". */
export function digitsOf(code: string): string {
  return code.replace(/\D/g, "");
}

/** Format a digit string the way the HTSUS prints it: 4 / 6 / 8 / 10 digits. */
export function formatHts(code: string): string {
  const d = digitsOf(code);
  const parts = [d.slice(0, 4), d.slice(4, 6), d.slice(6, 8), d.slice(8, 10)].filter(Boolean);
  return parts.join(".");
}

/** A US HTS line number has 4, 6, 8 or 10 digits. */
export function isWellFormedHts(code: string): boolean {
  return /^(\d{4}|\d{6}|\d{8}|\d{10})$/.test(digitsOf(code));
}

export function headingOf(code: string): string {
  return digitsOf(code).slice(0, 4);
}

export function chapterOf(code: string): string {
  return digitsOf(code).slice(0, 2);
}

/**
 * Agreement level between two codes, as the number of leading digits that match
 * at HTS breakpoints (2 = chapter, 4 = heading, 6 = HS subheading, 8 = US tariff
 * line, 10 = statistical suffix). 0 means a different chapter.
 */
export type MatchLevel = 0 | 2 | 4 | 6 | 8 | 10;

export function matchLevel(a: string, b: string): MatchLevel {
  const x = digitsOf(a);
  const y = digitsOf(b);
  const max = Math.min(x.length, y.length);
  let level: MatchLevel = 0;
  for (const n of [2, 4, 6, 8, 10] as const) {
    if (n > max) break;
    if (x.slice(0, n) !== y.slice(0, n)) break;
    level = n;
  }
  return level;
}

export const MATCH_LABEL: Record<MatchLevel, string> = {
  10: "10 位完全一致",
  8: "8 位税号一致（统计后缀不同）",
  6: "6 位 HS 子目一致",
  4: "4 位品目一致",
  2: "仅章一致",
  0: "章都不同",
};

/** CBP ruling numbers: "N338512", "H301619", "NY 812345", "HQ 961234", "NY J81234". */
export function normalizeRulingNumber(raw: string): string | null {
  const m = raw.toUpperCase().replace(/\s+/g, " ").match(/\b(?:NY|HQ)?\s?([A-Z]?\d{5,6})\b/);
  if (!m) return null;
  const id = m[1];
  // Bare 5-digit numbers are too ambiguous to be ruling numbers.
  if (/^\d{5}$/.test(id)) return null;
  return id;
}

/** CROSS ruling page for a ruling number. */
export function rulingUrl(rulingNumber: string): string {
  return `https://rulings.cbp.gov/ruling/${encodeURIComponent(rulingNumber)}`;
}

/** CROSS search page for a free-text term, for the user to check by hand. */
export function crossSearchUrl(term: string): string {
  const q = new URLSearchParams({ term, collection: "ALL", sortBy: "RELEVANCE", pageSize: "30", page: "1" });
  return `https://rulings.cbp.gov/search?${q.toString()}`;
}

/** Ruling number from a rulings.cbp.gov/ruling/... URL. */
export function rulingNumberFromUrl(url: string): string | null {
  const m = url.match(/rulings\.cbp\.gov\/ruling\/([A-Za-z]?\d{5,6})\b/);
  return m ? m[1].toUpperCase() : null;
}
