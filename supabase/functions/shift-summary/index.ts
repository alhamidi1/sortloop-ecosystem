import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { callMultiProviderAI, extractJsonObject } from "../_shared/ai_gateway.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

interface IntakeLogInput {
  predicted_class?: string;
  operator_override_class?: string | null;
  confidence?: number;
  weight_kg?: number;
  status?: string;
  station_name?: string;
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
    const logs: IntakeLogInput[] = Array.isArray(payload?.logs) ? payload.logs : [];
    const providedStats = payload?.stats ?? {};
    const stationName = String(payload?.station_name ?? "All Yogyakarta MRF Stations");
    const timeWindow = String(payload?.time_window ?? "Current Shift");

    let totalWeightKg = Number(providedStats?.total_weight_kg ?? 0);
    let totalLogs = Number(providedStats?.total_logs ?? logs.length);
    let verifiedCount = Number(providedStats?.verified_count ?? 0);
    let pendingCount = Number(providedStats?.pending_count ?? 0);
    let rejectedCount = Number(providedStats?.rejected_count ?? 0);
    let overrideCount = Number(providedStats?.override_count ?? 0);
    const classBreakdown: Record<string, number> = { ...(providedStats?.class_breakdown ?? {}) };

    if (logs.length > 0) {
      totalLogs = logs.length;
      totalWeightKg = 0;
      verifiedCount = 0;
      pendingCount = 0;
      rejectedCount = 0;
      overrideCount = 0;
      for (const k of Object.keys(classBreakdown)) delete classBreakdown[k];

      for (const item of logs) {
        const w = Number(item.weight_kg ?? 0);
        totalWeightKg += w;
        const finalClass = (item.operator_override_class || item.predicted_class || "unknown").toLowerCase();
        classBreakdown[finalClass] = Number(((classBreakdown[finalClass] ?? 0) + w).toFixed(2));
        if (item.operator_override_class && item.operator_override_class !== item.predicted_class) {
          overrideCount += 1;
        }
        if (item.status === "verified") verifiedCount += 1;
        else if (item.status === "rejected") rejectedCount += 1;
        else pendingCount += 1;
      }
    }

    const recyclableWeight = Object.entries(classBreakdown)
      .filter(([cls]) => cls !== "trash")
      .reduce((acc, [, w]) => acc + Number(w || 0), 0);
    const diversionRatePct = totalWeightKg > 0 ? Number(((recyclableWeight / totalWeightKg) * 100).toFixed(1)) : 0;
    const overrideRatePct = totalLogs > 0 ? Number(((overrideCount / totalLogs) * 100).toFixed(1)) : 0;

    const topEntry = Object.entries(classBreakdown).sort((a, b) => Number(b[1]) - Number(a[1]))[0];
    const topStreamLabel = topEntry ? `${topEntry[0]} (${Number(topEntry[1]).toFixed(1)} kg)` : "N/A";

    const kpis = {
      total_logs: totalLogs,
      total_weight_kg: Number(totalWeightKg.toFixed(2)),
      verified_count: verifiedCount,
      pending_count: pendingCount,
      rejected_count: rejectedCount,
      override_count: overrideCount,
      override_rate_pct: overrideRatePct,
      diversion_rate_pct: diversionRatePct,
      class_weight_kg: classBreakdown,
    };

    const systemPrompt =
      "You are SortLoop Executive MRF Operations Analyst. Summarize material diversion performance and contamination risks concisely. Respond ONLY with a valid JSON object (no markdown fences).";

    const userPrompt = `Generate an executive MRF shift briefing for "${stationName}" (${timeWindow}).
Measured Shift KPIs:
${JSON.stringify(kpis, null, 2)}

Required JSON keys:
{
  "executive_summary": "2-3 sentence executive briefing citing the exact KPIs",
  "diversion_rate_assessment": "1-2 sentence assessment of landfill diversion vs residual trash",
  "top_material_stream": "dominant material stream and handling note",
  "contamination_hotspots": ["2-3 specific contamination or CNN-override observations"],
  "operator_action_items": ["3 prioritized actions for the next shift"]
}`;

    const ai = await callMultiProviderAI(
      [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      0.3,
      650,
    );

    const parsed = ai.ok ? extractJsonObject(ai.content) : null;

    if (ai.ok && parsed) {
      return jsonResponse(
        {
          ok: true,
          provider: ai.provider,
          model: ai.model,
          usage: ai.usage,
          attempts: ai.attempts,
          ...parsed,
          station_name: stationName,
          time_window: timeWindow,
          kpis,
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
          executive_summary: ai.content.slice(0, 380),
          diversion_rate_assessment: `Measured landfill diversion rate is ${diversionRatePct}% across ${totalWeightKg.toFixed(1)} kg.`,
          top_material_stream: topStreamLabel,
          contamination_hotspots: [`Operator override rate is ${overrideRatePct}% (${overrideCount}/${totalLogs} logs).`],
          operator_action_items: [
            `Clear ${pendingCount} pending verification queue items.`,
            "Inspect overridden samples for moisture/glare misclassification.",
            "Coordinate baler dispatch for dominant stream.",
          ],
          station_name: stationName,
          time_window: timeWindow,
          kpis,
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
        executive_summary: `${stationName} processed ${totalLogs} intake logs (${totalWeightKg.toFixed(1)} kg total) with a ${diversionRatePct}% landfill diversion rate and ${overrideRatePct}% operator override rate.`,
        diversion_rate_assessment: `Recyclable recovery reached ${diversionRatePct}% (${recyclableWeight.toFixed(1)} kg diverted from residual landfill).`,
        top_material_stream: topStreamLabel,
        contamination_hotspots: [
          `Pending queue holds ${pendingCount} unverified logs requiring human-in-the-loop review.`,
          `CNN override rate stands at ${overrideRatePct}%; monitor transparent plastic vs glass confusion.`,
        ],
        operator_action_items: [
          `Verify remaining ${pendingCount} pending intake submissions.`,
          "Export shift CSV audit and schedule baling for top recyclable stream.",
          "Inspect any rejected loads for moisture or food contamination.",
        ],
        station_name: stationName,
        time_window: timeWindow,
        kpis,
        generated_at: new Date().toISOString(),
      },
      200,
    );
  } catch (err) {
    return jsonResponse(
      { ok: false, error: "Failed to process shift-summary request", detail: err instanceof Error ? err.message : String(err) },
      500,
    );
  }
});
