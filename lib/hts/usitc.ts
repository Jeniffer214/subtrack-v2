import { digitsOf } from "./codes";
import { buildLines } from "./tree";
import type { HtsLine, UsitcRow } from "./types";

/**
 * Client for the official USITC HTS REST API (https://hts.usitc.gov/reststop).
 * Responses are cached in-process for 12 hours: the schedule changes a few times
 * a year, and each heading is requested by many classifications.
 */
const BASE = "https://hts.usitc.gov/reststop";
const TTL_MS = 12 * 3_600_000;
const cache = new Map<string, { at: number; value: unknown }>();

async function getJson<T>(url: string): Promise<T> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as T;
  const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`USITC ${res.status} for ${url}`);
  const value = (await res.json()) as T;
  if (cache.size > 500) cache.clear();
  cache.set(url, { at: Date.now(), value });
  return value;
}

/** Every line of one 4-digit heading, with paths and inherited rates resolved. */
export async function fetchHeading(heading: string): Promise<HtsLine[]> {
  const h = digitsOf(heading).slice(0, 4);
  if (h.length !== 4) return [];
  const next = String(Number(h) + 1).padStart(4, "0");
  const rows = await getJson<UsitcRow[]>(`${BASE}/exportList?from=${h}&to=${next}&format=JSON&styles=false`);
  // exportList includes the first row of `to`; keep only this heading. Unnumbered
  // rows carry an empty htsno and belong to the heading they appear in.
  let inHeading = false;
  const own = rows.filter((r) => {
    const d = digitsOf(r.htsno ?? "");
    if (d) inHeading = d.startsWith(h);
    return inHeading;
  });
  return buildLines(own);
}

/** Free-text search; the USITC index is literal, so results are a hint, not an answer. */
export async function keywordSearch(keyword: string, limit = 15): Promise<HtsLine[]> {
  const rows = await getJson<UsitcRow[]>(`${BASE}/search?keyword=${encodeURIComponent(keyword)}`);
  // Chapter 99 (temporary/additional duties) and 98 (special provisions) are not
  // product classifications.
  const product = rows.filter((r) => {
    const d = digitsOf(r.htsno ?? "");
    return d.length >= 4 && !d.startsWith("99") && !d.startsWith("98");
  });
  // Search hits are not a contiguous tree, so resolve each row on its own.
  return product
    .slice(0, limit)
    .flatMap((r) => buildLines([r]))
    .map((l) => ({ ...l, isLeaf: l.digits === 10 }));
}
