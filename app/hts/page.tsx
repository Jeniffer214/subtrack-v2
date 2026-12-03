import type { Metadata } from "next";
import Link from "next/link";
import { HtsClassifier } from "@/components/hts/HtsClassifier";
import { hasCredentials } from "@/lib/hts/classify";

export const metadata: Metadata = {
  title: "HTS 归类助手",
  description: "按 GRI 规则给出美国 HTS 税号、判断依据，并与 CBP CROSS 裁定交叉比对。",
};

export const dynamic = "force-dynamic";

export default function HtsPage() {
  const aiEnabled = hasCredentials();
  return (
    <main className="container">
      <header className="top">
        <h1>HTS 归类助手</h1>
        <span className="tag">税号 + 判断依据 + CROSS 裁定比对</span>
        <Link href="/" style={{ marginLeft: "auto" }}>
          ← 返回经济日历
        </Link>
      </header>
      <div className="banner">
        结果仅供参考，不构成海关裁定或法律意见。正式申报前请由持牌报关行复核，或向 CBP 申请约束性裁定（Binding Ruling）。
      </div>
      <HtsClassifier aiEnabled={aiEnabled} />
    </main>
  );
}
