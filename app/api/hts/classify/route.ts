import Anthropic from "@anthropic-ai/sdk";
import { classify } from "@/lib/hts/classify";
import type { ProductInput } from "@/lib/hts/types";
import { clientKey, createRateLimiter } from "@/lib/rate-limit";

// One classification makes three model calls plus web search: 5 per minute per visitor.
const allow = createRateLimiter(5, 60_000);

export const maxDuration = 300;

function field(body: Record<string, unknown>, key: string, max: number): string | undefined {
  const v = body[key];
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t ? t.slice(0, max) : undefined;
}

export async function POST(request: Request) {
  if (!allow(clientKey(request))) {
    return Response.json({ error: "请求过于频繁，请稍后再试" }, { status: 429 });
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "请求格式错误" }, { status: 400 });

  const description = field(body, "description", 2000);
  if (!description || description.length < 3) {
    return Response.json({ error: "请填写商品描述" }, { status: 400 });
  }
  const product: ProductInput = {
    description,
    material: field(body, "material", 500),
    function: field(body, "function", 500),
    origin: field(body, "origin", 100),
    extra: field(body, "extra", 1000),
  };

  try {
    return Response.json(await classify(product));
  } catch (err) {
    if (err instanceof Anthropic.APIError) {
      console.error(`Claude API error ${err.status}: ${err.message}`);
      return Response.json({ error: "AI 服务暂时不可用，请稍后重试" }, { status: 502 });
    }
    console.error(err);
    return Response.json({ error: err instanceof Error ? err.message : "分类失败" }, { status: 500 });
  }
}
