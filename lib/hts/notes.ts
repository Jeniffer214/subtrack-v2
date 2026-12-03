import data from "@/data/hts-notes.json";
import type { LegalCitation } from "./types";

/**
 * Section and Chapter Notes of the HTSUS, extracted from the USITC chapter PDFs
 * by scripts/build-hts-notes.ts. Rebuild after each HTS revision.
 */
interface NotesData {
  source: string;
  revision: string;
  builtAt: string;
  gri: string;
  sections: Record<string, { title: string; notes: string; firstChapter: string }>;
  chapters: Record<string, { section: string; title: string; notes: string }>;
}

const NOTES = data as NotesData;

export const NOTES_REVISION = NOTES.revision;
export const NOTES_BUILT_AT = NOTES.builtAt;

export interface NoteDoc {
  key: string; // "GRI", "Section XI", "Chapter 61"
  title: string;
  text: string;
}

export function chapterPdfUrl(chapter: string): string {
  return `https://hts.usitc.gov/reststop/file?release=currentRelease&filename=${encodeURIComponent(`Chapter ${Number(chapter)}`)}`;
}

/** GRI plus the Section and Chapter Notes governing the given headings, deduplicated. */
export function notesForHeadings(headings: string[], data: NotesData = NOTES): NoteDoc[] {
  const docs: NoteDoc[] = [{ key: "GRI", title: "General Rules of Interpretation", text: data.gri }];
  const seen = new Set<string>(["GRI"]);
  for (const h of headings) {
    const ch = h.slice(0, 2);
    const chapter = data.chapters[ch];
    if (!chapter) continue;
    const sec = data.sections[chapter.section];
    const secKey = `Section ${chapter.section}`;
    if (sec && sec.notes && !seen.has(secKey)) {
      seen.add(secKey);
      docs.push({ key: secKey, title: sec.title, text: sec.notes });
    }
    const chKey = `Chapter ${Number(ch)}`;
    if (!seen.has(chKey)) {
      seen.add(chKey);
      docs.push({ key: chKey, title: chapter.title, text: chapter.notes || "(This chapter has no notes.)" });
    }
  }
  return docs;
}

/** One document by key, from the full data set ("Chapter 61", "Section XI", "GRI"). */
export function docForKey(key: string, data: NotesData = NOTES): NoteDoc | null {
  if (key === "GRI") return { key, title: "General Rules of Interpretation", text: data.gri };
  const ch = key.match(/^Chapter (\d+)$/);
  if (ch) {
    const c = data.chapters[ch[1].padStart(2, "0")];
    return c ? { key, title: c.title, text: c.notes } : null;
  }
  const sec = key.match(/^Section ([IVXL]+)$/);
  if (sec) {
    const s = data.sections[sec[1]];
    return s ? { key, title: s.title, text: s.notes } : null;
  }
  return null;
}

export function notesToPrompt(docs: NoteDoc[]): string {
  return docs.map((d) => `### ${d.key} — ${d.title}\n${d.text}`).join("\n\n");
}

/**
 * Normalize for verbatim matching: case, quote styles, PDF line-break hyphens
 * ("swim- wear"), and whitespace are not meaningful differences.
 */
export function normalizeForMatch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/(\w)-\s+(\w)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

/** Every "..."-separated fragment must appear in the text, in order. */
export function containsQuote(text: string, quote: string): boolean {
  const hay = normalizeForMatch(text);
  const parts = quote
    .split(/\.{3}|…/)
    .map(normalizeForMatch)
    .map((p) => p.replace(/^["']|["']$/g, "").trim())
    .filter(Boolean);
  if (!parts.length || parts.join("").length < 15) return false;
  let from = 0;
  for (const p of parts) {
    const at = hay.indexOf(p, from);
    if (at === -1) return false;
    from = at + p.length;
  }
  return true;
}

/** Which loaded document a citation's `source` names ("Chapter 61 Note 5" -> "Chapter 61"). */
export function docKeyOf(source: string): string | null {
  const ch = source.match(/Chapter\s+(\d{1,2})\b/i);
  if (ch) return `Chapter ${Number(ch[1])}`;
  const sec = source.match(/Section\s+([IVXL]+)\b/i);
  if (sec) return `Section ${sec[1].toUpperCase()}`;
  if (/\bGRI\b|General Rules?/i.test(source)) return "GRI";
  return null;
}

/**
 * Check each citation's quote against the official text. "verified": found in
 * the document its source names. "wrong_source": found, but in a different
 * document. "not_found": not in any loaded document.
 */
export function verifyCitations(cites: Omit<LegalCitation, "status" | "foundIn">[], docs: NoteDoc[]): LegalCitation[] {
  return cites.map((c) => {
    const key = docKeyOf(c.source);
    // The model may cite a chapter we did not send (e.g. an exclusion note); check it too.
    const named = docs.find((d) => d.key === key) ?? (key ? docForKey(key) : null);
    if (named && containsQuote(named.text, c.quote)) return { ...c, status: "verified", foundIn: named.key };
    const other = docs.find((d) => containsQuote(d.text, c.quote));
    if (other) return { ...c, status: "wrong_source", foundIn: other.key };
    return { ...c, status: "not_found", foundIn: null };
  });
}
