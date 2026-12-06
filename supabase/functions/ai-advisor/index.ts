import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { callMultiProviderAI, extractJsonObject } from "../_shared/ai_gateway.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const VALID_CLASSES = new Set(["cardboard", "glass", "metal", "paper", "plastic", "trash"]);

const FALLBACK_ADVISORY: Record<string, {
  priority: "high" | "medium" | "low";
  steps: string[];
  warnings: string[];
  minIdr: number;
  maxIdr: number;
  grade: string;
}> = {
  cardboard: {
    priority: "high",
    steps: ["Flatten corrugated boxes to reduce baling volume", "Remove packing tape and shipping labels", "Store in dry covered bay away from moisture"],
    warnings: ["Wet or grease-soaked pizza cardboard degrades pulp grade", "Avoid mixing waxed food liners"],
    minIdr: 1800,
    maxIdr: 2600,
    grade: "OCC Grade A (Dry Corrugated)",
  },
  glass: {
    priority: "high",
    steps: ["Rinse beverage residue and drain thoroughly", "Separate clear flint from amber/green cullet", "Remove metal caps and plastic neck rings"],
    warnings: ["Broken ceramics/Pyrex contaminate glass furnace batches", "Handle fractured edges with cut-resistant gloves"],
    minIdr: 500,
    maxIdr: 1200,
    grade: "Sorted Cullet Grade",
  },
  metal: {
    priority: "high",
    steps: ["Rinse food/beverage cans and crush to save bin space", "Separate aluminum UBC from ferrous tinplate using magnet", "Keep dry to prevent oxidation"],
    warnings: ["Pressurized aerosol cans pose baler puncture hazards", "Liquid residue lowers smelter recovery yield"],
    minIdr: 12000,
    maxIdr: 18000,
    grade: "UBC Aluminum / Sorted Scrap",
  },
  paper: {
    priority: "medium",
    steps: ["Keep white office/lecture paper separate from glossy magazines", "Remove plastic spiral bindings and staples", "Bundle tightly in dry storage"],
    warnings: ["Thermal receipts and laminated sheets contaminate pulping", "Moisture causes rapid mold degradation"],
    minIdr: 2200,
    maxIdr: 3500,
    grade: "HVS / Sorted Office Paper",
  },
  plastic: {
    priority: "high",
    steps: ["Empty liquids, quick-rinse, and compress bottles", "Separate PET (#1) and HDPE (#2) from flexible film", "Remove PVC shrink sleeves where feasible"],
    warnings: ["Oil/chemical containers cannot enter food-grade PET bales", "Mixed multi-layer sachets reduce bale price"],
    minIdr: 3500,
    maxIdr: 6500,
    grade: "Clean PET / HDPE Recyclate",
  },
  trash: {
    priority: "low",
    steps: ["Verify no recoverable PET, aluminum, or dry cardboard is hidden inside", "Bag residual non-recyclables securely", "Route to RDF/controlled residual transfer stream"],
    warnings: ["E-waste, batteries, and sharps must be pulled before compaction", "Organic wet waste increases leachate odor"],
    minIdr: 0,
    maxIdr: 150,
    grade: "Residual / RDF Stream",
  },
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
  }

  try {
    const payload = await req.json();
    const materialClass = String(payload?.material_class ?? "").toLowerCase().trim();
    if (!VALID_CLASSES.has(materialClass)) {
      return jsonResponse(
        { ok: false, error: "Invalid material_class. Expected one of: cardboard, glass, metal, paper, plastic, trash." },
        400,
      );
    }

    const confidence = Number(payload?.confidence ?? 0.9);
    const weightKg = Math.max(0.01, Number(payload?.weight_kg ?? 1));
    const stationName = String(payload?.station_name ?? "UII Integrated Campus MRF");
    const notes = String(payload?.notes ?? "").trim();

    const systemPrompt =
      "You are SortLoop AI Advisor, an Indonesian Material Recovery Facility (MRF) & Bank Sampah recycling specialist in Yogyakarta. Respond ONLY with a valid JSON object (no markdown fences).";

    const userPrompt = `Analyze this waste intake batch and return JSON:
- material_class: "${materialClass}"
- cnn_confidence: ${(confidence * 100).toFixed(1)}%
- weight_kg: ${weightKg}
- station_name: "${stationName}"
- collector_notes: "${notes || "None"}"

Required JSON keys:
{
  "material_class": "${materialClass}",
  "diversion_priority": "high" | "medium" | "low",
  "preparation_steps": ["3 concise practical preparation steps"],
  "contamination_warnings": ["2-3 specific contamination risks"],
  "estimated_recovery_value_idr": {
    "min_idr_per_kg": number,
    "max_idr_per_kg": number,
    "estimated_batch_idr": number,
    "market_grade": string,
    "note": string
  },
  "summary": "1-2 sentence actionable guidance for collector and MRF operator"
}`;

    const ai = await callMultiProviderAI(
      [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      0.3,
      600,
    );

    const parsed = ai.ok ? extractJsonObject(ai.content) : null;
    const fb = FALLBACK_ADVISORY[materialClass];
    const midBatchIdr = Math.round(((fb.minIdr + fb.maxIdr) / 2) * weightKg);

    if (ai.ok && parsed) {
      return jsonResponse(
        {
          ok: true,
          provider: ai.provider,
          model: ai.model,
          usage: ai.usage,
          attempts: ai.attempts,
          ...parsed,
          material_class: materialClass,
          weight_kg: weightKg,
          station_name: stationName,
          generated_at: new Date().toISOString(),
        },
        200,
      );
    }

    if (ai.ok && ai.content) {
      return jsonResponse(
        {
          ok: true,
          provider: ai.provider,
          model: ai.model,
          usage: ai.usage,
          attempts: ai.attempts,
          material_class: materialClass,
          diversion_priority: fb.priority,
          preparation_steps: fb.steps,
          contamination_warnings: fb.warnings,
          estimated_recovery_value_idr: {
            min_idr_per_kg: fb.minIdr,
            max_idr_per_kg: fb.maxIdr,
            estimated_batch_idr: midBatchIdr,
            market_grade: fb.grade,
            note: "Estimated Sleman/Yogyakarta Bank Sampah rate",
          },
          summary: ai.content.slice(0, 280),
          weight_kg: weightKg,
          station_name: stationName,
          generated_at: new Date().toISOString(),
        },
        200,
      );
    }

    return jsonResponse(
      {
        ok: true,
        provider: "deterministic-fallback",
        model: ai.model,
        usage: null,
        attempts: ai.attempts,
        material_class: materialClass,
        diversion_priority: fb.priority,
        preparation_steps: fb.steps,
        contamination_warnings: fb.warnings,
        estimated_recovery_value_idr: {
          min_idr_per_kg: fb.minIdr,
          max_idr_per_kg: fb.maxIdr,
          estimated_batch_idr: midBatchIdr,
          market_grade: fb.grade,
          note: "Deterministic Yogyakarta Bank Sampah baseline",
        },
        summary: `Prepare ${weightKg.toFixed(1)} kg of ${materialClass} per ${fb.grade} standards; keep dry and free of residual contamination.`,
        weight_kg: weightKg,
        station_name: stationName,
        generated_at: new Date().toISOString(),
      },
      200,
    );
  } catch (err) {
    return jsonResponse(
      { ok: false, error: "Failed to process ai-advisor request", detail: err instanceof Error ? err.message : String(err) },
      500,
    );
  }
});
