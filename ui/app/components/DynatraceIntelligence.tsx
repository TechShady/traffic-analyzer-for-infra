import React, { useState, useEffect, useRef } from "react";
import { publicClient as davisCopilotClient } from "@dynatrace-sdk/client-davis-copilot";
import { AIAssistPanel, ensureStyles } from "./AIAssist";
import type { AIAssistData } from "./AIAssist";

// ── Spinner CSS (injected once) ───────────────────────────────────────────────
const DT_STYLE_ID = "cio-dt-intelligence-styles";
function ensureDTStyles() {
  if (typeof document === "undefined" || document.getElementById(DT_STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = DT_STYLE_ID;
  s.textContent = `
@keyframes cio-dt-spin { to { transform: rotate(360deg); } }
.cio-dt-spinner {
  width: 18px; height: 18px; border-radius: 50%; flex-shrink: 0;
  border: 2px solid rgba(192,132,252,0.2);
  border-top-color: #c084fc;
  animation: cio-dt-spin 0.75s linear infinite;
}
`;
  document.head.appendChild(s);
}

// ── Context ───────────────────────────────────────────────────────────────────
export const DTIntelligenceContext = React.createContext<{ open: boolean; close: () => void; activeTabKey: string }>({
  open: false,
  close: () => {},
  activeTabKey: "",
});

// ── Loading / Error panels ────────────────────────────────────────────────────
function DTLoadingPanel({ onClose }: { onClose: () => void }) {
  ensureDTStyles();
  return (
    <div className="cio-ai-panel">
      <div className="cio-ai-header">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
          <path d="M12 2L13.5 10.5L22 12L13.5 13.5L12 22L10.5 13.5L2 12L10.5 10.5Z" fill="#c084fc" />
        </svg>
        <span className="cio-ai-title">Dynatrace Intelligence</span>
        <button className="cio-ai-close" onClick={onClose}>✕</button>
      </div>
      <div className="cio-ai-body">
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "6px 0" }}>
          <div className="cio-dt-spinner" />
          <span style={{ fontSize: 13, color: "#8b92a8" }}>Analyzing with Davis CoPilot…</span>
        </div>
      </div>
    </div>
  );
}

function DTErrorPanel({ message, onClose }: { message: string; onClose: () => void }) {
  return (
    <div className="cio-ai-panel">
      <div className="cio-ai-header">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
          <path d="M12 2L13.5 10.5L22 12L13.5 13.5L12 22L10.5 13.5L2 12L10.5 10.5Z" fill="#c084fc" />
        </svg>
        <span className="cio-ai-title">Dynatrace Intelligence</span>
        <button className="cio-ai-close" onClick={onClose}>✕</button>
      </div>
      <div className="cio-ai-body">
        <div style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "4px 10px", borderRadius: 6, background: "rgba(248,49,47,0.06)", borderLeft: "3px solid #F8312F" }}>
          <span style={{ fontSize: 14, flexShrink: 0 }}>⚠️</span>
          <span style={{ fontSize: 13, color: "#c8cedf" }}>{message}</span>
        </div>
      </div>
    </div>
  );
}

// ── Davis boilerplate stripper ────────────────────────────────────────────────
// Remove known Davis CoPilot filler sentences that aren't useful to the user.
function stripBoilerplate(text: string): string {
  return text
    .replace(/\n?If you want help with[^.]*?Agentic AI[^.]*\./gi, "")
    .replace(/\n?Ask your admin to enable Agentic AI[^.]*\./gi, "")
    .trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item: unknown) => typeof item === "string");
}

function isInsightItem(value: unknown): value is AIAssistData["insights"][number] {
  if (!isRecord(value)) return false;
  return (value.severity === "good" || value.severity === "warning" || value.severity === "critical" || value.severity === "info")
    && typeof value.icon === "string"
    && typeof value.text === "string";
}

function isRecommendationItem(value: unknown): value is AIAssistData["recommendations"][number] {
  if (!isRecord(value)) return false;
  return (value.impact === "high" || value.impact === "medium" || value.impact === "low")
    && typeof value.text === "string";
}

function toText(value: unknown): string {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (value === null || value === undefined) return "";
  return JSON.stringify(value) ?? "";
}

function firstText(...values: unknown[]): string {
  for (const value of values) {
    const text = toText(value);
    if (text) return text;
  }
  return "";
}

// ── Response normalizer ───────────────────────────────────────────────────────
// Davis CoPilot returns varied JSON schemas; map any shape to AIAssistData.
function normalizeResponse(parsed: Record<string, unknown>): AIAssistData {
  // Unwrap single-key wrapper objects (e.g. { "funnel_health_assessment": { ... } })
  const topKeys = Object.keys(parsed);
  const wrapped = topKeys.length === 1 ? parsed[topKeys[0]] : undefined;
  if (isRecord(wrapped)) {
    parsed = wrapped;
  }

  // Already the expected shape — accept only when insights/recs items also have required text fields
  const parsedInsights = Array.isArray(parsed.insights) ? parsed.insights : [];
  const parsedRecommendations = Array.isArray(parsed.recommendations) ? parsed.recommendations : [];
  if (typeof parsed.summary === "string" && parsed.summary.length > 30
      && parsedInsights.every(isInsightItem) && parsedRecommendations.every(isRecommendationItem)) {
    return { summary: parsed.summary, insights: parsedInsights, recommendations: parsedRecommendations };
  }

  const execSummary = isRecord(parsed.executive_summary) ? parsed.executive_summary : undefined;
  const summaryObj = isRecord(parsed.summary) ? parsed.summary : undefined;

  let summary = "";
  if (execSummary) {
    summary =
      (typeof execSummary.key_message === "string" ? execSummary.key_message : "") ||
      (typeof execSummary.key_finding === "string" ? execSummary.key_finding : "") ||
      (typeof execSummary.overall_health === "string" ? execSummary.overall_health : "");
  }
  if (!summary && summaryObj) {
    // Format all primitive fields of the summary object as readable markdown
    summary = Object.entries(summaryObj)
      .filter(([, v]) => typeof v === "string" || typeof v === "number")
      .map(([k, v]) => `**${k.replace(/_/g, " ")}:** ${toText(v)}`)
      .join("  \n");
  }
  if (!summary) {
    summary =
      firstText(parsed.health_summary, parsed.overall_summary, parsed.analysis_summary,
        parsed.key_message, parsed.key_finding, parsed.overview, parsed.conclusion) ||
      "";
  }

  // Map insight arrays — broad set of field names Davis uses
  const insights: AIAssistData["insights"] = [];
  // Pick the first non-empty array from the many names Davis uses
  const rawInsightsValue = [
    parsed.insights,
    parsed.domain_insights, parsed.kpi_insights, parsed.metric_insights,
    parsed.critical_risks, parsed.top_risks, parsed.risks, parsed.issues,
    parsed.kpi_analysis, parsed.step_by_step_analysis, parsed.step_analysis,
    parsed.steps, parsed.analysis, parsed.findings, parsed.observations,
    parsed.bottleneck_analysis, parsed.performance_analysis, parsed.metrics,
  ].find(v => Array.isArray(v) && v.length > 0);
  const rawInsights = (Array.isArray(rawInsightsValue) ? rawInsightsValue : []).filter(isRecord);
  for (const r of rawInsights.slice(0, 6)) {
    const sevRaw = firstText(r.severity, r.status, r.health, "info").toLowerCase();
    const severity: AIAssistData["insights"][number]["severity"] =
      sevRaw.includes("critical") ? "critical"
      : sevRaw.includes("high") || sevRaw.includes("warning") || sevRaw.includes("poor") ? "warning"
      : sevRaw.includes("good") || sevRaw.includes("excellent") || sevRaw.includes("low") ? "good"
      : "info";
    const icon = severity === "critical" ? "🔴" : severity === "warning" ? "🟡" : severity === "good" ? "🟢" : "ℹ️";
    const domainPrefix = typeof r.domain === "string" ? `[${r.domain}] ` : "";
    const stepPrefix = typeof r.step === "string" ? `**${r.step}**: ` : "";
    const rtext = stepPrefix + domainPrefix + firstText(
      r.risk ?? r.text ?? r.metric ?? r.insight ?? r.finding ??
      r.name ?? r.title ?? r.description ?? r.detail ?? r.assessment ??
      r.summary ?? r.message ?? r.content ?? r.observation,
      JSON.stringify(r),
    );
    const dropoffVal = r.drop_off_rate ?? r.dropoff_rate ?? r.dropoff ?? r.drop_off ?? "";
    const dropoffStr = typeof dropoffVal === "string" && dropoffVal !== "--" && dropoffVal !== "—" ? dropoffVal : "";
    const detail =
      typeof r.business_impact === "string" ? ` — ${r.business_impact}`
      : typeof r.business_consequence === "string" ? ` — ${r.business_consequence}`
      : dropoffStr ? ` (drop-off: ${dropoffStr})`
      : typeof r.notes === "string" ? ` — ${r.notes}`
      : (typeof r.value === "string" || typeof r.value === "number") ? ` (${r.value})`
      : "";
    insights.push({ severity, icon, text: rtext + detail });
  }

  // Map recommendation arrays — broad set of field names Davis uses
  const recommendations: AIAssistData["recommendations"] = [];
  // Handle top_N_immediate_actions pattern (e.g. top_3_immediate_actions)
  const actionsKey = Object.keys(parsed).find(k => /^top_\d+_immediate_actions$/.test(k));

  // Deep-search for recommendation arrays: look for recommended_fix objects, specific_interventions, etc.
  const deepFindRecs = (obj: unknown, depth = 0): Record<string, unknown>[] | null => {
    if (depth > 4 || !obj || typeof obj !== "object") return null;
    const o = obj as Record<string, unknown>;
    // recommended_fix object → wrap as single recommendation
    if (typeof o.action === "string" && (typeof o.priority === "string" || typeof o.rank === "number")) return [o];
    // specific_interventions → array of strings
    if (isStringArray(o.specific_interventions) && o.specific_interventions.length > 0) {
      return o.specific_interventions.map((action: string) => ({ priority: "high", action }));
    }
    // Recurse into values
    for (const v of Object.values(o)) {
      const found = deepFindRecs(v, depth + 1);
      if (found) return found;
    }
    return null;
  };
  const deepRecsNorm = deepFindRecs(parsed) ?? [];
  const rawRecsValue = [
    parsed.immediate_actions, parsed.recommendations, parsed.actions,
    parsed.next_steps, parsed.optimizations,
    actionsKey ? parsed[actionsKey] : undefined,
    deepRecsNorm.length > 0 ? deepRecsNorm : undefined,
  ].find(v => Array.isArray(v) && v.length > 0);
  const rawRecs = (Array.isArray(rawRecsValue) ? rawRecsValue : []).filter(isRecord);
  for (const a of rawRecs.slice(0, 5)) {
    const prioRaw = firstText(a.priority, a.rank, a.urgency).toLowerCase();
    const impact: AIAssistData["recommendations"][number]["impact"] =
      prioRaw === "1" || prioRaw.includes("high") || prioRaw.includes("immediate") || prioRaw.includes("critical") ? "high"
      : prioRaw === "2" || prioRaw.includes("medium") || prioRaw.includes("moderate") ? "medium"
      : "low";
    const targetPrefix = typeof a.target_step === "string" ? `**${a.target_step}**: ` : "";
    const atext = firstText(
      a.action ?? a.text ?? a.recommendation ?? a.description ?? a.title ??
      a.specific_fix ?? a.issue ?? a.finding,
      JSON.stringify(a),
    );
    const rationale = typeof a.expected_impact === "string" ? ` Expected: ${a.expected_impact}`
      : typeof a.rationale === "string" ? ` ${a.rationale}` : "";
    recommendations.push({ impact, text: targetPrefix + atext + rationale });
  }

  // Last-resort: walk the entire tree looking for any string > 80 chars to use as summary
  if (!summary) {
    const walk = (obj: unknown, depth = 0): string => {
      if (depth > 4 || !obj || typeof obj !== "object") return "";
      for (const v of Object.values(obj as Record<string, unknown>)) {
        if (typeof v === "string" && v.length > 80) return v;
        if (typeof v === "object") { const r = walk(v, depth + 1); if (r) return r; }
      }
      return "";
    };
    summary = walk(parsed);
  }

  if (!summary && !insights.length && !recommendations.length) {
    return { summary: JSON.stringify(parsed, null, 2), insights: [], recommendations: [] };
  }
  return { summary: summary || "Analysis complete.", insights, recommendations };
}

// ── Hook ─────────────────────────────────────────────────────────────────────
export function useDTIntelligence(buildPrompt: () => { text: string; contextData: string }): { panel: React.ReactNode } {
  const { open, close, activeTabKey } = React.useContext(DTIntelligenceContext);
  const [analysis, setAnalysis] = useState<AIAssistData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fetchedRef = useRef(false);
  const prevTabKeyRef = useRef<string>("");
  const buildPromptRef = useRef(buildPrompt);
  useEffect(() => { buildPromptRef.current = buildPrompt; });

  useEffect(() => {
    if (!open) {
      fetchedRef.current = false;
      prevTabKeyRef.current = "";
      setAnalysis(null);
      setError(null);
      return;
    }
    if (fetchedRef.current && activeTabKey === prevTabKeyRef.current) return;
    fetchedRef.current = true;
    prevTabKeyRef.current = activeTabKey;
    setAnalysis(null);
    setError(null);

    const { text, contextData } = buildPromptRef.current();
    setLoading(true);

    davisCopilotClient.recommenderConversation({
      body: {
        text,
        ...(contextData ? { context: [{ type: "supplementary" as const, value: contextData }] } : {}),
        annotations: { "origin-app": "my.traffic.analyzer.infra.app" },
      },
    }).then((response) => {
      if (Array.isArray(response)) {
        setError("Unexpected streaming response from Davis CoPilot.");
        setLoading(false);
        return;
      }
      // Robustly extract JSON: prefer a code fence, otherwise find first { to last }
      const raw = response.text;
      const fenceMatch = raw.match(/```[a-z]*\r?\n([\s\S]*?)\r?\n```/i);
      let jsonStr: string | null = null;
      let afterText = "";
      if (fenceMatch && fenceMatch.index !== undefined) {
        jsonStr = fenceMatch[1];
        afterText = raw.slice(fenceMatch.index + fenceMatch[0].length).trim();
      } else {
        const firstBrace = raw.indexOf("{");
        const lastBrace = raw.lastIndexOf("}");
        if (firstBrace !== -1 && lastBrace > firstBrace) {
          jsonStr = raw.slice(firstBrace, lastBrace + 1);
          afterText = raw.slice(lastBrace + 1).trim();
        }
      }
      try {
        if (!jsonStr) throw new Error("no json");
        const parsed: unknown = JSON.parse(jsonStr);
        if (isRecord(parsed)) {
          const normalized = normalizeResponse(parsed);
          const cleanAfter = stripBoilerplate(afterText);
          if (cleanAfter) {
            normalized.summary = cleanAfter + (normalized.summary && normalized.summary !== "Analysis complete." ? "\n\n" + normalized.summary : "");
          }
          normalized.summary = stripBoilerplate(normalized.summary);
          setAnalysis(normalized);
        } else {
          setAnalysis({ summary: raw, insights: [], recommendations: [] });
        }
      } catch {
        setAnalysis({ summary: raw, insights: [], recommendations: [] });
      }
      setLoading(false);
    }).catch((err: unknown) => {
      setError(
        err instanceof Error
          ? err.message
          : "Dynatrace Intelligence is unavailable. Verify the Davis CoPilot scope is granted."
      );
      setLoading(false);
    });
  }, [open, activeTabKey]);

  if (!open) return { panel: null };

  return {
    panel: (
      <div style={{ padding: "12px 20px 0" }}>
        {loading ? (
          <DTLoadingPanel onClose={close} />
        ) : error ? (
          <DTErrorPanel message={error} onClose={close} />
        ) : analysis ? (
          <AIAssistPanel data={analysis} onClose={close} title="Dynatrace Intelligence" />
        ) : null}
      </div>
    ),
  };
}

// ── Button ────────────────────────────────────────────────────────────────────
export function DTIntelligenceButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  ensureStyles();
  return (
    <button
      className={`cio-ai-assist-btn${open ? " active" : ""}`}
      onClick={onToggle}
      title="Dynatrace Intelligence — generative analysis via Davis CoPilot"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
        <path d="M14 4L15.2 9.6L20 12L15.2 14.4L14 20L12.8 14.4L8 12L12.8 9.6Z" fill="url(#cio-dt-btn-g)" />
        <path d="M7 2L7.7 4.8L10 6L7.7 7.2L7 10L6.3 7.2L4 6L6.3 4.8Z" fill="url(#cio-dt-btn-g)" />
        <path d="M5 13L5.5 14.8L7 16L5.5 17.2L5 19L4.5 17.2L3 16L4.5 14.8Z" fill="url(#cio-dt-btn-g)" />
        <defs>
          <linearGradient id="cio-dt-btn-g" x1="3" y1="2" x2="20" y2="20">
            <stop stopColor="#c084fc" /><stop offset="1" stopColor="#818cf8" />
          </linearGradient>
        </defs>
      </svg>
      Dynatrace Intelligence
    </button>
  );
}

// ── Traffic Analyzer prompt builder ──────────────────────────────────────────
export function buildDTPromptTrafficAnalyzer(params: {
  trafficChangePercent: number;
  metrics: { cpuLow: number; cpuAvg: number; cpuHigh: number; cpuChange: number; memLow: number; memAvg: number; memHigh: number; memChange: number; diskLow: number; diskAvg: number; diskHigh: number; diskChange: number; pcc: number } | null;
  cpuForecast: { low: number; avg: number; high: number } | null;
  memForecast: { low: number; avg: number; high: number } | null;
  diskForecast: { low: number; avg: number; high: number } | null;
  timeframeDays: number;
  hostCount: number;
  selectedHostGroups: string[];
  selectedHosts: string[];
}): { text: string; contextData: string } {
  const { trafficChangePercent, metrics, cpuForecast, memForecast, diskForecast, timeframeDays, hostCount, selectedHostGroups, selectedHosts } = params;
  const fmt = (v: number | null | undefined) => v != null ? v.toFixed(1) + "%" : "N/A";
  return {
    text: `Analyze this infrastructure capacity data from Dynatrace Traffic Analyzer. A ${trafficChangePercent >= 0 ? "+" : ""}${trafficChangePercent}% traffic change scenario is being simulated. Assess CPU, Memory, and Disk capacity risks under this traffic change, identify which resources are approaching saturation, and provide prioritized recommendations for infrastructure readiness.`,
    contextData: `Dynatrace Traffic Analyzer — Infrastructure Capacity Assessment
Traffic change scenario: ${trafficChangePercent >= 0 ? "+" : ""}${trafficChangePercent}%
Timeframe: ${timeframeDays} day${timeframeDays !== 1 ? "s" : ""}
Hosts analyzed: ${hostCount}${selectedHostGroups.length > 0 ? "\nHost groups: " + selectedHostGroups.join(", ") : ""}${selectedHosts.length > 0 ? "\nSelected hosts: " + selectedHosts.slice(0, 5).join(", ") + (selectedHosts.length > 5 ? " (+" + (selectedHosts.length - 5) + " more)" : "") : ""}

CPU Utilization (observed):
  Low avg: ${fmt(metrics?.cpuLow)} | Avg: ${fmt(metrics?.cpuAvg)} | High avg: ${fmt(metrics?.cpuHigh)} | WoW change: ${metrics?.cpuChange != null ? (metrics.cpuChange >= 0 ? "+" : "") + metrics.cpuChange.toFixed(1) + "%" : "N/A"}
  Traffic-correlated coefficient (PCC): ${metrics?.pcc != null ? metrics.pcc.toFixed(3) : "N/A"}

CPU Forecast (at +${trafficChangePercent}% traffic):
  Low: ${fmt(cpuForecast?.low)} | Avg: ${fmt(cpuForecast?.avg)} | High: ${fmt(cpuForecast?.high)}

Memory Utilization (observed):
  Low avg: ${fmt(metrics?.memLow)} | Avg: ${fmt(metrics?.memAvg)} | High avg: ${fmt(metrics?.memHigh)} | WoW change: ${metrics?.memChange != null ? (metrics.memChange >= 0 ? "+" : "") + metrics.memChange.toFixed(1) + "%" : "N/A"}

Memory Forecast (at +${trafficChangePercent}% traffic):
  Low: ${fmt(memForecast?.low)} | Avg: ${fmt(memForecast?.avg)} | High: ${fmt(memForecast?.high)}

Disk Free Space (observed):
  Low avg: ${fmt(metrics?.diskLow)} | Avg: ${fmt(metrics?.diskAvg)} | High avg: ${fmt(metrics?.diskHigh)} | WoW change: ${metrics?.diskChange != null ? (metrics.diskChange >= 0 ? "+" : "") + metrics.diskChange.toFixed(1) + "%" : "N/A"}

Disk Forecast (at +${trafficChangePercent}% traffic):
  Low: ${fmt(diskForecast?.low)} | Avg: ${fmt(diskForecast?.avg)} | High: ${fmt(diskForecast?.high)}`,
  };
}
