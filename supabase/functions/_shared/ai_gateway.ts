export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface GatewayResult {
  ok: boolean;
  provider: "gemini" | "xkiro" | "pollinations-openai" | "deterministic-fallback";
  model: string;
  content: string;
  usage: unknown;
  attempts: Array<{ provider: string; status: number | string }>;
}

export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw.trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

export async function callMultiProviderAI(
  messages: ChatMessage[],
  temperature = 0.3,
  maxTokens = 650,
): Promise<GatewayResult> {
  const attempts: Array<{ provider: string; status: number | string }> = [];

  // 1. Optional Google Gemini API (OpenAI-compatible or generateContent)
  const geminiKey = Deno.env.get("GEMINI_API_KEY");
  if (geminiKey) {
    try {
      const systemText = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
      const userText = messages.filter((m) => m.role !== "system").map((m) => m.content).join("\n");
      const model = Deno.env.get("GEMINI_MODEL") || "gemini-2.0-flash";
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: systemText ? { parts: [{ text: systemText }] } : undefined,
            contents: [{ role: "user", parts: [{ text: userText }] }],
            generationConfig: { temperature, maxOutputTokens: maxTokens },
          }),
          signal: AbortSignal.timeout(15000),
        },
      );
      attempts.push({ provider: "gemini", status: res.status });
      if (res.ok) {
        const data = await res.json();
        const content = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (typeof content === "string" && content.trim()) {
          return { ok: true, provider: "gemini", model, content: content.trim(), usage: data?.usageMetadata ?? null, attempts };
        }
      }
    } catch (err) {
      attempts.push({ provider: "gemini", status: err instanceof Error ? err.message : "network_error" });
    }
  }

  // 2. xKiro OpenAI-compatible gateway (falls through on 401/429/5xx)
  const xkiroKey = Deno.env.get("XKIRO_API_KEY");
  if (xkiroKey) {
    try {
      const base = (Deno.env.get("XKIRO_BASE_URL") || "https://api.xkiro.com/v1").replace(/\/$/, "");
      const model = Deno.env.get("XKIRO_MODEL") || "cohere/command-r-08-2024";
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${xkiroKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ model, messages, temperature, max_tokens: maxTokens }),
        signal: AbortSignal.timeout(12000),
      });
      attempts.push({ provider: "xkiro", status: res.status });
      if (res.ok) {
        const data = await res.json();
        const content = data?.choices?.[0]?.message?.content;
        if (typeof content === "string" && content.trim()) {
          return {
            ok: true,
            provider: "xkiro",
            model: data?.model || model,
            content: content.trim(),
            usage: data?.usage ?? null,
            attempts,
          };
        }
      }
    } catch (err) {
      attempts.push({ provider: "xkiro", status: err instanceof Error ? err.message : "network_error" });
    }
  }

  // 3. Verified active cloud AI API: Pollinations OpenAI-compatible endpoint
  try {
    const res = await fetch("https://text.pollinations.ai/openai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai",
        messages,
        temperature,
      }),
      signal: AbortSignal.timeout(25000),
    });
    attempts.push({ provider: "pollinations-openai", status: res.status });
    if (res.ok) {
      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content === "string" && content.trim()) {
        return {
          ok: true,
          provider: "pollinations-openai",
          model: data?.model || "openai",
          content: content.trim(),
          usage: data?.usage ?? null,
          attempts,
        };
      }
    }
  } catch (err) {
    attempts.push({ provider: "pollinations-openai", status: err instanceof Error ? err.message : "network_error" });
  }

  // 4. Deterministic MRF fallback only if all upstream providers fail
  return {
    ok: false,
    provider: "deterministic-fallback",
    model: "deterministic-mrf-v1",
    content: "",
    usage: null,
    attempts,
  };
}
