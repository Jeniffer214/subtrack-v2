import type { MatchLevel } from "./codes";

/** One row as returned by the USITC HTS REST API (exportList / search). */
export interface UsitcRow {
  htsno: string;
  indent: string | number;
  description: string;
  general?: string | null;
  special?: string | null;
  other?: string | null;
  units?: string[] | null;
  footnotes?: { columns?: string[]; value?: string; type?: string }[] | null;
  superior?: string | null;
}

/** A numbered HTS line with its full description path resolved. */
export interface HtsLine {
  code: string; // formatted, e.g. "6109.10.00.12"
  digits: number; // 4, 6, 8 or 10
  indent: number;
  description: string;
  /** Descriptions of every ancestor line (numbered or not), heading first, this line last. */
  path: string[];
  /** Column 1 General rate; inherited from the nearest ancestor that states one. */
  general: string;
  special: string;
  other: string;
  units: string[];
  footnotes: string[];
  /** No deeper numbered line under it: a code you can declare. */
  isLeaf: boolean;
}

export interface ProductInput {
  description: string;
  material?: string;
  function?: string;
  origin?: string;
  extra?: string;
}

export interface GriStep {
  rule: string; // "GRI 1", "GRI 3(b)", "GRI 6", "Section XI Note 14", ...
  analysis: string;
}

export interface LegalCitation {
  source: string; // "Chapter 61 Note 5", "Section XI Note 14", "GRI 3(b)"
  quote: string; // verbatim excerpt of the official text
  relevance: string; // why it matters for this product
  status: "verified" | "wrong_source" | "not_found";
  foundIn: string | null; // document where the quote was actually found
}

export interface Alternative {
  code: string;
  whyRejected: string;
}

export interface Classification {
  code: string;
  confidence: "高" | "中" | "低";
  summary: string;
  productFacts: string[];
  griSteps: GriStep[];
  legalNotes: LegalCitation[];
  alternatives: Alternative[];
  missingInfo: string[];
}

export interface RulingRef {
  rulingNumber: string;
  url: string;
  title: string;
  date: string | null;
  product: string;
  codes: string[]; // formatted HTS codes the ruling assigned
}

export interface RulingComparison extends RulingRef {
  bestCode: string | null;
  level: MatchLevel;
  /** Codes in the ruling that no longer appear in the current HTS data we loaded. */
  staleCodes: string[];
}

export type CheckStatus = "pass" | "warn" | "fail";

export interface Check {
  name: string;
  status: CheckStatus;
  detail: string;
}

export interface ClassifyResult {
  mode: "ai" | "lookup";
  input: ProductInput;
  classification: Classification | null;
  line: HtsLine | null;
  candidateHeadings: { heading: string; reason: string }[];
  rulings: RulingComparison[];
  rulingSearch: { status: "ok" | "unavailable" | "none"; terms: string; manualUrl: string; note?: string };
  checks: Check[];
  notesRevision: string;
  notesChapters: { chapter: string; title: string; pdfUrl: string }[];
  keywordMatches: HtsLine[];
  model?: string;
  generatedAt: string;
}
