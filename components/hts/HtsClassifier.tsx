"use client";

import { useState } from "react";
import { MATCH_LABEL, type MatchLevel } from "@/lib/hts/codes";
import type { Check, ClassifyResult, HtsLine, LegalCitation } from "@/lib/hts/types";

const EXAMPLES = [
  {
    label: "棉质针织 T 恤",
    description: "Men's short-sleeve crew-neck T-shirt, knitted jersey fabric, no pockets",
    material: "100% cotton, knitted",
    function: "Outerwear for men",
  },
  {
    label: "蓝牙耳机",
    description: "True wireless Bluetooth earbuds with charging case and built-in microphone",
    material: "Plastic housing, lithium-ion battery",
    function: "Listening to audio from a phone and making calls",
  },
  {
    label: "不锈钢保温杯",
    description: "Double-wall vacuum insulated stainless steel tumbler with lid, 20 oz",
    material: "Stainless steel body, plastic lid",
    function: "Keeping beverages hot or cold",
  },
];

const CITE_LABEL: Record<LegalCitation["status"], (foundIn: string | null) => string> = {
  verified: () => "✓ 原文已核对",
  wrong_source: (f) => `! 原文在 ${f}，出处标错`,
  not_found: () => "✕ 原文中找不到，勿采信",
};

const STATUS_ICON: Record<Check["status"], string> = { pass: "✓", warn: "!", fail: "✕" };

function usitcUrl(code: string) {
  return `https://hts.usitc.gov/search?query=${encodeURIComponent(code)}`;
}

function LevelBadge({ level }: { level: MatchLevel }) {
  const cls = level >= 8 ? "ok" : level >= 4 ? "mid" : "bad";
  return <span className={`lvl ${cls}`}>{MATCH_LABEL[level]}</span>;
}

function LineTable({ lines }: { lines: HtsLine[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>税号</th>
            <th>官方描述</th>
            <th>普通税率</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.code}>
              <td>
                <a href={usitcUrl(l.code)} target="_blank" rel="noreferrer">
                  {l.code}
                </a>
              </td>
              <td className="wrap">{l.description}</td>
              <td>{l.general || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function HtsClassifier({ aiEnabled }: { aiEnabled: boolean }) {
  const [form, setForm] = useState({ description: "", material: "", function: "", origin: "", extra: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ClassifyResult | null>(null);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/hts/classify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `请求失败 (${res.status})`);
      setResult(data as ClassifyResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  const c = result?.classification;
  const line = result?.line;

  return (
    <>
      <form className="card hts-form" onSubmit={submit}>
        <div className="examples">
          <span className="muted">示例：</span>
          {EXAMPLES.map((ex) => (
            <button
              type="button"
              key={ex.label}
              className="chip"
              onClick={() => setForm({ description: ex.description, material: ex.material, function: ex.function, origin: "", extra: "" })}
            >
              {ex.label}
            </button>
          ))}
        </div>
        <label>
          <span>
            商品描述 <span className="req">*</span>
          </span>
          <textarea rows={3} value={form.description} onChange={set("description")} placeholder="商品名称、款式、结构、包装形式……中英文均可" required />
        </label>
        <div className="grid2">
          <label>
            材质 / 成分（按重量）
            <input value={form.material} onChange={set("material")} placeholder="如 60% 棉 40% 涤纶，针织" />
          </label>
          <label>
            功能 / 用途
            <input value={form.function} onChange={set("function")} placeholder="如 户外运动穿着；家用厨房" />
          </label>
          <label>
            原产国
            <input value={form.origin} onChange={set("origin")} placeholder="如 China（影响附加关税，不影响归类）" />
          </label>
          <label>
            其他细节
            <input value={form.extra} onChange={set("extra")} placeholder="尺寸、是否带电机、是否成套、适用性别等" />
          </label>
        </div>
        <button className="btn primary" disabled={loading || form.description.trim().length < 3}>
          {loading ? "分析中…" : aiEnabled ? "开始归类" : "查询税则"}
        </button>
        {loading && aiEnabled && (
          <p className="muted small">依次执行：识别归类要素 → 拉取 USITC 官方条文 → 检索 CBP CROSS 裁定 → 按 GRI 判定 → 自动校验。通常需要 30–90 秒。</p>
        )}
      </form>

      {error && <div className="banner">{error}</div>}

      {result?.mode === "lookup" && (
        <div className="card">
          <h2>USITC 关键词检索结果</h2>
          <p className="muted">未配置 ANTHROPIC_API_KEY，只能做官方索引的关键词检索（索引为英文，需输入英文关键词），没有推理与裁定比对。</p>
          {result.keywordMatches.length ? <LineTable lines={result.keywordMatches} /> : <p>没有匹配的条目。</p>}
          <p>
            <a href={result.rulingSearch.manualUrl} target="_blank" rel="noreferrer">
              在 CROSS 中手动检索裁定 →
            </a>
          </p>
        </div>
      )}

      {c && (
        <>
          <section className="card result-head">
            <div className="code-row">
              <span className="big-code">{c.code}</span>
              <span className={`conf conf-${c.confidence}`}>置信度：{c.confidence}</span>
              <a href={usitcUrl(c.code)} target="_blank" rel="noreferrer">
                USITC 原文 ↗
              </a>
            </div>
            <p>{c.summary}</p>
            {line ? (
              <>
                <ol className="path">
                  {line.path.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ol>
                <div className="rates">
                  <div>
                    <span className="muted">普通税率 (General)</span>
                    <b>{line.general || "—"}</b>
                  </div>
                  <div>
                    <span className="muted">特惠 (Special)</span>
                    <b className="wrap">{line.special || "—"}</b>
                  </div>
                  <div>
                    <span className="muted">第 2 栏 (Column 2)</span>
                    <b>{line.other || "—"}</b>
                  </div>
                  <div>
                    <span className="muted">计量单位</span>
                    <b>{line.units.join(", ") || "—"}</b>
                  </div>
                </div>
                <p className="muted small">税率来自 USITC 现行税则；不含第 99 章 301/232/IEEPA 等附加税，这些按原产国与时间变化，须另行核对。</p>
              </>
            ) : (
              <p className="banner">该税号未在 USITC 官方数据中找到，请勿使用。</p>
            )}
          </section>

          <section className="card">
            <h2>自动校验</h2>
            <ul className="checks">
              {result!.checks.map((ch) => (
                <li key={ch.name} className={ch.status}>
                  <span className="icon">{STATUS_ICON[ch.status]}</span>
                  <div>
                    <b>{ch.name}</b>
                    <div>{ch.detail}</div>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="card">
            <h2>判断依据</h2>
            <h3>归类要素</h3>
            <ul>
              {c.productFacts.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
            <h3>GRI 推理链</h3>
            <ol className="gri">
              {c.griSteps.map((s, i) => (
                <li key={i}>
                  <span className="rule">{s.rule}</span>
                  <div>{s.analysis}</div>
                </li>
              ))}
            </ol>
            <h3>引用的类注 / 章注（已与官方原文逐字核对）</h3>
            {c.legalNotes.length > 0 ? (
              <ul className="cites">
                {c.legalNotes.map((n, i) => (
                  <li key={i}>
                    <div className="cite-head">
                      <b>{n.source}</b>
                      <span className={`cite-status ${n.status}`}>{CITE_LABEL[n.status](n.foundIn)}</span>
                    </div>
                    <blockquote>{n.quote}</blockquote>
                    <div>{n.relevance}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">未引用注释。</p>
            )}
            {result!.notesChapters.length > 0 && (
              <p className="muted small">
                注释原文（{result!.notesRevision}）：
                {result!.notesChapters.map((ch, i) => (
                  <span key={ch.chapter}>
                    {i > 0 && " · "}
                    <a href={ch.pdfUrl} target="_blank" rel="noreferrer">
                      第 {ch.chapter} 章 PDF
                    </a>
                  </span>
                ))}
              </p>
            )}
            {c.missingInfo.length > 0 && (
              <>
                <h3>需补充的信息（可能改变结论）</h3>
                <ul className="missing">
                  {c.missingInfo.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </>
            )}
          </section>

          {c.alternatives.length > 0 && (
            <section className="card">
              <h2>排除的备选税号</h2>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>税号</th>
                      <th>排除理由</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.alternatives.map((a) => (
                      <tr key={a.code}>
                        <td>
                          <a href={usitcUrl(a.code)} target="_blank" rel="noreferrer">
                            {a.code}
                          </a>
                        </td>
                        <td className="wrap">{a.whyRejected}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="card">
            <h2>CROSS 裁定比对</h2>
            <p className="muted small">
              检索词：<code>{result!.rulingSearch.terms}</code> · 只展示检索结果中真实存在页面的裁定；裁定中的税号由 AI 从检索摘要中提取，引用前请打开原文核对。
              {result!.rulingSearch.note && ` （${result!.rulingSearch.note}）`}
            </p>
            {result!.rulings.length > 0 ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>裁定号</th>
                      <th>日期</th>
                      <th>商品</th>
                      <th>裁定税号</th>
                      <th>与本次结果</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result!.rulings.map((r) => (
                      <tr key={r.rulingNumber}>
                        <td>
                          <a href={r.url} target="_blank" rel="noreferrer">
                            {r.rulingNumber}
                          </a>
                        </td>
                        <td>{r.date ?? "—"}</td>
                        <td className="wrap">{r.product}</td>
                        <td>
                          {r.codes.join(", ")}
                          {r.staleCodes.length > 0 && <div className="stale">已不在现行税则</div>}
                        </td>
                        <td>
                          <LevelBadge level={r.level} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>{result!.rulingSearch.status === "unavailable" ? "CROSS 检索失败。" : "没有检索到可比裁定。"}</p>
            )}
            <p>
              <a href={result!.rulingSearch.manualUrl} target="_blank" rel="noreferrer">
                在 CROSS 中查看全部检索结果 →
              </a>
            </p>
          </section>

          <section className="card">
            <h2>分析过程</h2>
            <h3>第一轮候选品目（已加载官方条文比对）</h3>
            <ul>
              {result!.candidateHeadings.map((h) => (
                <li key={h.heading}>
                  <a href={usitcUrl(h.heading)} target="_blank" rel="noreferrer">
                    {h.heading}
                  </a>
                  ：{h.reason}
                </li>
              ))}
            </ul>
            {result!.keywordMatches.length > 0 && (
              <details>
                <summary>USITC 关键词索引命中（参考）</summary>
                <LineTable lines={result!.keywordMatches} />
              </details>
            )}
            <p className="muted small">
              模型 {result!.model ?? "—"} · 生成于 {new Date(result!.generatedAt).toLocaleString()}
            </p>
          </section>
        </>
      )}
    </>
  );
}
