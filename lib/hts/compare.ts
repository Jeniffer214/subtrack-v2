import { digitsOf, formatHts, headingOf, matchLevel, MATCH_LABEL, type MatchLevel } from "./codes";
import { findLine } from "./tree";
import type { Check, Classification, HtsLine, RulingComparison, RulingRef } from "./types";

/**
 * Compare our code with each ruling's codes. A ruling can list several codes
 * (one per item); the best-matching one is what we compare against.
 * `loaded` maps 4-digit headings to the current HTS lines we fetched; a ruling
 * code under a loaded heading that is not in the current data is "stale"
 * (renumbered or deleted since the ruling was issued).
 */
export function compareRulings(
  ourCode: string | null,
  rulings: RulingRef[],
  loaded: Map<string, HtsLine[]>,
): RulingComparison[] {
  return rulings
    .map((r) => {
      let bestCode: string | null = null;
      let level: MatchLevel = 0;
      for (const c of r.codes) {
        const l = ourCode ? matchLevel(ourCode, c) : 0;
        if (bestCode === null || l > level) {
          bestCode = c;
          level = l;
        }
      }
      const staleCodes = r.codes.filter((c) => {
        const lines = loaded.get(headingOf(c));
        return lines !== undefined && digitsOf(c).length >= 8 && !findLine(lines, c);
      });
      return { ...r, bestCode, level, staleCodes };
    })
    .sort((a, b) => b.level - a.level);
}

/** Share of rulings agreeing at each level, for a one-line summary. */
export function agreementSummary(rows: RulingComparison[]): { n: number; atLeast: Record<4 | 6 | 8, number> } {
  const n = rows.length;
  const count = (lvl: number) => rows.filter((r) => r.level >= lvl).length;
  return { n, atLeast: { 4: count(4), 6: count(6), 8: count(8) } };
}

/**
 * Deterministic checks run after the model answers. None of them trusts the
 * model: they only look at the official HTS data and the rulings we retrieved.
 */
export function buildChecks(input: {
  classification: Classification | null;
  line: HtsLine | null;
  candidateHeadings: string[];
  rulings: RulingComparison[];
  rulingSearchOk: boolean;
}): Check[] {
  const { classification, line, candidateHeadings, rulings, rulingSearchOk } = input;
  const checks: Check[] = [];
  if (!classification) return checks;
  const code = formatHts(classification.code);

  checks.push(
    line
      ? { name: "税号存在于现行 HTSUS", status: "pass", detail: `${code} 在 USITC 官方数据中存在。` }
      : { name: "税号存在于现行 HTSUS", status: "fail", detail: `${code} 不在 USITC 当前数据中，结果不可用。` },
  );

  if (line) {
    checks.push(
      line.isLeaf && line.digits === 10
        ? { name: "可申报的 10 位统计编码", status: "pass", detail: "已到末级，可直接用于报关。" }
        : {
            name: "可申报的 10 位统计编码",
            status: "warn",
            detail: line.isLeaf
              ? `该编码只有 ${line.digits} 位，请确认统计后缀。`
              : "该编码下还有更细的子目，需要继续细分。",
          },
    );
  }

  checks.push(
    candidateHeadings.includes(headingOf(code))
      ? { name: "最终品目在候选品目中", status: "pass", detail: `品目 ${headingOf(code)} 来自第一轮分析，并已加载官方条文比对。` }
      : { name: "最终品目在候选品目中", status: "warn", detail: `品目 ${headingOf(code)} 不在第一轮候选中，推理链可能不完整。` },
  );

  if (!rulingSearchOk) {
    checks.push({ name: "CROSS 裁定比对", status: "warn", detail: "未能检索 CROSS，请用下方链接手动核对。" });
  } else if (rulings.length === 0) {
    checks.push({ name: "CROSS 裁定比对", status: "warn", detail: "没有检索到可比裁定：分类缺少先例支持，建议人工复核。" });
  } else {
    const s = agreementSummary(rulings);
    const disagree = rulings.filter((r) => r.level < 4);
    const status = s.atLeast[6] > 0 && disagree.length === 0 ? "pass" : s.atLeast[4] > 0 ? "warn" : "fail";
    const parts = [`${s.n} 份裁定中，${s.atLeast[4]} 份品目一致、${s.atLeast[6]} 份 6 位一致、${s.atLeast[8]} 份 8 位一致`];
    if (disagree.length) parts.push(`${disagree.map((r) => r.rulingNumber).join("、")} 归入不同品目，需对比商品差异`);
    checks.push({ name: "CROSS 裁定比对", status, detail: parts.join("；") + "。" });
  }

  const cites = classification.legalNotes;
  if (cites.length === 0) {
    checks.push({ name: "类注 / 章注引用核对", status: "warn", detail: "判定没有引用任何类注或章注，请人工确认是否有排除条款。" });
  } else {
    const bad = cites.filter((c) => c.status !== "verified");
    checks.push({
      name: "类注 / 章注引用核对",
      status: bad.length === 0 ? "pass" : bad.some((c) => c.status === "not_found") ? "fail" : "warn",
      detail:
        bad.length === 0
          ? `${cites.length} 条引文均已在官方注释原文中逐字找到。`
          : `${cites.length} 条引文中 ${bad.length} 条未通过：${bad
              .map((c) => (c.status === "not_found" ? `"${c.source}" 原文中找不到` : `"${c.source}" 实际出自 ${c.foundIn}`))
              .join("；")}。`,
    });
  }

  const stale = rulings.filter((r) => r.staleCodes.length);
  if (stale.length) {
    checks.push({
      name: "裁定中的旧税号",
      status: "warn",
      detail: `${stale.map((r) => `${r.rulingNumber}（${r.staleCodes.join("、")}）`).join("；")} 的税号已不在现行税则中，可能因税则修订而改号。`,
    });
  }

  if (line && line.footnotes.some((f) => /9903\./.test(f))) {
    checks.push({
      name: "第 99 章附加关税",
      status: "warn",
      detail: `税则脚注引用了第 99 章（${line.footnotes.filter((f) => /9903\./.test(f)).join("；")}），可能有 301/232 等附加税，按原产国另行核对。`,
    });
  }

  if (classification.confidence === "低" || classification.missingInfo.length) {
    checks.push({
      name: "信息完整度",
      status: classification.confidence === "低" ? "fail" : "warn",
      detail: classification.missingInfo.length
        ? `还缺 ${classification.missingInfo.length} 项关键信息，补充后结论可能改变。`
        : "模型自评置信度低。",
    });
  }
  return checks;
}

export { MATCH_LABEL };
