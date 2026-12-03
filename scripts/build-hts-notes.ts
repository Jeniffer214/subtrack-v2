/**
 * Rebuild data/hts-notes.json from the current USITC release:
 *   node scripts/build-hts-notes.ts
 * Needs `pdftotext` (poppler-utils). Run after each HTS revision.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseChapterText, parseGriText } from "../lib/hts/notes-parse.ts";

const BASE = "https://hts.usitc.gov/reststop/file?release=currentRelease&filename=";
const OUT = path.join(import.meta.dirname, "..", "data", "hts-notes.json");
const RESERVED = new Set([77]); // Chapter 77 is reserved for future use.
const work = mkdtempSync(path.join(tmpdir(), "hts-notes-"));

async function pdfText(name: string): Promise<string | null> {
  const res = await fetch(BASE + encodeURIComponent(name), { signal: AbortSignal.timeout(120_000) });
  const buf = Buffer.from(await res.arrayBuffer());
  if (!res.ok || buf.subarray(0, 5).toString() !== "%PDF-") return null;
  const file = path.join(work, `${name.replace(/\W+/g, "_")}.pdf`);
  writeFileSync(file, buf);
  return execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8", maxBuffer: 64 << 20 });
}

const chapters: Record<string, { section: string; title: string; notes: string }> = {};
const sections: Record<string, { title: string; notes: string; firstChapter: string }> = {};
const revisions = new Set<string>();

try {
  const numbers = Array.from({ length: 97 }, (_, i) => i + 1).filter((n) => !RESERVED.has(n));
  // Fetch 4 at a time, but parse in chapter order: section notes carry forward.
  const texts: (string | null)[] = [];
  for (let i = 0; i < numbers.length; i += 4) {
    const batch = numbers.slice(i, i + 4);
    texts.push(...(await Promise.all(batch.map((n) => pdfText(`Chapter ${n}`)))));
    process.stdout.write(`.${batch.at(-1)}`);
  }
  console.log();

  let currentSection = "";
  numbers.forEach((n, i) => {
    const text = texts[i];
    if (!text) throw new Error(`Chapter ${n}: download failed`);
    const parsed = parseChapterText(text);
    if (Number(parsed.chapter.number) !== n) throw new Error(`Chapter ${n}: parsed as ${parsed.chapter.number}`);
    if (parsed.revision) revisions.add(parsed.revision);
    if (parsed.section) {
      currentSection = parsed.section.roman;
      sections[currentSection] = { title: parsed.section.title, notes: parsed.section.notes, firstChapter: parsed.chapter.number };
    }
    chapters[parsed.chapter.number] = { section: currentSection, title: parsed.chapter.title, notes: parsed.chapter.notes };
  });

  const gri = await pdfText("General Rules of Interpretation");
  if (!gri) throw new Error("GRI download failed");

  const data = {
    source: "USITC HTSUS chapter PDFs (hts.usitc.gov)",
    revision: [...revisions].join(" / "),
    builtAt: new Date().toISOString().slice(0, 10),
    gri: parseGriText(gri),
    sections,
    chapters,
  };
  writeFileSync(OUT, JSON.stringify(data, null, 1) + "\n");
  console.log(`wrote ${OUT}: ${Object.keys(chapters).length} chapters, ${Object.keys(sections).length} sections, ${data.revision}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
