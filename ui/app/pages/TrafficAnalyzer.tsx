import React, { useState, useMemo, useCallback } from "react";
import "./TrafficAnalyzer.css";
import { Flex } from "@dynatrace/strato-components/layouts";
import { Heading, Strong, Paragraph } from "@dynatrace/strato-components/typography";
import { SingleValue } from "@dynatrace/strato-components/charts";
import { HoneycombChart } from "@dynatrace/strato-components/charts";
import type { HoneycombTileNumericData } from "@dynatrace/strato-components/charts";
import { CategoricalBarChart } from "@dynatrace/strato-components-preview/charts";
import { GaugeChart } from "@dynatrace/strato-components-preview/charts";
import { Select } from "@dynatrace/strato-components-preview/forms";
import { NumberInput } from "@dynatrace/strato-components/forms";
import { DataTable } from "@dynatrace/strato-components-preview/tables";
import { ProgressCircle } from "@dynatrace/strato-components/content";
import { Tabs, Tab } from "@dynatrace/strato-components/navigation";
import { Modal } from "@dynatrace/strato-components/overlays";
import { Button } from "@dynatrace/strato-components/buttons";
import { SettingIcon, HelpIcon } from "@dynatrace/strato-icons";
import { useDql } from "@dynatrace-sdk/react-hooks";
import {
  hostListQuery,
  hostGroupListQuery,
  hostsForGroupQuery,
  resolveHostScope,
  metricsQuery,
  cpuByHostQuery,
  memoryByHostQuery,
  networkByHostQuery,
  analyticsQuery,
  parseMetrics,
  parseAnalytics,
  forecast,
  forecastForHost,
  computePCC,
} from "../queries";
import type { MetricsData, AnalyticsData } from "../queries";
import { DTIntelligenceContext, DTIntelligenceButton, useDTIntelligence } from "../components/DynatraceIntelligence";

const TRAFFIC_CHANGE_OPTIONS = [
  0, 1, 2, 3, 4, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75,
  80, 85, 90, 95, 100, 110, 120, 130, 140, 147, 150, 200, 250, 300, 350, 400,
  450, 500, 600, 700, 800, 900, 1000, 2000, 3000, 4000, 5000,
];

const DEFAULT_PROVISION_GOAL = 80;
const DEFAULT_NET_PROVISION_GOAL = 100_000_000;
const DEFAULT_TOP_N = 100;
const DEFAULT_TRAFFIC_METRIC = "dt.host.net.nic.bytes_rx";

const TAB_DEFINITIONS = [
  { id: "overview", title: "Overview" },
  { id: "forecast-breakdown", title: "Forecast Breakdown" },
  { id: "metrics-observed", title: "Metrics - Observed" },
  { id: "metrics-forecast", title: "Metrics - Forecast" },
  { id: "top-cpu", title: "Top Impacted Entities - CPU" },
  { id: "top-memory", title: "Top Impacted Entities - Memory" },
  { id: "top-disk", title: "Top Impacted Entities - Network I/O" },
  { id: "analytics", title: "Analytics" },
  { id: "saturation", title: "Saturation Countdown" },
  { id: "what-if", title: "What-If Scenarios" },
  { id: "right-sizing", title: "Right-Sizing" },
  { id: "host-heatmap", title: "Host Heatmap" },
  { id: "correlation-matrix", title: "Correlation Matrix" },
  { id: "trend-analysis", title: "Trend Analysis" },
  { id: "capacity-report", title: "Capacity Report" },
  { id: "baselines", title: "Baselines" },
  { id: "alert-rules", title: "Alert Rules" },
];

interface TabConfig {
  id: string;
  visible: boolean;
}

const DEFAULT_TAB_CONFIG: TabConfig[] = TAB_DEFINITIONS.map((t) => ({ id: t.id, visible: true }));

const TIMEFRAME_OPTIONS = [
  { label: "1 day", value: 1 },
  { label: "2 days", value: 2 },
  { label: "3 days", value: 3 },
  { label: "5 days", value: 5 },
  { label: "7 days", value: 7 },
  { label: "14 days", value: 14 },
  { label: "30 days", value: 30 },
  { label: "60 days", value: 60 },
  { label: "90 days", value: 90 },
  { label: "180 days", value: 180 },
  { label: "365 days", value: 365 },
];

function getResourceColor(value: number): string {
  if (value >= 90) return "#F8312F";
  if (value >= 80) return "#FCD53F";
  return "#00D26A";
}

function getChangeColor(value: number): string {
  if (value <= 0) return "#00D26A";
  if (value >= 5) return "#F8312F";
  return "#FCD53F";
}

function getProvisioningColor(value: number): string {
  if (value < -5 || value >= 5) return "#F8312F";
  return "#00D26A";
}

function getPccColor(value: number): string {
  if (value >= 0.5) return "#00D26A";
  if (value >= 0.3) return "#FCD53F";
  return "#F8312F";
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

function num(v: unknown): number {
  return typeof v === "number" ? v : 0;
}

function SectionHeader({ title }: { title: string }) {
  return (
    <div style={{ padding: "10px 20px", background: "linear-gradient(135deg, #0d3fb8 0%, #134fc9 50%, #1a6bef 100%)", borderRadius: 8, boxShadow: "0 2px 12px rgba(19, 79, 201, 0.35)" }}>
      <Heading level={5} style={{ color: "#fff", margin: 0, letterSpacing: 0.5 }}>{title}</Heading>
    </div>
  );
}

function SubHeader({ title }: { title: string }) {
  return (
    <div style={{ padding: "6px 14px", background: "linear-gradient(135deg, #0d3fb8 0%, #134fc9 100%)", borderRadius: 6, boxShadow: "0 1px 8px rgba(19, 79, 201, 0.25)" }}>
      <Strong style={{ color: "#fff", letterSpacing: 0.3 }}>{title}</Strong>
    </div>
  );
}

const GREEN = "#00D26A";
const YELLOW = "#FCD53F";
const RED = "#F8312F";
const BLUE = "#134FC9";

// ═══════════════════════════ AI INSIGHTS ═══════════════════════════

type AISeverity = "good" | "info" | "warning" | "critical";
type AIImpact = "high" | "medium" | "low";
interface AIInsight { severity: AISeverity; text: string; }
interface AIRec { impact: AIImpact; text: string; }
interface AIInsightsData { summary: string; insights: AIInsight[]; recs: AIRec[]; }

const AI_ICONS: Record<AISeverity, string> = { good: "✅", info: "📊", warning: "⚠️", critical: "🔴" };

function SparkleIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
      <path d="M12 2L13.8 9.2L21 11L13.8 12.8L12 20L10.2 12.8L3 11L10.2 9.2L12 2Z" fill="url(#tafi-sg)" />
      <defs>
        <linearGradient id="tafi-sg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#A56EFF" /><stop offset="100%" stopColor="#6366F1" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function StreamText({ text, baseDelay }: { text: string; baseDelay: number }) {
  const tokens = text.split(/(\s+)/);
  let wordIndex = 0;
  return (
    <span>
      {tokens.map((token, i) => {
        if (/^\s+$/.test(token)) return token;
        const delay = baseDelay + wordIndex * 60;
        wordIndex++;
        return <span key={i} className="tafi-ai-stream-word" style={{ animationDelay: `${delay}ms` }}>{token}</span>;
      })}
    </span>
  );
}

function AIInsightsPanel({ data, onClose }: { data: AIInsightsData; onClose?: () => void }) {
  const summaryWords = data.summary.split(/\s+/).length;
  let offset = summaryWords * 60 + 400;
  const insightOffsets = data.insights.map(ins => {
    const myOffset = offset;
    offset += ins.text.split(/\s+/).length * 60 + 240;
    return myOffset;
  });
  const recSectionOffset = offset;
  const recOffsets = data.recs.map((_, i) => recSectionOffset + 300 + i * 800);

  return (
    <div className="tafi-ai-panel">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <SparkleIcon />
          <span className="tafi-ai-section-label" style={{ marginBottom: 0 }}>AI Insights</span>
        </div>
        {onClose && (
          <button onClick={onClose} style={{ background: "none", border: "none", color: "rgba(180,140,255,0.6)", cursor: "pointer", fontSize: 16, lineHeight: 1, padding: "0 2px" }} title="Close">✕</button>
        )}
      </div>
      <div style={{ marginBottom: 16 }}>
        <div className="tafi-ai-section-label" style={{ opacity: 0, animation: "tafi-ai-wordfade 0.3s ease forwards", animationDelay: "100ms", marginBottom: 8 }}>Summary</div>
        <div className="tafi-ai-summary">
          <StreamText text={data.summary} baseDelay={200} />
        </div>
      </div>
      {data.insights.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <div className="tafi-ai-section-label" style={{ opacity: 0, animation: "tafi-ai-wordfade 0.3s ease forwards", animationDelay: `${(insightOffsets[0] ?? recSectionOffset) - 200}ms`, marginBottom: 8 }}>Insights</div>
          {data.insights.map((ins, i) => (
            <div key={i} className={`tafi-ai-insight-row ${ins.severity}`} style={{ opacity: 0, animation: "tafi-ai-rowfadein 0.3s ease forwards", animationDelay: `${insightOffsets[i] - 100}ms` }}>
              <span className="tafi-ai-icon">{AI_ICONS[ins.severity]}</span>
              <StreamText text={ins.text} baseDelay={insightOffsets[i]} />
            </div>
          ))}
        </div>
      )}
      {data.recs.length > 0 && (
        <div>
          <div className="tafi-ai-section-label" style={{ opacity: 0, animation: "tafi-ai-wordfade 0.3s ease forwards", animationDelay: `${recSectionOffset}ms`, marginBottom: 8 }}>Recommendations</div>
          {data.recs.map((rec, i) => (
            <div key={i} className="tafi-ai-rec-row" style={{ opacity: 0, animation: "tafi-ai-rowfadein 0.3s ease forwards", animationDelay: `${recOffsets[i]}ms` }}>
              <span className={`tafi-ai-badge ${rec.impact}`}>{rec.impact}</span>
              <StreamText text={rec.text} baseDelay={recOffsets[i] + 100} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Analysis functions (rules-based, infra best practices) ──

function analyzeOverview(p: {
  cpuFcHigh: number; memFcHigh: number; netFcHigh: number;
  cpuProv: number; memProv: number; netProv: number;
  cpuPCC: number; memPCC: number; netPCC: number;
  provGoal: number; trafficPct: number;
  cpuChange: number; memChange: number; netChange: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  const resStatus = (name: string, val: number) => {
    if (val >= 90) ins.push({ severity: "critical", text: `${name} forecast high is ${round(val)}% — exceeds the 90% critical threshold. Capacity action required.` });
    else if (val >= 80) ins.push({ severity: "warning", text: `${name} forecast high is ${round(val)}% — in the 80–90% warning zone. Plan ahead.` });
    else ins.push({ severity: "good", text: `${name} forecast high is ${round(val)}% — below 80%, within healthy range.` });
  };
  resStatus("CPU", p.cpuFcHigh); resStatus("Memory", p.memFcHigh); resStatus("Network I/O", p.netFcHigh);
  const weakPCC = ([["CPU", p.cpuPCC], ["Memory", p.memPCC], ["Network I/O", p.netPCC]] as [string, number][]).filter(([, v]) => v < 0.3);
  if (weakPCC.length) ins.push({ severity: "warning", text: `${weakPCC.map(([n]) => n).join(", ")} ${weakPCC.length > 1 ? "have" : "has"} weak traffic correlation (PCC < 0.3) — forecasts may be less reliable for these resources.` });
  const under = [["CPU", p.cpuProv], ["Memory", p.memProv], ["Network I/O", p.netProv]] as [string, number][];
  const underNames = under.filter(([, v]) => v < 0).map(([n]) => n);
  if (underNames.length) { ins.push({ severity: "critical", text: `${underNames.join(", ")} projected to exceed the ${p.provGoal}% provisioning goal at +${p.trafficPct}% traffic.` }); recs.push({ impact: "high", text: `Plan capacity expansion for ${underNames.join(", ")} before reaching the ${p.provGoal}% threshold. Review the Saturation and Right-Sizing tabs for host-level detail.` }); }
  if (p.trafficPct > 0) recs.push({ impact: "medium", text: `At +${p.trafficPct}% traffic, use the Saturation Countdown and Right-Sizing tabs to identify which specific hosts need attention.` });
  if (p.cpuPCC >= 0.5 && p.memPCC >= 0.5) recs.push({ impact: "low", text: `CPU and Memory are both traffic-correlated — plan capacity changes together since a traffic spike will stress both simultaneously.` });
  const crit = ins.filter(i => i.severity === "critical").length;
  const warn = ins.filter(i => i.severity === "warning").length;
  const summary = `The Overview tab is the capacity planning command center for Platform Engineers, SREs, and Infrastructure Managers. It answers the central question: can current infrastructure absorb +${p.trafficPct}% more traffic across CPU, Memory, and Network I/O simultaneously? Each resource gauge shows the PCC-weighted forecast high at the selected scenario — strong traffic correlation (PCC ≥ 0.7) makes forecasts highly reliable, while weak correlation (< 0.3) signals that other drivers dominate utilization and forecasts carry wider uncertainty. Provisioning headroom compares the forecast against your ${p.provGoal}% target: a positive score means capacity buffer exists, a negative score means the planning ceiling is already exceeded. Google SRE and AWS Well-Architected both recommend maintaining peak utilization below 80% with a 90-day capacity runway. Use the Saturation and Right-Sizing tabs for host-level drill-down once this overview flags a concern. ${crit >= 2 ? `Critical capacity risk detected across ${crit} resources at the +${p.trafficPct}% scenario — the fleet cannot handle this load without immediate expansion.` : crit === 1 ? `One resource is at critical capacity risk — prioritize it before the next traffic growth event.` : warn > 0 ? `Resources are approaching warning thresholds — proactive capacity planning is recommended.` : `All resources are forecast healthy with adequate headroom at the +${p.trafficPct}% scenario.`}`;
  return { summary, insights: ins.slice(0, 5), recs: recs.slice(0, 3) };
}

function analyzeForecastBreakdown(p: {
  cpuObsHigh: number; cpuFcHigh: number; cpuFcPct: number;
  memObsHigh: number; memFcHigh: number; memFcPct: number;
  netObsHigh: number; netFcHigh: number; netFcPct: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  const deltas = [["CPU", p.cpuFcHigh - p.cpuObsHigh, p.cpuFcHigh, p.cpuFcPct], ["Memory", p.memFcHigh - p.memObsHigh, p.memFcHigh, p.memFcPct], ["Network I/O", p.netFcHigh - p.netObsHigh, p.netFcHigh, p.netFcPct]] as [string, number, number, number][];
  deltas.sort((a, b) => b[1] - a[1]);
  deltas.forEach(([name, delta, fcHigh, fcPct]) => {
    if (fcHigh >= 90) ins.push({ severity: "critical", text: `${name} forecast high is ${round(fcHigh)}% — critical threshold exceeded (Δ +${round(delta)}% from observed).` });
    else if (fcHigh >= 80) ins.push({ severity: "warning", text: `${name} forecast high is ${round(fcHigh)}% — warning zone (Δ +${round(delta)}% from observed, +${round(fcPct)}% change).` });
    else ins.push({ severity: "good", text: `${name} forecast high is ${round(fcHigh)}% — healthy (Δ +${round(delta)}% from observed).` });
  });
  const largest = deltas[0];
  if (largest[1] > 10) recs.push({ impact: "high", text: `${largest[0]} shows the largest increase (${round(largest[1])}pp above observed). Prioritize capacity review for this resource.` });
  recs.push({ impact: "medium", text: `Use the Top Impacted Entities tabs to identify which specific hosts are driving the largest forecast deltas.` });
  const allGreen = deltas.every(([, , fch]) => fch < 80);
  const summary = `The Forecast Breakdown tab is for Capacity Planners and Infrastructure Engineers who need to understand exactly how much each resource changes between observed conditions and the projected traffic scenario. Rather than showing only final forecast values, this tab decomposes the delta — how many percentage points does CPU, Memory, or Network I/O shift as traffic increases? This reveals which resources are traffic-elastic and will hit thresholds faster under sustained growth versus which are capacity-stable. The horizontal bar charts compare observed low, average, and high values against their forecast counterparts, making traffic sensitivity visually obvious. Best practice is to act on the resource with the largest delta-and-high combination first, as it will reach capacity limits soonest. ${allGreen ? `All three resources are forecasted below 80% at this scenario — the observed-to-forecast delta is modest and capacity looks well-positioned.` : `${deltas[0][0]} shows the largest forecast increase — review the Top Impacted Entities tabs to find which hosts are driving this delta.`}`;
  return { summary, insights: ins.slice(0, 5), recs: recs.slice(0, 3) };
}

function analyzeMetricsObserved(p: {
  cpuLow: number; cpuAvg: number; cpuHigh: number; cpuChange: number;
  memLow: number; memAvg: number; memHigh: number; memChange: number;
  netLow: number; netAvg: number; netHigh: number; netChange: number;
  trafficChange: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  const check = (name: string, high: number, change: number) => {
    if (high >= 90) ins.push({ severity: "critical", text: `${name} high average is ${round(high)}% — already in the critical zone under observed conditions.` });
    else if (high >= 80) ins.push({ severity: "warning", text: `${name} high average is ${round(high)}% — already in the warning zone without any traffic growth applied.` });
    else ins.push({ severity: "good", text: `${name} high average is ${round(high)}% — healthy under current observed load.` });
    if (change >= 20) ins.push({ severity: "warning", text: `${name} shows ${round(change)}% swing between low and high periods — high variability suggests spiky workloads that may stress capacity unexpectedly.` });
  };
  check("CPU", p.cpuHigh, p.cpuChange); check("Memory", p.memHigh, p.memChange); check("Network I/O", p.netHigh, p.netChange);
  if (p.trafficChange >= 30) ins.push({ severity: "info", text: `Traffic itself varies ${round(p.trafficChange)}% between low and high periods — this variability is the foundation of all forecasts.` });
  const maxChange = Math.max(p.cpuChange, p.memChange, p.netChange);
  if (maxChange >= 20) recs.push({ impact: "medium", text: `High resource variability suggests bursty workloads. Ensure your provisioning goal accounts for peak periods, not averages.` });
  recs.push({ impact: "low", text: `Observed metrics are baseline — apply a traffic scenario using the slider to see how these values are projected to change under load.` });
  const worstHigh = Math.max(p.cpuHigh, p.memHigh, p.netHigh);
  const summary = `The Metrics Observed tab gives Capacity Analysts, SREs, and Platform Engineers the ground-truth baseline of actual infrastructure behavior with no traffic scenario applied — these values are the foundation all forecasts are built from. It shows low, average, and high utilization for CPU, Memory, Network I/O, and the traffic metric across the selected timeframe, along with the percent swing between low and high periods. A swing above 20% indicates volatile, bursty workloads that require peak-based provisioning rather than average-based planning — one of the most common sources of capacity surprises in production. This tab is the right starting point: if observed values are already in warning or critical territory, no traffic growth is needed to have a capacity problem. ${worstHigh >= 90 ? `At least one resource is already at critical levels under observed conditions — investigate and resolve this before applying any traffic growth scenario.` : worstHigh >= 80 ? `Observed data shows resources in the warning zone — limited headroom exists even without traffic growth.` : `Observed resource levels are within healthy bounds — the forecasting foundation is solid. Apply a traffic scenario to assess future capacity needs.`}`;
  return { summary, insights: ins.slice(0, 5), recs: recs.slice(0, 3) };
}

function analyzeMetricsForecast(p: {
  cpuFcLow: number; cpuFcAvg: number; cpuFcHigh: number; cpuFcPct: number;
  memFcLow: number; memFcAvg: number; memFcHigh: number; memFcPct: number;
  netFcLow: number; netFcAvg: number; netFcHigh: number; netFcPct: number;
  trafficPct: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  const check = (name: string, low: number, avg: number, high: number, pct: number) => {
    if (high >= 90) ins.push({ severity: "critical", text: `${name} forecast high is ${round(high)}% at +${p.trafficPct}% traffic — critical. Even the average (${round(avg)}%) is approaching risk levels.` });
    else if (high >= 80) ins.push({ severity: "warning", text: `${name} forecast high is ${round(high)}% at +${p.trafficPct}% traffic — warning zone. Low forecast is ${round(low)}%.` });
    else ins.push({ severity: "good", text: `${name} forecast high is ${round(high)}% at +${p.trafficPct}% traffic — healthy (${round(pct)}% change from observed).` });
  };
  check("CPU", p.cpuFcLow, p.cpuFcAvg, p.cpuFcHigh, p.cpuFcPct);
  check("Memory", p.memFcLow, p.memFcAvg, p.memFcHigh, p.memFcPct);
  check("Network I/O", p.netFcLow, p.netFcAvg, p.netFcHigh, p.netFcPct);
  if (p.trafficPct === 0) ins.push({ severity: "info", text: `Traffic slider is at 0% — these values reflect current observed metrics. Adjust the slider to model growth scenarios.` });
  const maxFcHigh = Math.max(p.cpuFcHigh, p.memFcHigh, p.netFcHigh);
  if (maxFcHigh >= 80) recs.push({ impact: "high", text: `At +${p.trafficPct}% traffic, one or more resources hit the warning/critical zone. Run What-If Scenarios to find the traffic threshold where each resource first becomes critical.` });
  recs.push({ impact: "medium", text: `Cross-reference with the Top Impacted Entities tabs to identify which hosts will first breach capacity at this traffic level.` });
  const summary = `The Metrics Forecast tab gives Capacity Planners and Infrastructure Engineers a forward-looking view of what CPU, Memory, Network I/O, and traffic volumes will look like at the currently selected scenario — the quantitative complement to the Observed tab. It shows low, average, and high forecast values per resource along with the percentage growth from baseline, making it easy to communicate specific capacity requirements in concrete terms. Forecasts are linear projections scaled by PCC: resources with weak traffic correlation show muted growth regardless of the traffic slider, which is a signal that their utilization is driven by other factors not captured by the traffic metric. Use What-If Scenarios to explore multiple growth milestones without repeatedly adjusting the slider. ${maxFcHigh >= 90 ? `At +${p.trafficPct}% traffic, critical thresholds are breached — infrastructure cannot sustain this load without additional capacity.` : maxFcHigh >= 80 ? `At +${p.trafficPct}% traffic, resources are entering the warning zone — capacity action is recommended before this growth level is reached.` : `All resources are forecast in the healthy range at +${p.trafficPct}% traffic — current infrastructure has headroom to absorb this projected load.`}`;
  return { summary, insights: ins.slice(0, 5), recs: recs.slice(0, 3) };
}

function analyzeTopHosts(p: {
  resource: string; tableData: { PCC: number; Provisioning: number; [k: string]: unknown }[];
  fcHighKey: string; obsHighKey: string;
}): AIInsightsData {
  if (!p.tableData.length) return { summary: `The Top Impacted Entities — ${p.resource} tab is the primary host-level drill-down for identifying which specific hosts are most exposed to capacity risk. No host data is currently available — ensure a host or host group is selected and data has loaded.`, insights: [], recs: [] };
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  const fcHighs = p.tableData.map(r => r[p.fcHighKey] as number);
  const critCount = fcHighs.filter(v => v >= 90).length;
  const warnCount = fcHighs.filter(v => v >= 80 && v < 90).length;
  const healthyCount = fcHighs.filter(v => v < 80).length;
  const total = p.tableData.length;
  if (critCount > 0) ins.push({ severity: "critical", text: `${critCount} of ${total} hosts (${Math.round(critCount / total * 100)}%) have ${p.resource} forecast high ≥ 90% — critical.` });
  if (warnCount > 0) ins.push({ severity: "warning", text: `${warnCount} of ${total} hosts (${Math.round(warnCount / total * 100)}%) are in the 80–90% warning zone for ${p.resource}.` });
  if (healthyCount > 0) ins.push({ severity: "good", text: `${healthyCount} of ${total} hosts have ${p.resource} forecast high < 80% — currently healthy.` });
  const lowPCC = p.tableData.filter(r => r.PCC < 0.3).length;
  if (lowPCC > 0) ins.push({ severity: "warning", text: `${lowPCC} host${lowPCC > 1 ? "s" : ""} have low traffic correlation (PCC < 0.3) — ${p.resource} usage on these hosts is driven by factors other than traffic. Forecasts are less predictive for them.` });
  const underProv = p.tableData.filter(r => r.Provisioning < 0).length;
  if (underProv > 0) ins.push({ severity: "critical", text: `${underProv} host${underProv > 1 ? "s are" : " is"} under-provisioned (negative headroom) — forecast ${p.resource} exceeds the provisioning goal.` });
  if (critCount > 0) recs.push({ impact: "high", text: `Prioritize ${p.resource} capacity expansion or load redistribution for the ${critCount} critical host${critCount > 1 ? "s" : ""}. Sort by Forecast ${p.resource} High to identify them.` });
  if (lowPCC > total * 0.3) recs.push({ impact: "medium", text: `Over 30% of hosts have low ${p.resource} correlation with traffic. Investigate other drivers (batch jobs, scheduled tasks, memory leaks) for these hosts.` });
  recs.push({ impact: "low", text: `Use the PCC column to prioritize: high-PCC hosts are the most traffic-sensitive and will respond most directly to traffic growth scenarios.` });
  const summary = `The Top Impacted Entities — ${p.resource} tab is the primary host-level drill-down tool for Host Operators and Capacity Engineers who need to identify which specific hosts are most exposed to capacity risk at the current traffic scenario. Each row shows observed high, forecast high, PCC, and provisioning headroom for an individual host, enabling triage by worst-case exposure rather than fleet averages. The PCC column is especially important: high-PCC hosts move directly with traffic and are the most predictable scaling targets, while low-PCC hosts require separate investigation into non-traffic drivers such as batch jobs, scheduled tasks, or memory leaks. Sort by Forecast ${p.resource} High descending to surface the hosts that will breach capacity first, then cross-reference with the Saturation Countdown for time-to-limit context. ${critCount > 0 ? `${critCount} host${critCount > 1 ? "s are" : " is"} in critical ${p.resource} territory with ${warnCount} more in the warning zone — sort by forecast high to prioritize.` : warnCount > 0 ? `${warnCount} host${warnCount > 1 ? "s are" : " is"} in the ${p.resource} warning zone — no critical hosts yet, but proactive scaling is recommended.` : `All ${total} analyzed hosts have ${p.resource} forecast below 80% — capacity is sufficient across the host pool at this scenario.`}`;
  return { summary, insights: ins.slice(0, 5), recs: recs.slice(0, 3) };
}

function analyzeAnalytics(p: {
  cpuPCC: number; memPCC: number; netPCC: number;
  cpuR2: number; memR2: number; netR2: number;
  cpuElast: number; memElast: number; netElast: number;
  cpuLagBest: string; memLagBest: string; netLagBest: string;
  cpuCV: number; memCV: number; netCV: number;
  cpuP99: number; memP99: number; netP99: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  const pccInsight = (name: string, pcc: number) => {
    if (pcc >= 0.7) ins.push({ severity: "good", text: `${name} is strongly driven by traffic (PCC ${round(pcc)}) — forecasts for ${name.toLowerCase()} are highly reliable.` });
    else if (pcc >= 0.5) ins.push({ severity: "info", text: `${name} has meaningful traffic correlation (PCC ${round(pcc)}) — a useful but not dominant predictor.` });
    else if (pcc >= 0.3) ins.push({ severity: "warning", text: `${name} has moderate traffic correlation (PCC ${round(pcc)}) — traffic is one factor but others dominate. Forecasts have wider uncertainty.` });
    else ins.push({ severity: "warning", text: `${name} shows weak traffic correlation (PCC ${round(pcc)}) — traffic is a poor predictor of ${name.toLowerCase()}. Investigate other drivers.` });
  };
  pccInsight("CPU", p.cpuPCC); pccInsight("Memory", p.memPCC); pccInsight("Network I/O", p.netPCC);
  const highElast = [["CPU", p.cpuElast], ["Memory", p.memElast], ["Network I/O", p.netElast]] as [string, number][];
  highElast.filter(([, e]) => Math.abs(e) > 1).forEach(([name, e]) => ins.push({ severity: "warning", text: `${name} elasticity is ${round(Math.abs(e))}x — it grows ${round(Math.abs(e))}× faster than traffic. This is a bottleneck risk under sustained traffic growth.` }));
  if (p.cpuCV > 0.3 || p.memCV > 0.3) ins.push({ severity: "warning", text: `High coefficient of variation on ${[p.cpuCV > 0.3 ? "CPU" : "", p.memCV > 0.3 ? "Memory" : ""].filter(Boolean).join("/")} indicates volatile, spiky usage. Plan for peak capacity, not averages.` });
  if (Math.max(p.cpuPCC, p.memPCC, p.netPCC) < 0.3) recs.push({ impact: "high", text: `All resources show weak traffic correlation. Consider reviewing the traffic metric used in Settings — it may not accurately represent the actual load driver.` });
  const highElastNames = highElast.filter(([, e]) => Math.abs(e) > 1).map(([n]) => n);
  if (highElastNames.length) recs.push({ impact: "high", text: `${highElastNames.join(" and ")} amplify traffic changes. During traffic spikes, these resources will hit limits faster than others — ensure auto-scaling or over-provisioning covers them.` });
  recs.push({ impact: "low", text: `Lag correlation tells you how quickly resources respond to traffic. If a resource's best correlation is at a lag offset, pre-provision it before anticipated traffic events.` });
  const bestPCC = Math.max(p.cpuPCC, p.memPCC, p.netPCC);
  const summary = `The Analytics tab is for Infrastructure Engineers and Performance Analysts who want to understand the statistical relationship between traffic and resource utilization — moving beyond simple linear forecasts to assess confidence, sensitivity, and timing. Pearson Correlation Coefficient (PCC) and R² measure how reliably traffic predicts each resource: PCC ≥ 0.7 means forecasts are highly trustworthy, below 0.3 means traffic is a poor predictor and other drivers dominate. Elasticity quantifies amplification: a value above 1.0 means a resource grows faster than traffic and will hit capacity disproportionately during spikes. Coefficient of Variation (CV) captures volatility — high-CV resources must be provisioned to peak, not average, values to avoid surprise saturation. Lag correlation identifies whether resource utilization leads or lags traffic, enabling pre-provisioning before anticipated load events. ${bestPCC < 0.3 ? `Weak correlation across all resources — the selected traffic metric may not represent the actual load driver. Revisit the traffic metric in Settings.` : bestPCC >= 0.7 ? `Strong traffic correlation detected — forecasts carry high confidence. Focus on elasticity and lag metrics for precise capacity timing.` : `Moderate traffic correlation — forecasts are useful directional guides. Plan high-CV resources at P99 levels, not averages.`}`;
  return { summary, insights: ins.slice(0, 5), recs: recs.slice(0, 3) };
}

function analyzeSaturation(p: {
  atRisk: number; warning: number; healthy: number; total: number;
  earliestDays: number; provGoal: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  if (p.atRisk > 0) ins.push({ severity: "critical", text: `${p.atRisk} host${p.atRisk > 1 ? "s are" : " is"} projected to hit the ${p.provGoal}% capacity goal within 30 days. Immediate action required.` });
  if (p.warning > 0) ins.push({ severity: "warning", text: `${p.warning} host${p.warning > 1 ? "s are" : " is"} projected to saturate within 31–90 days. These need to be in the next capacity planning cycle.` });
  if (p.healthy > 0) ins.push({ severity: "good", text: `${p.healthy} host${p.healthy > 1 ? "s are" : " is"} either stable or have 90+ days before saturation.` });
  if (p.total > 0) ins.push({ severity: "info", text: `${Math.round((p.atRisk + p.warning) / p.total * 100)}% of analyzed hosts (${p.atRisk + p.warning}) require capacity attention within the next 90 days.` });
  if (p.atRisk > 0) { recs.push({ impact: "high", text: `${p.atRisk} host${p.atRisk > 1 ? "s need" : " needs"} immediate capacity expansion. Sort the table by Earliest Saturation to identify and escalate the most urgent cases.` }); recs.push({ impact: "high", text: `Review the Right-Sizing tab — some at-risk hosts may also have over-provisioned resources that can be rebalanced without new hardware.` }); }
  if (p.warning > 0) recs.push({ impact: "medium", text: `Schedule capacity planning for the ${p.warning} host${p.warning > 1 ? "s" : ""} in the 31–90 day window. This timeframe allows for procurement and provisioning lead time.` });
  const summary = `The Saturation Countdown tab gives Platform Engineers, Capacity Managers, and On-Call SREs a time-based urgency view: for each host, it estimates how many days until any resource hits your ${p.provGoal}% provisioning goal at the current growth trajectory. This fundamentally differs from threshold-based alerting — it answers "how long do we have?" rather than "have we already breached?" The 30-day bucket signals action required this sprint, the 31–90 day bucket feeds the next planning cycle, and hosts beyond 90 days are monitored but not yet urgent. Cloud provisioning typically takes 1–3 days; on-premises hardware procurement often takes 4–8 weeks — meaning the 31–90 day window is the practical action horizon for most environments. ${p.atRisk === 0 && p.warning === 0 ? `No hosts are projected to saturate within 90 days at the current growth rate — capacity posture is healthy.` : p.atRisk > 0 ? `${p.atRisk} host${p.atRisk > 1 ? "s are" : " is"} at critical saturation risk within 30 days${p.earliestDays !== Infinity ? ` — the earliest is in ${p.earliestDays} day${p.earliestDays !== 1 ? "s" : ""}` : ""} — immediate action required.` : `No hosts in the critical 30-day window, but ${p.warning} require capacity attention within 90 days — begin procurement planning now.`}`;
  return { summary, insights: ins.slice(0, 5), recs: recs.slice(0, 3) };
}

function analyzeWhatIf(p: {
  scenarios: { name: string; trafficPct: number; cpuHigh: number; memHigh: number; netHigh: number; cpuProv: number; memProv: number; netProv: number }[];
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  p.scenarios.forEach(s => {
    const worst = Math.max(s.cpuHigh, s.memHigh, s.netHigh);
    const underProv = [s.cpuProv < 0 ? "CPU" : "", s.memProv < 0 ? "MEM" : "", s.netProv < 0 ? "Net I/O" : ""].filter(Boolean);
    if (worst >= 90 || underProv.length > 0) ins.push({ severity: "critical", text: `Scenario "${s.name}" (+${s.trafficPct}%): resource${underProv.length ? ` (${underProv.join(", ")}) under-provisioned` : ` peaks at ${round(worst)}%`} — critical.` });
    else if (worst >= 80) ins.push({ severity: "warning", text: `Scenario "${s.name}" (+${s.trafficPct}%): at least one resource reaches ${round(worst)}% — warning zone.` });
    else ins.push({ severity: "good", text: `Scenario "${s.name}" (+${s.trafficPct}%): all resources below 80% — infrastructure handles this load.` });
  });
  const critScenarios = p.scenarios.filter(s => Math.max(s.cpuHigh, s.memHigh, s.netHigh) >= 90 || s.cpuProv < 0 || s.memProv < 0 || s.netProv < 0);
  if (critScenarios.length) recs.push({ impact: "high", text: `${critScenarios.length} scenario${critScenarios.length > 1 ? "s breach" : " breaches"} critical thresholds. Define your growth ceiling and plan capacity to cover the worst case.` });
  const safeScenarios = p.scenarios.filter(s => Math.max(s.cpuHigh, s.memHigh, s.netHigh) < 80);
  if (safeScenarios.length) recs.push({ impact: "low", text: `Current infrastructure safely handles: ${safeScenarios.map(s => s.name).join(", ")}. Use this as your comfort envelope for traffic events.` });
  const worstCaseTraffic = p.scenarios.reduce((max, s) => s.trafficPct > max ? s.trafficPct : max, 0);
  const allOk = p.scenarios.every(s => Math.max(s.cpuHigh, s.memHigh, s.netHigh) < 80);
  const summary = `The What-If Scenarios tab is built for Capacity Planners and Engineering Managers running pre-event infrastructure assessments — product launches, seasonal peaks, marketing campaigns, or major releases. It lets you define named traffic growth scenarios and immediately see whether CPU, Memory, and Network I/O all stay below your provisioning threshold at each level, providing a real-time capacity negotiation tool. The value is in establishing your comfort envelope: scenarios where all resources stay green define your safe operating range, while scenarios that breach thresholds define where additional capacity is required before committing to a traffic target. Each scenario evaluates all three resources simultaneously — a common planning mistake is optimizing for CPU alone while Memory or Network I/O quietly becomes the binding constraint. ${!p.scenarios.length ? `No scenarios defined — add scenarios to compare infrastructure capacity across different traffic growth projections.` : allOk ? `All ${p.scenarios.length} defined scenarios show all resources below 80% — infrastructure has sufficient headroom even at ${worstCaseTraffic}% traffic growth.` : critScenarios.length > 0 ? `${critScenarios.length} of ${p.scenarios.length} scenarios breach critical thresholds — identify the traffic ceiling and plan capacity before committing to those growth targets.` : `All scenarios are in the warning zone or better — no immediate crisis, but growth beyond these scenarios may push resources into critical territory.`}`;
  return { summary, insights: ins.slice(0, 5), recs: recs.slice(0, 3) };
}

function analyzeRightSizing(p: {
  under: number; over: number; optimal: number; lowCorr: number; total: number; provGoal: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  if (p.under > 0) ins.push({ severity: "critical", text: `${p.under} host${p.under > 1 ? "s are" : " is"} under-provisioned — forecasted CPU or Memory exceeds the ${p.provGoal}% provisioning goal. Risk of performance degradation.` });
  if (p.over > 0) ins.push({ severity: "warning", text: `${p.over} host${p.over > 1 ? "s are" : " is"} over-provisioned — both CPU and Memory headroom exceed 40%. Resources are likely being wasted.` });
  if (p.optimal > 0) ins.push({ severity: "good", text: `${p.optimal} host${p.optimal > 1 ? "s are" : " is"} optimally sized — provisioned within healthy headroom margins.` });
  if (p.lowCorr > 0) ins.push({ severity: "info", text: `${p.lowCorr} host${p.lowCorr > 1 ? "s have" : " has"} low traffic correlation — right-sizing analysis excluded them. Independently review these hosts for sizing opportunities.` });
  if (p.total > 0) {
    const overPct = Math.round(p.over / p.total * 100);
    if (overPct >= 30) ins.push({ severity: "warning", text: `${overPct}% of hosts are over-provisioned. This represents a significant cost optimization opportunity — consider right-sizing or redeploying excess capacity.` });
  }
  if (p.under > 0) recs.push({ impact: "high", text: `Address ${p.under} under-provisioned host${p.under > 1 ? "s" : ""} first. Use the Saturation Countdown to determine urgency for each.` });
  if (p.over > 0) recs.push({ impact: "medium", text: `Evaluate ${p.over} over-provisioned host${p.over > 1 ? "s" : ""} for downsizing. A 40%+ headroom on both CPU and Memory is a strong signal these hosts are over-allocated.` });
  recs.push({ impact: "low", text: `Re-run right-sizing analysis after adjusting the traffic scenario slider to understand how sizing changes under different load conditions.` });
  const summary = `The Right-Sizing tab is for Infrastructure Cost Engineers and Platform Architects who want to optimize resource allocation across the host fleet — identifying both under-provisioned hosts that are capacity risks and over-provisioned hosts that represent cost savings or reallocation opportunities. Classification is based on CPU and Memory relative to your ${p.provGoal}% provisioning goal: under-provisioned hosts have forecast utilization that exceeds the threshold (immediate risk), over-provisioned hosts have greater than 40% headroom on both CPU and Memory (waste signal), and optimal hosts fall between. Hosts with low traffic correlation are excluded because their sizing is driven by non-traffic factors this analysis cannot model. The practical optimization play is to reallocate capacity from over-provisioned hosts to under-provisioned ones before procuring new hardware. ${p.under > 0 ? `${p.under} under-provisioned host${p.under > 1 ? "s require" : " requires"} immediate attention — ${p.over} over-provisioned host${p.over > 1 ? "s present" : " presents"} a reallocation opportunity that could offset procurement needs.` : p.over > 0 ? `No under-provisioned hosts detected — ${p.over} over-provisioned host${p.over > 1 ? "s represent" : " represents"} a cost review opportunity.` : `Right-sizing is well-balanced — ${p.optimal} optimal, ${p.under} under, ${p.over} over-provisioned.`}`;
  return { summary, insights: ins.slice(0, 5), recs: recs.slice(0, 3) };
}

function analyzeHeatmap(p: { critCount: number; warnCount: number; healthyCount: number; total: number }): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  const critPct = p.total ? Math.round(p.critCount / p.total * 100) : 0;
  const warnPct = p.total ? Math.round(p.warnCount / p.total * 100) : 0;
  if (p.critCount > 0) ins.push({ severity: "critical", text: `${p.critCount} host${p.critCount > 1 ? "s" : ""} (${critPct}%) show critical CPU forecast (≥90%). These hexagons are red on the map.` });
  if (p.warnCount > 0) ins.push({ severity: "warning", text: `${p.warnCount} host${p.warnCount > 1 ? "s" : ""} (${warnPct}%) are in the CPU warning zone (80–90%).` });
  if (p.healthyCount > 0) ins.push({ severity: "good", text: `${p.healthyCount} host${p.healthyCount > 1 ? "s" : ""} (${100 - critPct - warnPct}%) are in the healthy CPU range (<80%).` });
  if (p.critCount + p.warnCount > p.total * 0.5) ins.push({ severity: "warning", text: `Over 50% of your host pool is in warning or critical territory for CPU — this indicates a systemic capacity shortfall, not isolated hotspots.` });
  if (p.critCount > 0) recs.push({ impact: "high", text: `Investigate red hexagons in the heatmap by hostname. Cross-reference with the Top CPU tab for detailed observed/forecast breakdown.` });
  if (p.warnCount > p.total * 0.2) recs.push({ impact: "medium", text: `More than 20% of hosts are in warning territory. Consider pre-emptive horizontal scaling or load redistribution before the next traffic peak.` });
  const summary = `The Host CPU Heatmap tab gives Operations Teams, NOC Engineers, and Platform Leads a visual fleet-wide pattern recognition tool for CPU capacity at the current traffic scenario. Each hexagon represents one host, colored by its forecast CPU utilization: green below 80%, yellow in the 80–90% warning zone, and red at or above the 90% critical threshold. The heatmap excels at distinguishing isolated capacity hotspots (a few scattered red hexagons) from systemic fleet-wide shortfalls (large clusters of red or yellow). Hover over any hexagon to see the hostname, enabling rapid triage without scanning rows in a table. As a rule of thumb, if more than 10% of hexagons are in warning or critical state, you are facing a fleet-wide concern requiring broad scaling rather than host-by-host remediation. Cross-reference with the Top CPU tab for a sorted breakdown of the highest-risk hosts. ${p.total === 0 ? `No host data available for heatmap analysis.` : p.critCount === 0 && p.warnCount === 0 ? `All ${p.total} hosts are in the healthy CPU range — the heatmap is fully green at this traffic scenario.` : p.critCount > p.total * 0.3 ? `Over 30% of hosts are in critical CPU territory — this is a fleet-wide concern. Broad scaling action is needed.` : `${p.critCount + p.warnCount} of ${p.total} hosts are in warning or critical territory — hover over colored hexagons to identify the specific hosts.`}`;
  return { summary, insights: ins.slice(0, 5), recs: recs.slice(0, 3) };
}

function analyzeCorrelationMatrix(p: {
  trafficCpu: number; trafficMem: number; trafficNet: number;
  cpuMem: number; cpuNet: number; memNet: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  const pairs: [string, number][] = [
    ["Traffic↔CPU", p.trafficCpu], ["Traffic↔Memory", p.trafficMem], ["Traffic↔Network I/O", p.trafficNet],
    ["CPU↔Memory", p.cpuMem], ["CPU↔Network I/O", p.cpuNet], ["Memory↔Network I/O", p.memNet],
  ];
  pairs.forEach(([name, pcc]) => {
    if (pcc >= 0.7) ins.push({ severity: "warning", text: `${name} correlation is ${round(pcc)} (strong) — these resources move together. A spike will stress both simultaneously, compounding risk.` });
    else if (pcc >= 0.5) ins.push({ severity: "info", text: `${name} correlation is ${round(pcc)} — moderate coupling. Plan scaling changes together.` });
    else if (pcc < 0.3) ins.push({ severity: "good", text: `${name} correlation is ${round(pcc)} — weak. These resources respond independently, giving you more flexibility.` });
  });
  const highCrossPairs = [["CPU↔Memory", p.cpuMem], ["CPU↔Network I/O", p.cpuNet], ["Memory↔Network I/O", p.memNet]].filter(([, v]) => (v as number) >= 0.7) as [string, number][];
  if (highCrossPairs.length) recs.push({ impact: "medium", text: `${highCrossPairs.map(([n]) => n).join(", ")} are tightly coupled. When you scale one, scale the other — they will saturate together.` });
  const weakTrafficPairs = [["CPU", p.trafficCpu], ["Memory", p.trafficMem], ["Network I/O", p.trafficNet]].filter(([, v]) => (v as number) < 0.3) as [string, number][];
  if (weakTrafficPairs.length) recs.push({ impact: "high", text: `${weakTrafficPairs.map(([n]) => n).join(", ")} ${weakTrafficPairs.length > 1 ? "have" : "has"} weak traffic correlation — find what actually drives these resources (batch jobs, memory leaks, non-traffic workloads).` });
  const avgPCC = (p.trafficCpu + p.trafficMem + p.trafficNet) / 3;
  const summary = `The Correlation Matrix tab is for Analytics Engineers and Capacity Architects who want to understand the coupling structure between resources and traffic across the host fleet. It shows Pearson Correlation Coefficients for every metric pair — Traffic↔CPU, Traffic↔Memory, Traffic↔Network I/O, and all cross-resource pairs — revealing both forecasting confidence and compound capacity risk. High traffic correlations (≥ 0.7) mean the traffic metric reliably predicts that resource's behavior; low values indicate other drivers dominate and forecasts carry wider uncertainty. High cross-resource correlations mean a traffic spike will stress multiple resources simultaneously, requiring coordinated scaling. Best practice: treat any pair with correlation ≥ 0.7 as "must scale together" — provisioning one without the other leaves the coupled resource as an unaddressed bottleneck. ${avgPCC >= 0.6 ? `Strong overall traffic correlation — the traffic metric reliably predicts infrastructure behavior. High cross-resource coupling means traffic spikes stress multiple resources simultaneously.` : avgPCC >= 0.4 ? `Moderate traffic correlation — forecasts are useful directional indicators. Review cross-resource pairs to understand compound stress patterns during traffic events.` : `Weak overall traffic correlation — the traffic metric may not capture actual workload patterns. Investigate non-traffic drivers and cross-resource relationships.`}`;
  return { summary, insights: ins.slice(0, 6), recs: recs.slice(0, 3) };
}

function analyzeTrend(p: {
  cpuSlope: number; cpuVol: number; cpuStart: number; cpuEnd: number;
  memSlope: number; memVol: number; memStart: number; memEnd: number;
  netSlope: number; netVol: number; netStart: number; netEnd: number;
  trafficSlope: number; trafficVol: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  const trendCheck = (name: string, slope: number, vol: number, start: number, end: number) => {
    if (slope > 0.5) ins.push({ severity: "critical", text: `${name} is growing rapidly (slope ${round(slope)}/interval) — from ${round(start)}% to ${round(end)}% over the analysis window. Capacity action is urgent.` });
    else if (slope > 0.1) ins.push({ severity: "warning", text: `${name} is gradually rising (slope ${round(slope)}/interval), trending from ${round(start)}% to ${round(end)}%. Continued upward trajectory.` });
    else if (slope > -0.1) ins.push({ severity: "good", text: `${name} trend is flat (slope ${round(slope)}/interval) — stable usage over the analysis period.` });
    else ins.push({ severity: "good", text: `${name} is trending downward (slope ${round(slope)}/interval) — usage is decreasing, which is favorable.` });
    if (vol > 5) ins.push({ severity: "warning", text: `${name} has high volatility (residual σ ${round(vol)}) — spiky, unpredictable workload. Capacity must account for peaks, not the smooth trend.` });
  };
  trendCheck("CPU", p.cpuSlope, p.cpuVol, p.cpuStart, p.cpuEnd);
  trendCheck("Memory", p.memSlope, p.memVol, p.memStart, p.memEnd);
  trendCheck("Network I/O", p.netSlope, p.netVol, p.netStart, p.netEnd);
  const fastestResource = [["CPU", p.cpuSlope], ["Memory", p.memSlope], ["Network I/O", p.netSlope]].reduce((max, cur) => (cur[1] as number) > (max[1] as number) ? cur : max) as [string, number];
  if ((fastestResource[1] as number) > 0.1) recs.push({ impact: "medium", text: `${fastestResource[0]} is growing fastest — it will hit capacity limits first if current trends continue. Prioritize it in the next capacity cycle.` });
  if (p.trafficSlope > 0.1) recs.push({ impact: "low", text: `Traffic itself is trending up — this is the root driver of resource growth. Validate with the traffic team whether this growth is sustained or seasonal.` });
  recs.push({ impact: "low", text: `Extend the timeframe in Filters to get a longer trend window — short windows can mislead if they capture a temporary spike or dip.` });
  const anyRapid = [p.cpuSlope, p.memSlope, p.netSlope].some(s => s > 0.5);
  const allFlat = [p.cpuSlope, p.memSlope, p.netSlope].every(s => Math.abs(s) <= 0.1);
  const summary = `The Trend Analysis tab is designed for Capacity Strategists and Infrastructure Analysts who need to understand the directional trajectory of resource utilization over time, independent of any traffic scenario. It decomposes each resource's time series into a linear trend slope, smoothed start and end values, and residual volatility — giving you both the growth direction and the noise level around it. A positive slope indicates growing consumption that will eventually breach capacity; high residual volatility means the trend line understates actual peak risk during spikes. This tab is particularly valuable for distinguishing sustained organic growth (requiring procurement) from temporary anomalies (requiring monitoring). Extend the timeframe in Filters for a more robust slope estimate — short windows are easily dominated by single events. ${anyRapid ? `One or more resources are growing rapidly — at the current rate, capacity thresholds will be breached without intervention. Cross-reference with Saturation Countdown for time estimates.` : allFlat ? `All resource trends are flat over the analysis window — no significant growth detected. Capacity posture is stable; re-analyze periodically to catch emerging trends.` : `Resources show gradual upward trends — no immediate urgency, but the trajectory warrants monitoring. Extend the timeframe to validate whether the slope is sustained or noise.`}`;
  return { summary, insights: ins.slice(0, 6), recs: recs.slice(0, 3) };
}

function analyzeCapacityReport(p: {
  cpuObsHigh: number; cpuFcHigh: number; cpuProv: number; cpuPCC: number;
  memObsHigh: number; memFcHigh: number; memProv: number; memPCC: number;
  netObsHigh: number; netFcHigh: number; netProv: number; netPCC: number;
  under: number; over: number; optimal: number;
  atRisk30: number; warning90: number;
  alertViolations: number; trafficPct: number; provGoal: number; hostsAnalyzed: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  const worstFc = Math.max(p.cpuFcHigh, p.memFcHigh, p.netFcHigh);
  if (worstFc >= 90) ins.push({ severity: "critical", text: `At +${p.trafficPct}% traffic, at least one resource forecast exceeds 90% — fleet is at critical capacity risk.` });
  else if (worstFc >= 80) ins.push({ severity: "warning", text: `At +${p.trafficPct}% traffic, resources are entering the warning zone — plan capacity now.` });
  else ins.push({ severity: "good", text: `All resource forecasts below 80% at +${p.trafficPct}% — fleet capacity looks healthy.` });
  if (p.under > 0) ins.push({ severity: "critical", text: `${p.under} under-provisioned host${p.under > 1 ? "s" : ""} identified — these need immediate remediation.` });
  if (p.atRisk30 > 0) ins.push({ severity: "critical", text: `${p.atRisk30} host${p.atRisk30 > 1 ? "s" : ""} projected to saturate within 30 days — capacity action required this sprint.` });
  if (p.alertViolations > 0) ins.push({ severity: "warning", text: `${p.alertViolations} alert rule violation${p.alertViolations > 1 ? "s" : ""} active — review the Alert Rules tab.` });
  if (p.over > 0) ins.push({ severity: "info", text: `${p.over} over-provisioned host${p.over > 1 ? "s" : ""} represent a cost optimization opportunity.` });
  if (p.under > 0 || p.atRisk30 > 0) recs.push({ impact: "high", text: `Immediate action: address under-provisioned and at-risk hosts before the next traffic event. Use Saturation Countdown for specific timelines.` });
  if (p.over > 0 && p.under > 0) recs.push({ impact: "medium", text: `Consider rebalancing: ${p.over} over-provisioned hosts could donate resources to ${p.under} under-provisioned ones before procuring new hardware.` });
  recs.push({ impact: "low", text: `Share this report with stakeholders using Print to PDF. Include the traffic scenario context (+${p.trafficPct}%) so decision-makers understand the planning assumptions.` });
  const summary = `The Capacity Report tab is designed for Infrastructure Directors, Engineering Managers, and anyone preparing for a capacity review meeting or executive briefing. It synthesizes the most critical signals from every other tab — fleet-level resource forecasts, host-level provisioning status, saturation risk counts, alert violations, and right-sizing opportunities — into a single consolidated view that can be printed to PDF for stakeholder distribution. The report is explicitly parameterized by traffic scenario (+${p.trafficPct}%) and provisioning goal (${p.provGoal}%), keeping planning assumptions transparent for decision-makers. Best practice is to generate this report before major traffic events and after infrastructure changes to certify a known-good capacity state. All ${p.hostsAnalyzed} analyzed hosts are reflected in the summary metrics. ${(p.under > 0 || p.atRisk30 > 0) ? `Capacity posture requires attention: ${p.under} under-provisioned host${p.under !== 1 ? "s" : ""} and ${p.atRisk30} saturation-risk host${p.atRisk30 !== 1 ? "s" : ""} need action before the next traffic event.` : p.warning90 > 0 ? `No immediate crises but ${p.warning90} host${p.warning90 !== 1 ? "s" : ""} will need capacity within 90 days — initiate procurement planning before the window closes.` : `Fleet capacity posture is healthy at the +${p.trafficPct}% scenario — ${p.optimal} optimal hosts with ${p.over} over-provisioned representing a cost review opportunity.`}`;
  return { summary, insights: ins.slice(0, 5), recs: recs.slice(0, 3) };
}

function analyzeBaselines(p: {
  baselines: { name: string; cpuHigh: number; memHigh: number; netHigh: number }[];
  cpuNow: number; memNow: number; netNow: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  if (!p.baselines.length) {
    return { summary: "The Baselines tab gives Platform Engineers and Capacity Managers a longitudinal drift detection capability — you save named snapshots of current resource highs and PCC values, then compare future readings to detect capacity growth or regression. This is most valuable after infrastructure changes (scale-outs, OS upgrades, deployments) or at regular review intervals. No baselines have been saved yet — save your first baseline now to establish a reference point for future comparisons.", insights: [], recs: [{ impact: "low", text: "Save a baseline now to establish a comparison point for future capacity reviews." }] };
  }
  const latest = p.baselines[p.baselines.length - 1];
  const cpuDelta = p.cpuNow - latest.cpuHigh;
  const memDelta = p.memNow - latest.memHigh;
  const netDelta = p.netNow - latest.netHigh;
  if (Math.abs(cpuDelta) > 10) ins.push({ severity: cpuDelta > 0 ? "warning" : "good", text: `CPU high has ${cpuDelta > 0 ? "increased" : "decreased"} by ${round(Math.abs(cpuDelta))}pp since baseline "${latest.name}".` });
  if (Math.abs(memDelta) > 10) ins.push({ severity: memDelta > 0 ? "warning" : "good", text: `Memory high has ${memDelta > 0 ? "increased" : "decreased"} by ${round(Math.abs(memDelta))}pp since baseline "${latest.name}".` });
  if (Math.abs(netDelta) > 10) ins.push({ severity: netDelta > 0 ? "warning" : "good", text: `Network I/O high has ${netDelta > 0 ? "increased" : "decreased"} by ${round(Math.abs(netDelta))}pp since baseline "${latest.name}".` });
  if (cpuDelta < 2 && memDelta < 2 && netDelta < 2) ins.push({ severity: "good", text: `All resources are within 2pp of the latest baseline "${latest.name}" — no significant capacity drift detected.` });
  if (p.baselines.length > 1) ins.push({ severity: "info", text: `${p.baselines.length} baselines saved. Compare across all of them to identify long-term capacity growth trends.` });
  if (cpuDelta > 10 || memDelta > 10) recs.push({ impact: "medium", text: `Significant drift from the last baseline suggests a real workload change. Validate whether this is expected (new deployments, traffic growth) or unexpected (leak, misconfiguration).` });
  recs.push({ impact: "low", text: `Save a new baseline after each significant infrastructure change (scale-out, migration, reconfig) to maintain an accurate history.` });
  const maxDelta = Math.max(Math.abs(cpuDelta), Math.abs(memDelta), Math.abs(netDelta));
  const summary = `The Baselines tab gives Platform Engineers and Capacity Managers a longitudinal drift detection capability — you save named snapshots of current resource highs and PCC values at any point in time, then compare future readings against them to detect capacity growth. This is most valuable after infrastructure changes (scale-outs, OS upgrades, new deployments) or at regular review intervals to verify consumption is growing at the expected rate. A significant drift (> 10pp from a recent baseline) is a signal to investigate whether the change is expected (traffic growth, new workloads) or unexpected (memory leak, runaway process, misconfiguration). Unlike the Trend Analysis tab, baselines persist across sessions and provide a long-term reference independent of the selected timeframe. ${maxDelta < 5 ? `Capacity is stable relative to the latest baseline "${latest.name}" — drift across all resources is under 5pp.` : maxDelta >= 15 ? `Significant capacity drift (${round(maxDelta)}pp) detected since baseline "${latest.name}" — investigate whether this is expected growth or an anomaly.` : `Moderate capacity drift since baseline "${latest.name}" — save updated baselines periodically to track the rate of change.`}`;
  return { summary, insights: ins.slice(0, 5), recs: recs.slice(0, 3) };
}

function analyzeAlertRules(p: {
  ruleCount: number; violationCount: number; violationHosts: string[];
  affectedResources: string[];
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  if (!p.ruleCount) {
    return { summary: "The Alert Rules tab gives Capacity Engineers and On-Call SREs a configurable real-time rule engine for flagging hosts that breach defined capacity thresholds within this app. Rules evaluate against the current data and selected traffic scenario, making them scenario-aware unlike static thresholds in external monitoring tools. You can define rules against any metric column with a comparator and optional host scope. No alert rules have been defined yet — add rules to automatically surface hosts that breach your capacity thresholds.", insights: [], recs: [{ impact: "low", text: "Start with a rule: Forecast CPU High > 90% to immediately surface the most at-risk hosts." }] };
  }
  ins.push({ severity: "info", text: `${p.ruleCount} alert rule${p.ruleCount > 1 ? "s" : ""} active, monitoring ${p.affectedResources.length > 0 ? p.affectedResources.join(", ") : "defined metrics"}.` });
  if (p.violationCount > 0) {
    ins.push({ severity: "critical", text: `${p.violationCount} violation${p.violationCount > 1 ? "s" : ""} across ${p.violationHosts.length} host${p.violationHosts.length > 1 ? "s" : ""} — rules are actively firing.` });
    if (p.violationHosts.length > 10) ins.push({ severity: "warning", text: `${p.violationHosts.length} distinct hosts are violating rules — this is a broad fleet-wide issue, not isolated to a few hosts.` });
  } else {
    ins.push({ severity: "good", text: `No current violations — all hosts are within your defined thresholds.` });
  }
  if (p.violationCount > 0) recs.push({ impact: "high", text: `${p.violationCount} active violation${p.violationCount > 1 ? "s" : ""} — treat these as capacity incidents. Escalate to the team responsible for the affected hosts.` });
  if (p.ruleCount < 3) recs.push({ impact: "low", text: `Consider adding more rules to cover all resources (CPU, Memory, Network I/O) and both observed and forecast values for comprehensive coverage.` });
  recs.push({ impact: "low", text: `Alert rules evaluate in real-time against the current data. Adjust the traffic scenario slider to see which hosts would violate thresholds under different growth conditions.` });
  const summary = `The Alert Rules tab gives Capacity Engineers and On-Call SREs a configurable real-time rule engine for flagging hosts that breach defined capacity thresholds within this app. Rules evaluate against the current data and selected traffic scenario — making them scenario-aware unlike static monitoring thresholds in external observability tools. You can define rules against any metric column (Forecast CPU High, Observed Memory High, Provisioning, PCC) with a comparator and optional host-level scope. This tab is most useful for quick pre-event validation — "show me all hosts where Forecast CPU exceeds 90% at this traffic scenario" — and for establishing capacity-aware alerting posture during capacity reviews. Rules are session-persistent but not shared; for production alerting, implement equivalent rules in your Dynatrace metric events configuration. ${p.violationCount === 0 ? `All ${p.ruleCount} alert rule${p.ruleCount > 1 ? "s are" : " is"} green — no hosts currently violate your defined thresholds.` : `${p.violationCount} active violation${p.violationCount > 1 ? "s" : ""} across ${p.violationHosts.length} host${p.violationHosts.length > 1 ? "s" : ""} — these hosts are breaching your capacity thresholds and require immediate triage.`}`;
  return { summary, insights: ins.slice(0, 5), recs: recs.slice(0, 3) };
}

function InsightBox({ children, color }: { children: React.ReactNode; color?: string }) {
  return (
    <div style={{ padding: "12px 16px", background: "linear-gradient(135deg, rgba(30, 35, 55, 0.7) 0%, rgba(22, 26, 42, 0.9) 100%)", border: `1px solid ${color ?? "rgba(69, 137, 255, 0.3)"}`, borderLeft: `4px solid ${color ?? "#4589FF"}`, borderRadius: 8, fontSize: 13, lineHeight: 1.7, color: "#d0d4e0" }}>
      {children}
    </div>
  );
}

interface AlertRule {
  id: number;
  metric: string;
  comparator: string;
  threshold: number;
  host?: string;
}

interface Scenario {
  id: number;
  name: string;
  trafficPercent: number;
}

interface Baseline {
  id: number;
  name: string;
  timestamp: string;
  cpuHigh: number;
  memHigh: number;
  netHigh: number;
  cpuPCC: number;
  memPCC: number;
  netPCC: number;
}

const TILE_BORDER = "1px solid rgba(99, 130, 191, 0.25)";
const TILE_SHADOW = "0 2px 8px rgba(0, 0, 0, 0.2), 0 0 1px rgba(99, 130, 191, 0.2)";
const TILE_BG = "linear-gradient(145deg, rgba(30, 35, 55, 0.6) 0%, rgba(22, 26, 42, 0.8) 100%)";

function MetricCard({ label, value, unit, color, bordered, style: extraStyle }: { label: string; value: number; unit?: string; color: string; bordered?: boolean; style?: React.CSSProperties }) {
  return (
    <div style={{ flex: "1 1 180px", minWidth: 160, maxWidth: 280, width: 200, height: 80, textAlign: "center", ...(bordered ? { border: TILE_BORDER, borderRadius: 10, padding: 4, background: TILE_BG, boxShadow: TILE_SHADOW, transition: "box-shadow 0.2s ease, transform 0.2s ease" } : {}), ...extraStyle }}>
      <SingleValue data={round(value)} label={label} unit={unit} color={color} />
    </div>
  );
}

function ArrowRight() {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minWidth: 120, flex: "0 0 120px" }}>
      <svg width="120" height="80" viewBox="0 0 120 80" fill="none" style={{ filter: "drop-shadow(0 0 6px rgba(19, 79, 201, 0.5))" }}>
        <defs>
          <linearGradient id="arrowGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#4589FF" />
            <stop offset="100%" stopColor="#134FC9" />
          </linearGradient>
        </defs>
        <path d="M5 40h90M80 10l30 30-30 30" stroke="url(#arrowGrad)" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

// Threshold factory functions - use custom comparator for yellow ranges
function resourceThresholds(key: string): any[] {
  return [
    { comparator: "greater-than-or-equal-to" as const, value: 90, backgroundColor: "#F8312F", color: "#000" },
    { comparator: ((row: any) => { const v = row[key]; return v >= 80 && v < 90; }), backgroundColor: "#FCD53F", color: "#000" },
    { comparator: "less-than" as const, value: 80, backgroundColor: "#00D26A", color: "#000" },
  ];
}

const PROVISIONING_THRESHOLDS = [
  { comparator: "less-than" as const, value: 0, backgroundColor: "#F8312F", color: "#000" },
  { comparator: "greater-than-or-equal-to" as const, value: 0, backgroundColor: "#00D26A", color: "#000" },
];

function pccThresholds(key: string): any[] {
  return [
    { comparator: "greater-than-or-equal-to" as const, value: 0.5, backgroundColor: "#00D26A", color: "#000" },
    { comparator: ((row: any) => { const v = row[key]; return v >= 0.3 && v < 0.5; }), backgroundColor: "#FCD53F", color: "#000" },
    { comparator: "less-than" as const, value: 0.3, backgroundColor: "#F8312F", color: "#000" },
  ];
}

function LoadingState() {
  return (
    <Flex justifyContent="center" padding={32}>
      <ProgressCircle />
    </Flex>
  );
}

function DTIWrapper({ buildPrompt }: { buildPrompt: () => { text: string; contextData: string } }) {
  const { panel } = useDTIntelligence(buildPrompt);
  return <>{panel}</>;
}

export const TrafficAnalyzer = () => {
  const [selectedHosts, setSelectedHosts] = useState<string[]>([]);
  const [selectedHostGroups, setSelectedHostGroups] = useState<string[]>([]);
  const [trafficChangePercent, setTrafficChangePercent] = useState<number>(0);
  const [topN, setTopN] = useState<number>(DEFAULT_TOP_N);
  const [timeframeDays, setTimeframeDays] = useState<number>(7);
  const [provisionGoal, setProvisionGoal] = useState<number>(DEFAULT_PROVISION_GOAL);
  const [trafficMetric, setTrafficMetric] = useState<string>(DEFAULT_TRAFFIC_METRIC);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [tempTopN, setTempTopN] = useState<number>(DEFAULT_TOP_N);
  const [tempProvisionGoal, setTempProvisionGoal] = useState<number>(DEFAULT_PROVISION_GOAL);
  const [netProvisionGoal, setNetProvisionGoal] = useState<number>(DEFAULT_NET_PROVISION_GOAL);
  const [tempNetProvisionGoal, setTempNetProvisionGoal] = useState<number>(DEFAULT_NET_PROVISION_GOAL);
  const [tempTrafficMetric, setTempTrafficMetric] = useState<string>(DEFAULT_TRAFFIC_METRIC);
  const [tabConfig, setTabConfig] = useState<TabConfig[]>(DEFAULT_TAB_CONFIG);
  const [tempTabConfig, setTempTabConfig] = useState<TabConfig[]>(DEFAULT_TAB_CONFIG);
  const [cpuColSizing, setCpuColSizing] = useState<Record<string, number>>({});
  const [memColSizing, setMemColSizing] = useState<Record<string, number>>({});
  const [netColSizing, setNetColSizing] = useState<Record<string, number>>({});

  // What-If Scenarios state
  const [scenarios, setScenarios] = useState<Scenario[]>([
    { id: 1, name: "Low", trafficPercent: 50 },
    { id: 2, name: "Expected", trafficPercent: 100 },
    { id: 3, name: "Peak", trafficPercent: 200 },
  ]);
  const [newScenarioName, setNewScenarioName] = useState("");
  const [newScenarioPercent, setNewScenarioPercent] = useState<number>(100);

  // Alert Rules state
  const [alertRules, setAlertRules] = useState<AlertRule[]>([]);
  const [newAlertMetric, setNewAlertMetric] = useState("Forecast CPU High");
  const [newAlertComparator, setNewAlertComparator] = useState(">");
  const [newAlertThreshold, setNewAlertThreshold] = useState<number>(90);

  // Baselines state
  const [baselines, setBaselines] = useState<Baseline[]>([]);
  const [baselineName, setBaselineName] = useState("");

  // AI Insights state
  const [aiOpen, setAiOpen] = useState(false);
  const [dtOpen, setDtOpen] = useState(false);
  const [dtIntelligenceEnabled, setDtIntelligenceEnabled] = useState(() => {
    try { return localStorage.getItem("tafi-dt-intelligence-enabled") === "true"; } catch { return false; }
  });
  const [activeTabIndex, setActiveTabIndex] = useState(0);
  const visibleTabIds = useMemo(() => tabConfig.filter(tc => tc.visible).map(tc => tc.id), [tabConfig]);
  const activeTabKey = visibleTabIds[activeTabIndex] ?? "";

  // Fetch host group list
  const hostGroupList = useDql({ query: hostGroupListQuery() });
  const hostGroupOptions: string[] = useMemo(() => {
    if (!hostGroupList.data?.records) return [];
    const rec = hostGroupList.data.records[0];
    if (!rec) return [];
    const arr = rec["distinctGroupNames"];
    return Array.isArray(arr) ? arr.filter((g): g is string => typeof g === "string") : [];
  }, [hostGroupList.data]);

  // Fetch host list - filtered by host group if selected
  const hostList = useDql({ query: selectedHostGroups.length > 0 ? hostsForGroupQuery(selectedHostGroups) : hostListQuery() });
  const hostOptions: string[] = useMemo(() => {
    if (!hostList.data?.records) return [];
    const rec = hostList.data.records[0];
    if (!rec) return [];
    const arr = rec["distinctHostNames"];
    return Array.isArray(arr) ? arr.filter((h): h is string => typeof h === "string") : [];
  }, [hostList.data]);

  const hostScope = useMemo(() => resolveHostScope(selectedHostGroups, selectedHosts, hostOptions, hostList.isSuccess),
    [selectedHostGroups, selectedHosts, hostOptions, hostList.isSuccess]);
  const activeHosts = hostScope.hosts;
  const hostScopeReady = hostScope.ready;

  // Single metrics query (replaces separate CPU/Memory/Disk queries)
  const metricsResult = useDql({ query: metricsQuery(activeHosts, timeframeDays, trafficMetric) }, { enabled: hostScopeReady });

  // Table queries with per-host PCC
  const cpuByHost = useDql({ query: cpuByHostQuery(activeHosts, topN, timeframeDays, trafficMetric) }, { enabled: hostScopeReady });
  const memByHost = useDql({ query: memoryByHostQuery(activeHosts, topN, timeframeDays, trafficMetric) }, { enabled: hostScopeReady });
  const netByHost = useDql({ query: networkByHostQuery(activeHosts, topN, timeframeDays, trafficMetric) }, { enabled: hostScopeReady });

  // Analytics query
  const analyticsResult = useDql({ query: analyticsQuery(activeHosts, timeframeDays, trafficMetric) }, { enabled: hostScopeReady });

  const isLoading = metricsResult.isLoading;

  // Parse the metrics array
  const metrics: MetricsData | null = useMemo(() => parseMetrics(metricsResult.data?.records), [metricsResult.data]);

  // Derived observed values
  const cpu = useMemo(() => metrics ? { low: metrics.cpuLow, avg: metrics.cpuMedian, high: metrics.cpuHigh, change: metrics.cpuChange } : { low: 0, avg: 0, high: 0, change: 0 }, [metrics]);
  const memory = useMemo(() => metrics ? { low: metrics.memLow, avg: metrics.memMedian, high: metrics.memHigh, change: metrics.memChange } : { low: 0, avg: 0, high: 0, change: 0 }, [metrics]);
  const net = useMemo(() => metrics ? { low: metrics.netLow, avg: metrics.netMedian, high: metrics.netHigh, change: metrics.netChange } : { low: 0, avg: 0, high: 0, change: 0 }, [metrics]);
  const traffic = useMemo(() => metrics ? { median: metrics.trafficMedian, low: metrics.trafficLow, high: metrics.trafficHigh, change: metrics.trafficChange } : { median: 0, low: 0, high: 0, change: 0 }, [metrics]);

  const cpuPCC = metrics?.cpuPCC ?? 0;
  const memPCC = metrics?.memPCC ?? 0;
  const netPCC = metrics?.netPCC ?? 0;

  // Parse analytics data
  const analytics: AnalyticsData | null = useMemo(() => parseAnalytics(analyticsResult.data?.records), [analyticsResult.data]);

  // Derived analytics: R², CV, Elasticity
  const analyticsExtras = useMemo(() => {
    if (!analytics || !metrics) return null;
    const safeDiv = (a: number, b: number) => b !== 0 ? a / b : 0;
    return {
      cpu: {
        rSquared: analytics.cpu.pcc * analytics.cpu.pcc,
        cv: safeDiv(analytics.cpu.stdDev, analytics.cpu.mean),
        elasticity: safeDiv(metrics.cpuChange, metrics.trafficChange),
      },
      mem: {
        rSquared: analytics.mem.pcc * analytics.mem.pcc,
        cv: safeDiv(analytics.mem.stdDev, analytics.mem.mean),
        elasticity: safeDiv(metrics.memChange, metrics.trafficChange),
      },
      net: {
        rSquared: analytics.net.pcc * analytics.net.pcc,
        cv: safeDiv(analytics.net.stdDev, analytics.net.mean),
        elasticity: safeDiv(metrics.netChange, metrics.trafficChange),
      },
      traffic: {
        cv: safeDiv(analytics.traffic.stdDev, analytics.traffic.mean),
      },
    };
  }, [analytics, metrics]);

  // Forecasted values (with PCC)
  const cpuForecast = useMemo(() => forecast(cpu, trafficChangePercent, traffic.change, cpuPCC), [cpu, trafficChangePercent, traffic.change, cpuPCC]);
  const memForecast = useMemo(() => forecast(memory, trafficChangePercent, traffic.change, memPCC), [memory, trafficChangePercent, traffic.change, memPCC]);
  const netForecast = useMemo(() => forecast(net, trafficChangePercent, traffic.change, netPCC), [net, trafficChangePercent, traffic.change, netPCC]);

  // Provisioning (PCC-weighted)
  const cpuProvisioning = provisionGoal - cpuForecast.high * cpuPCC;
  const memProvisioning = provisionGoal - memForecast.high * memPCC;
  const netProvisioning = netProvisionGoal - netForecast.high * netPCC;
  // Net I/O provisioning as % of provision goal (for display, consistent with CPU/Memory)
  const netProvisioningPct = netProvisionGoal > 0 ? (Math.round(netProvisioning / netProvisionGoal * 100) || 0) : 0;
  // Net I/O forecast as % of provision goal (for gauge display); clamp to 0 so gauge never shows -0%
  const netFcGaugePct = netProvisionGoal > 0 ? Math.min(100, Math.max(0, Math.round(netForecast.high * netPCC / netProvisionGoal * 100))) : 0;



  // Bar chart data
  const cpuBarData = useMemo(() => [
    { category: "Observed Low", value: round(cpu.low), color: "#134FC9" },
    { category: "Observed Average", value: round(cpu.avg), color: "#134FC9" },
    { category: "Observed High", value: round(cpu.high), color: "#134FC9" },
    { category: "Forecast Low", value: round(cpuForecast.low), color: getResourceColor(cpuForecast.low) },
    { category: "Forecast Average", value: round(cpuForecast.avg), color: getResourceColor(cpuForecast.avg) },
    { category: "Forecast High", value: round(cpuForecast.high), color: getResourceColor(cpuForecast.high) },
  ], [cpu, cpuForecast]);

  const memBarData = useMemo(() => [
    { category: "Observed Low", value: round(memory.low), color: "#134FC9" },
    { category: "Observed Average", value: round(memory.avg), color: "#134FC9" },
    { category: "Observed High", value: round(memory.high), color: "#134FC9" },
    { category: "Forecast Low", value: round(memForecast.low), color: getResourceColor(memForecast.low) },
    { category: "Forecast Average", value: round(memForecast.avg), color: getResourceColor(memForecast.avg) },
    { category: "Forecast High", value: round(memForecast.high), color: getResourceColor(memForecast.high) },
  ], [memory, memForecast]);

  const netBarData = useMemo(() => [
    { category: "Observed Low", value: round(net.low), color: "#134FC9" },
    { category: "Observed Average", value: round(net.avg), color: "#134FC9" },
    { category: "Observed High", value: round(net.high), color: "#134FC9" },
    { category: "Forecast Low", value: round(netForecast.low), color: "#00D26A" },
    { category: "Forecast Average", value: round(netForecast.avg), color: "#00D26A" },
    { category: "Forecast High", value: round(netForecast.high), color: "#00D26A" },
  ], [net, netForecast]);

  // Table data with PCC-based forecasted columns
  const cpuTableData = useMemo(() => {
    if (!cpuByHost.data?.records || !metrics) return [];
    return cpuByHost.data.records.map((r) => {
      const pcc = num(r["Pearson Correlation Coefficient"]);
      const obs = { low: num(r["Observed CPU Low"]), avg: num(r["Observed CPU Avg"]), high: num(r["Observed CPU High"]), change: num(r["cpuUsage.PercentChange"]) };
      const fc = forecastForHost(obs, trafficChangePercent, traffic.change, pcc);
      return { "Host Name": r["Host Name"] as string, "PCC": round(pcc), "Observed CPU Low": round(obs.low), "Observed CPU Avg": round(obs.avg), "Observed CPU High": round(obs.high), "Forecast CPU Low": round(fc.low), "Forecast CPU Avg": round(fc.avg), "Forecast CPU High": round(fc.high), Provisioning: round(provisionGoal - fc.high) };
    });
  }, [cpuByHost.data, trafficChangePercent, traffic.change, metrics, provisionGoal]);

  const memTableData = useMemo(() => {
    if (!memByHost.data?.records || !metrics) return [];
    return memByHost.data.records.map((r) => {
      const pcc = num(r["Pearson Correlation Coefficient"]);
      const obs = { low: num(r["Observed MEM Low"]), avg: num(r["Observed MEM Avg"]), high: num(r["Observed MEM High"]), change: num(r["memUsage.PercentChange"]) };
      const fc = forecastForHost(obs, trafficChangePercent, traffic.change, pcc);
      return { "Host Name": r["Host Name"] as string, "PCC": round(pcc), "Observed MEM Low": round(obs.low), "Observed MEM Avg": round(obs.avg), "Observed MEM High": round(obs.high), "Forecast MEM Low": round(fc.low), "Forecast MEM Avg": round(fc.avg), "Forecast MEM High": round(fc.high), Provisioning: round(provisionGoal - fc.high) };
    });
  }, [memByHost.data, trafficChangePercent, traffic.change, metrics, provisionGoal]);

  const netTableData = useMemo(() => {
    if (!netByHost.data?.records || !metrics) return [];
    return netByHost.data.records.map((r) => {
      const pcc = num(r["Pearson Correlation Coefficient"]);
      const obs = { low: num(r["Observed Net I/O Low"]), avg: num(r["Observed Net I/O Avg"]), high: num(r["Observed Net I/O High"]), change: num(r["netBytes.PercentChange"]) };
      const fc = forecastForHost(obs, trafficChangePercent, traffic.change, pcc);
      return { "Host Name": r["Host Name"] as string, "PCC": round(pcc), "Observed Net I/O Low": round(obs.low), "Observed Net I/O Avg": round(obs.avg), "Observed Net I/O High": round(obs.high), "Forecast Net I/O Low": round(fc.low), "Forecast Net I/O Avg": round(fc.avg), "Forecast Net I/O High": round(fc.high), Provisioning: netProvisionGoal > 0 ? Math.round((netProvisionGoal - fc.high) / netProvisionGoal * 100) : 0 };
    });
  }, [netByHost.data, trafficChangePercent, traffic.change, metrics, netProvisionGoal]);

  const handleSaveSettings = () => {
    setTopN(tempTopN);
    setProvisionGoal(tempProvisionGoal);
    setNetProvisionGoal(tempNetProvisionGoal > 0 ? tempNetProvisionGoal : DEFAULT_NET_PROVISION_GOAL);
    setTrafficMetric(tempTrafficMetric.trim() || DEFAULT_TRAFFIC_METRIC);
    setTabConfig(tempTabConfig);
    setSettingsOpen(false);
  };

  // ═══════════════════════ NEW FEATURES — Computed Data ═══════════════════════

  // --- Saturation Countdown (linear regression → days to provision goal) ---
  const saturationData = useMemo(() => {
    if (!cpuTableData.length) return [];
    const cpuMap = new Map(cpuTableData.map((r) => [r["Host Name"], r]));
    const memMap = new Map(memTableData.map((r) => [r["Host Name"], r]));
    const netMap = new Map(netTableData.map((r) => [r["Host Name"], r]));
    const hosts = Array.from(new Set([...cpuMap.keys(), ...memMap.keys(), ...netMap.keys()]));
    return hosts.map((h) => {
      const c = cpuMap.get(h);
      const m = memMap.get(h);
      const d = netMap.get(h);
      const cpuCurrent = c ? c["Observed CPU High"] : 0;
      const cpuFc = c ? c["Forecast CPU High"] : 0;
      const memCurrent = m ? m["Observed MEM High"] : 0;
      const memFc = m ? m["Forecast MEM High"] : 0;
      const netCurrent = d ? d["Observed Net I/O High"] : 0;
      const netFc = d ? d["Forecast Net I/O High"] : 0;
      const daysToSat = (current: number, fc: number, goal = provisionGoal) => {
        if (fc <= current || fc <= 0) return Infinity;
        const ratePerDay = (fc - current) / (timeframeDays || 7);
        const gap = goal - current;
        return ratePerDay > 0 && gap > 0 ? Math.round(gap / ratePerDay) : Infinity;
      };
      const cpuDays = daysToSat(cpuCurrent, cpuFc);
      const memDays = daysToSat(memCurrent, memFc);
      const netDays = daysToSat(netCurrent, netFc, netProvisionGoal);
      const minDays = Math.min(cpuDays, memDays, netDays);
      return {
        "Host Name": h,
        "CPU Current (%)": cpuCurrent,
        "CPU Days to Saturation": cpuDays === Infinity ? "—" : cpuDays,
        "MEM Current (%)": memCurrent,
        "MEM Days to Saturation": memDays === Infinity ? "—" : memDays,
        "Net I/O Current (%)": netCurrent,
        "Net I/O Days to Saturation": netDays === Infinity ? "—" : netDays,
        "Earliest Saturation": minDays === Infinity ? "—" : `${minDays}d`,
        _minDays: minDays,
      };
    }).sort((a, b) => (a._minDays === Infinity ? 999999 : a._minDays) - (b._minDays === Infinity ? 999999 : b._minDays));
  }, [cpuTableData, memTableData, netTableData, provisionGoal, netProvisionGoal, timeframeDays]);

  // --- What-If Scenarios ---
  const scenarioResults = useMemo(() => {
    if (!metrics) return [];
    return scenarios.map((s) => {
      const cf = forecast(cpu, s.trafficPercent, traffic.change, cpuPCC);
      const mf = forecast(memory, s.trafficPercent, traffic.change, memPCC);
      const nf = forecast(net, s.trafficPercent, traffic.change, netPCC);
      return {
        Scenario: s.name,
        "Traffic %": s.trafficPercent,
        "CPU High": round(cf.high),
        "CPU Prov.": round(provisionGoal - cf.high * cpuPCC),
        "MEM High": round(mf.high),
        "MEM Prov.": round(provisionGoal - mf.high * memPCC),
        "Net I/O High": round(nf.high),
        "Net I/O Prov.": netProvisionGoal > 0 ? Math.round((netProvisionGoal - nf.high * netPCC) / netProvisionGoal * 100) : 0,
      };
    });
  }, [scenarios, metrics, cpu, memory, net, traffic.change, cpuPCC, memPCC, netPCC, provisionGoal, netProvisionGoal]);

  const addScenario = useCallback(() => {
    if (!newScenarioName.trim()) return;
    setScenarios((prev) => [...prev, { id: Date.now(), name: newScenarioName.trim(), trafficPercent: newScenarioPercent }]);
    setNewScenarioName("");
  }, [newScenarioName, newScenarioPercent]);

  // --- Right-Sizing Recommendations ---
  const rightSizingData = useMemo(() => {
    if (!cpuTableData.length) return [];
    const cpuMap = new Map(cpuTableData.map((r) => [r["Host Name"], r]));
    const memMap = new Map(memTableData.map((r) => [r["Host Name"], r]));
    const hosts = Array.from(cpuMap.keys());
    return hosts.map((h) => {
      const c = cpuMap.get(h)!;
      const m = memMap.get(h);
      const cpuFcHigh = c["Forecast CPU High"];
      const memFcHigh = m ? m["Forecast MEM High"] : 0;
      const cpuHeadroom = provisionGoal - cpuFcHigh;
      const memHeadroom = provisionGoal - (memFcHigh);
      let status = "Optimal";
      let statusColor = GREEN;
      if (cpuHeadroom < 0 || memHeadroom < 0) { status = "Under-Provisioned"; statusColor = RED; }
      else if (cpuHeadroom > 40 && memHeadroom > 40) { status = "Over-Provisioned"; statusColor = YELLOW; }
      return {
        "Host Name": h,
        "CPU Forecast High": round(cpuFcHigh),
        "CPU Headroom": round(cpuHeadroom),
        "MEM Forecast High": round(memFcHigh),
        "MEM Headroom": round(memHeadroom),
        Status: status,
        _statusColor: statusColor,
      };
    }).sort((a, b) => a["CPU Headroom"] - b["CPU Headroom"]);
  }, [cpuTableData, memTableData, provisionGoal]);

  // --- Host Group Heatmap ---
  const heatmapData: HoneycombTileNumericData[] = useMemo(() => {
    if (!cpuTableData.length) return [];
    return cpuTableData.map((r) => ({
      name: r["Host Name"],
      value: round(r["Forecast CPU High"]),
    }));
  }, [cpuTableData]);

  // --- Correlation Matrix (cross-resource) ---
  const correlationMatrix = useMemo(() => {
    if (!analytics) return null;
    const cpuMem = computePCC(analytics.cpuArr, analytics.memArr);
    const cpuNet = computePCC(analytics.cpuArr, analytics.netArr);
    const memNet = computePCC(analytics.memArr, analytics.netArr);
    return {
      trafficCpu: analytics.cpu.pcc,
      trafficMem: analytics.mem.pcc,
      trafficNet: analytics.net.pcc,
      cpuMem,
      cpuNet,
      memNet,
    };
  }, [analytics]);

  // --- Trend Decomposition (simple moving average decomposition) ---
  const trendData = useMemo(() => {
    if (!analytics) return null;
    const windowSize = 12;// 1 hour window at 5min intervals
    const movingAvg = (arr: number[]) => {
      const result: number[] = [];
      for (let i = 0; i < arr.length; i++) {
        const start = Math.max(0, i - Math.floor(windowSize / 2));
        const end = Math.min(arr.length, i + Math.ceil(windowSize / 2));
        const slice = arr.slice(start, end);
        result.push(slice.reduce((a, b) => a + b, 0) / slice.length);
      }
      return result;
    };
    const decompose = (arr: number[]) => {
      const trend = movingAvg(arr);
      const residual = arr.map((v, i) => v - trend[i]);
      const trendSlope = arr.length > 1 ? (trend[trend.length - 1] - trend[0]) / arr.length : 0;
      const residualStd = Math.sqrt(residual.reduce((s, v) => s + v * v, 0) / residual.length);
      return { trendSlope: round(trendSlope * 100), residualStd: round(residualStd), trendStart: round(trend[0]), trendEnd: round(trend[trend.length - 1]) };
    };
    return {
      cpu: decompose(analytics.cpuArr),
      mem: decompose(analytics.memArr),
      net: decompose(analytics.netArr),
      traffic: decompose(analytics.trafficArr),
    };
  }, [analytics]);

  // --- Alert Rules ---
  const addAlertRule = useCallback(() => {
    setAlertRules((prev) => [...prev, { id: Date.now(), metric: newAlertMetric, comparator: newAlertComparator, threshold: newAlertThreshold }]);
  }, [newAlertMetric, newAlertComparator, newAlertThreshold]);

  const alertViolations = useMemo(() => {
    if (!alertRules.length || !cpuTableData.length) return [];
    const violations: { rule: string; host: string; actual: number }[] = [];
    const allHosts = cpuTableData.map((r) => r["Host Name"]);
    const cpuMap = new Map(cpuTableData.map((r) => [r["Host Name"], r]));
    const memMap = new Map(memTableData.map((r) => [r["Host Name"], r]));
    const netMap = new Map(netTableData.map((r) => [r["Host Name"], r]));
    for (const rule of alertRules) {
      for (const host of allHosts) {
        const c = cpuMap.get(host);
        const m = memMap.get(host);
        const d = netMap.get(host);
        let value = 0;
        if (rule.metric === "Forecast CPU High") value = c ? c["Forecast CPU High"] : 0;
        else if (rule.metric === "Forecast MEM High") value = m ? m["Forecast MEM High"] : 0;
        else if (rule.metric === "Forecast Net I/O High") value = d ? d["Forecast Net I/O High"] : 0;
        else if (rule.metric === "Observed CPU High") value = c ? c["Observed CPU High"] : 0;
        else if (rule.metric === "Observed MEM High") value = m ? m["Observed MEM High"] : 0;
        let triggered = false;
        if (rule.comparator === ">" && value > rule.threshold) triggered = true;
        else if (rule.comparator === ">=" && value >= rule.threshold) triggered = true;
        else if (rule.comparator === "<" && value < rule.threshold) triggered = true;
        if (triggered) violations.push({ rule: `${rule.metric} ${rule.comparator} ${rule.threshold}%`, host, actual: round(value) });
      }
    }
    return violations;
  }, [alertRules, cpuTableData, memTableData, netTableData]);

  // --- Baselines ---
  const saveBaseline = useCallback(() => {
    if (!metrics || !baselineName.trim()) return;
    setBaselines((prev) => [...prev, {
      id: Date.now(), name: baselineName.trim(), timestamp: new Date().toLocaleString(),
      cpuHigh: round(cpu.high), memHigh: round(memory.high), netHigh: round(net.high),
      cpuPCC: round(cpuPCC), memPCC: round(memPCC), netPCC: round(netPCC),
    }]);
    setBaselineName("");
  }, [baselineName, metrics, cpu.high, memory.high, net.high, cpuPCC, memPCC, netPCC]);

  // --- Analytics Exec Summaries ---
  const execSummaries = useMemo(() => {
    if (!analytics || !analyticsExtras || !metrics) return null;
    const pccDesc = (pcc: number, name: string) => {
      if (pcc >= 0.7) return `${name} is strongly driven by traffic — when traffic increases, ${name.toLowerCase()} increases proportionally.`;
      if (pcc >= 0.5) return `${name} has a meaningful relationship with traffic. Traffic is one of the main factors driving ${name.toLowerCase()}.`;
      if (pcc >= 0.3) return `${name} has a moderate link to traffic. Other factors beyond traffic are also influencing ${name.toLowerCase()}.`;
      return `${name} shows little connection to traffic. It is likely driven by factors other than traffic volume.`;
    };
    const r2Desc = (r2: number, name: string) => {
      const pct = Math.round(r2 * 100);
      if (r2 >= 0.5) return `Traffic explains ${pct}% of ${name.toLowerCase()} variability — it is the dominant factor.`;
      if (r2 >= 0.25) return `Traffic explains ${pct}% of ${name.toLowerCase()} variability — a noticeable but not dominant factor.`;
      return `Traffic only explains ${pct}% of ${name.toLowerCase()} variability — other factors are more important.`;
    };
    const elastDesc = (e: number, name: string) => {
      if (Math.abs(e) > 2) return `${name} is highly sensitive — it changes ${round(Math.abs(e))}x faster than traffic. This is a potential bottleneck that needs attention.`;
      if (Math.abs(e) > 1) return `${name} is amplifying traffic changes — a ${round(Math.abs(e))}x multiplier. Worth monitoring closely during traffic spikes.`;
      if (Math.abs(e) > 0.5) return `${name} grows at roughly the same rate as traffic — this is normal and manageable.`;
      return `${name} is relatively insensitive to traffic changes — it stays stable even when traffic fluctuates.`;
    };
    const lagDesc = (pcc0: number, pcc15: number, pcc30: number, pcc1h: number, name: string) => {
      const max = Math.max(pcc0, pcc15, pcc30, pcc1h);
      if (max === pcc0) return `${name} responds to traffic changes immediately — no significant delay.`;
      if (max === pcc15) return `${name} reacts to traffic changes with a ~15 minute delay. Plan capacity actions accordingly.`;
      if (max === pcc30) return `${name} has a ~30 minute lag behind traffic. Impact from traffic spikes won't show for about half an hour.`;
      return `${name} has a ~1 hour lag behind traffic. There's a significant delay before traffic changes impact ${name.toLowerCase()}.`;
    };
    const distDesc = (stat: typeof analytics.cpu, cv: number, name: string) => {
      const parts: string[] = [];
      if (cv > 0.3) parts.push(`${name} usage is highly variable (volatile)`);
      else parts.push(`${name} usage is relatively stable`);
      if (Math.abs(stat.skew) > 1) parts.push(`with frequent extreme spikes`);
      else if (Math.abs(stat.skew) > 0.5) parts.push(`with occasional spikes above average`);
      if (stat.p99 >= 90) parts.push(`. ⚠️ The top 1% of readings hit ${round(stat.p99)}% — dangerously close to full capacity`);
      else if (stat.p95 >= 80) parts.push(`. The top 5% of readings reach ${round(stat.p95)}% — approaching the warning zone`);
      return parts.join("") + ".";
    };
    return {
      correlation: {
        cpu: pccDesc(analytics.cpu.pcc, "CPU"),
        mem: pccDesc(analytics.mem.pcc, "Memory"),
        net: pccDesc(analytics.net.pcc, "Network I/O"),
      },
      rSquared: {
        cpu: r2Desc(analyticsExtras.cpu.rSquared, "CPU"),
        mem: r2Desc(analyticsExtras.mem.rSquared, "Memory"),
        net: r2Desc(analyticsExtras.net.rSquared, "Network I/O"),
      },
      elasticity: {
        cpu: elastDesc(analyticsExtras.cpu.elasticity, "CPU"),
        mem: elastDesc(analyticsExtras.mem.elasticity, "Memory"),
        net: elastDesc(analyticsExtras.net.elasticity, "Network I/O"),
      },
      lag: {
        cpu: lagDesc(analytics.cpu.pcc, analytics.cpu.lagPCC15m, analytics.cpu.lagPCC30m, analytics.cpu.lagPCC1h, "CPU"),
        mem: lagDesc(analytics.mem.pcc, analytics.mem.lagPCC15m, analytics.mem.lagPCC30m, analytics.mem.lagPCC1h, "Memory"),
        net: lagDesc(analytics.net.pcc, analytics.net.lagPCC15m, analytics.net.lagPCC30m, analytics.net.lagPCC1h, "Network I/O"),
      },
      distribution: {
        traffic: distDesc(analytics.traffic as any, analyticsExtras.traffic.cv, "Traffic"),
        cpu: distDesc(analytics.cpu, analyticsExtras.cpu.cv, "CPU"),
        mem: distDesc(analytics.mem, analyticsExtras.mem.cv, "Memory"),
        net: distDesc(analytics.net, analyticsExtras.net.cv, "Network I/O"),
      },
    };
  }, [analytics, analyticsExtras, metrics]);

  // ── AI data: computed only for the active open tab ──
  const aiData = useMemo((): AIInsightsData | null => {
    if (!aiOpen || !activeTabKey) return null;
    switch (activeTabKey) {
      case "overview":
        return analyzeOverview({ cpuFcHigh: cpuForecast.high, memFcHigh: memForecast.high, netFcHigh: netForecast.high, cpuProv: cpuProvisioning, memProv: memProvisioning, netProv: netProvisioning, cpuPCC, memPCC, netPCC, provGoal: provisionGoal, trafficPct: trafficChangePercent, cpuChange: cpu.change, memChange: memory.change, netChange: net.change });
      case "forecast-breakdown":
        return analyzeForecastBreakdown({ cpuObsHigh: cpu.high, cpuFcHigh: cpuForecast.high, cpuFcPct: cpuForecast.percentChange, memObsHigh: memory.high, memFcHigh: memForecast.high, memFcPct: memForecast.percentChange, netObsHigh: net.high, netFcHigh: netForecast.high, netFcPct: netForecast.percentChange });
      case "metrics-observed":
        return analyzeMetricsObserved({ cpuLow: cpu.low, cpuAvg: cpu.avg, cpuHigh: cpu.high, cpuChange: cpu.change, memLow: memory.low, memAvg: memory.avg, memHigh: memory.high, memChange: memory.change, netLow: net.low, netAvg: net.avg, netHigh: net.high, netChange: net.change, trafficChange: traffic.change });
      case "metrics-forecast":
        return analyzeMetricsForecast({ cpuFcLow: cpuForecast.low, cpuFcAvg: cpuForecast.avg, cpuFcHigh: cpuForecast.high, cpuFcPct: cpuForecast.percentChange, memFcLow: memForecast.low, memFcAvg: memForecast.avg, memFcHigh: memForecast.high, memFcPct: memForecast.percentChange, netFcLow: netForecast.low, netFcAvg: netForecast.avg, netFcHigh: netForecast.high, netFcPct: netForecast.percentChange, trafficPct: trafficChangePercent });
      case "top-cpu":
        return analyzeTopHosts({ resource: "CPU", tableData: cpuTableData as any[], fcHighKey: "Forecast CPU High", obsHighKey: "Observed CPU High" });
      case "top-memory":
        return analyzeTopHosts({ resource: "Memory", tableData: memTableData as any[], fcHighKey: "Forecast MEM High", obsHighKey: "Observed MEM High" });
      case "top-disk":
        return analyzeTopHosts({ resource: "Network I/O", tableData: netTableData as any[], fcHighKey: "Forecast Net I/O High", obsHighKey: "Observed Net I/O High" });
      case "analytics": {
        if (!analytics || !analyticsExtras) return null;
        const lagBest = (pcc0: number, pcc15: number, pcc30: number, pcc1h: number) => { const m = Math.max(pcc0, pcc15, pcc30, pcc1h); return m === pcc0 ? "0m" : m === pcc15 ? "15m" : m === pcc30 ? "30m" : "1h"; };
        return analyzeAnalytics({ cpuPCC: analytics.cpu.pcc, memPCC: analytics.mem.pcc, netPCC: analytics.net.pcc, cpuR2: analyticsExtras.cpu.rSquared, memR2: analyticsExtras.mem.rSquared, netR2: analyticsExtras.net.rSquared, cpuElast: analyticsExtras.cpu.elasticity, memElast: analyticsExtras.mem.elasticity, netElast: analyticsExtras.net.elasticity, cpuLagBest: lagBest(analytics.cpu.pcc, analytics.cpu.lagPCC15m, analytics.cpu.lagPCC30m, analytics.cpu.lagPCC1h), memLagBest: lagBest(analytics.mem.pcc, analytics.mem.lagPCC15m, analytics.mem.lagPCC30m, analytics.mem.lagPCC1h), netLagBest: lagBest(analytics.net.pcc, analytics.net.lagPCC15m, analytics.net.lagPCC30m, analytics.net.lagPCC1h), cpuCV: analyticsExtras.cpu.cv, memCV: analyticsExtras.mem.cv, netCV: analyticsExtras.net.cv, cpuP99: analytics.cpu.p99, memP99: analytics.mem.p99, netP99: analytics.net.p99 });
      }
      case "saturation": {
        const numericDays = saturationData.map(r => r._minDays === Infinity ? Infinity : (r._minDays as number));
        const atRisk = numericDays.filter(d => d !== Infinity && d <= 30).length;
        const warning = numericDays.filter(d => d !== Infinity && d > 30 && d <= 90).length;
        const healthy = saturationData.filter(r => r._minDays === Infinity || (r._minDays as number) > 90).length;
        const earliest = numericDays.filter(d => d !== Infinity).reduce((min, d) => d < min ? d : min, Infinity);
        return analyzeSaturation({ atRisk, warning, healthy, total: saturationData.length, earliestDays: earliest, provGoal: provisionGoal });
      }
      case "what-if":
        return analyzeWhatIf({ scenarios: scenarioResults.map(s => ({ name: s.Scenario, trafficPct: s["Traffic %"], cpuHigh: s["CPU High"], memHigh: s["MEM High"], netHigh: s["Net I/O High"], cpuProv: s["CPU Prov."], memProv: s["MEM Prov."], netProv: s["Net I/O Prov."] })) });
      case "right-sizing": {
        const under = rightSizingData.filter(r => r.Status === "Under-Provisioned").length;
        const over = rightSizingData.filter(r => r.Status === "Over-Provisioned").length;
        const optimal = rightSizingData.filter(r => r.Status === "Optimal").length;
        return analyzeRightSizing({ under, over, optimal, lowCorr: activeHosts.length - rightSizingData.length, total: activeHosts.length, provGoal: provisionGoal });
      }
      case "host-heatmap": {
        const crit = heatmapData.filter(h => (h.value as number) >= 90).length;
        const warn = heatmapData.filter(h => (h.value as number) >= 80 && (h.value as number) < 90).length;
        const healthy = heatmapData.filter(h => (h.value as number) < 80).length;
        return analyzeHeatmap({ critCount: crit, warnCount: warn, healthyCount: healthy, total: heatmapData.length });
      }
      case "correlation-matrix":
        return correlationMatrix ? analyzeCorrelationMatrix(correlationMatrix) : null;
      case "trend-analysis":
        return trendData ? analyzeTrend({ cpuSlope: trendData.cpu.trendSlope, cpuVol: trendData.cpu.residualStd, cpuStart: trendData.cpu.trendStart, cpuEnd: trendData.cpu.trendEnd, memSlope: trendData.mem.trendSlope, memVol: trendData.mem.residualStd, memStart: trendData.mem.trendStart, memEnd: trendData.mem.trendEnd, netSlope: trendData.net.trendSlope, netVol: trendData.net.residualStd, netStart: trendData.net.trendStart, netEnd: trendData.net.trendEnd, trafficSlope: trendData.traffic.trendSlope, trafficVol: trendData.traffic.residualStd }) : null;
      case "capacity-report": {
        const under = rightSizingData.filter(r => r.Status === "Under-Provisioned").length;
        const over = rightSizingData.filter(r => r.Status === "Over-Provisioned").length;
        const optimal = rightSizingData.filter(r => r.Status === "Optimal").length;
        const atRisk30 = saturationData.filter(r => r._minDays !== Infinity && (r._minDays as number) <= 30).length;
        const warning90 = saturationData.filter(r => r._minDays !== Infinity && (r._minDays as number) > 30 && (r._minDays as number) <= 90).length;
        return analyzeCapacityReport({ cpuObsHigh: cpu.high, cpuFcHigh: cpuForecast.high, cpuProv: cpuProvisioning, cpuPCC, memObsHigh: memory.high, memFcHigh: memForecast.high, memProv: memProvisioning, memPCC, netObsHigh: net.high, netFcHigh: netForecast.high, netProv: netProvisioning, netPCC, under, over, optimal, atRisk30, warning90, alertViolations: alertViolations.length, trafficPct: trafficChangePercent, provGoal: provisionGoal, hostsAnalyzed: activeHosts.length });
      }
      case "baselines":
        return analyzeBaselines({ baselines: baselines.map(b => ({ name: b.name, cpuHigh: b.cpuHigh, memHigh: b.memHigh, netHigh: b.netHigh })), cpuNow: cpu.high, memNow: memory.high, netNow: net.high });
      case "alert-rules": {
        const violationHosts = [...new Set(alertViolations.map(v => v.host))];
        const affectedResources = [...new Set(alertRules.map(r => r.metric.replace("Forecast ", "").replace("Observed ", "").replace(" High", "")))];
        return analyzeAlertRules({ ruleCount: alertRules.length, violationCount: alertViolations.length, violationHosts, affectedResources });
      }
      default: return null;
    }
  }, [aiOpen, activeTabKey, cpuForecast, memForecast, netForecast, cpuProvisioning, memProvisioning, netProvisioning, cpuPCC, memPCC, netPCC, provisionGoal, trafficChangePercent, cpu, memory, net, traffic, cpuTableData, memTableData, netTableData, analytics, analyticsExtras, saturationData, scenarioResults, rightSizingData, heatmapData, correlationMatrix, trendData, baselines, alertRules, alertViolations, activeHosts.length]);

  const aiPanel = aiOpen && aiData ? <AIInsightsPanel key={activeTabKey} data={aiData} onClose={() => setAiOpen(false)} /> : null;

  const cpuColumns = useMemo(() => [
    { id: "hostName", header: "Host Name", accessor: "Host Name" },
    { id: "pcc", header: "PCC", accessor: "PCC", columnType: "number" as const, thresholds: pccThresholds("PCC") },
    { id: "obsLow", header: "Observed CPU Low", accessor: "Observed CPU Low", columnType: "number" as const, thresholds: resourceThresholds("Observed CPU Low") },
    { id: "obsAvg", header: "Observed CPU Avg", accessor: "Observed CPU Avg", columnType: "number" as const, thresholds: resourceThresholds("Observed CPU Avg") },
    { id: "obsHigh", header: "Observed CPU High", accessor: "Observed CPU High", columnType: "number" as const, thresholds: resourceThresholds("Observed CPU High") },
    { id: "fcLow", header: "Forecast CPU Low", accessor: "Forecast CPU Low", columnType: "number" as const, thresholds: resourceThresholds("Forecast CPU Low") },
    { id: "fcAvg", header: "Forecast CPU Avg", accessor: "Forecast CPU Avg", columnType: "number" as const, thresholds: resourceThresholds("Forecast CPU Avg") },
    { id: "fcHigh", header: "Forecast CPU High", accessor: "Forecast CPU High", columnType: "number" as const, thresholds: resourceThresholds("Forecast CPU High") },
    { id: "prov", header: "Provisioning", accessor: "Provisioning", columnType: "number" as const, thresholds: PROVISIONING_THRESHOLDS },
  ], []);

  const memColumns = useMemo(() => [
    { id: "hostName", header: "Host Name", accessor: "Host Name" },
    { id: "pcc", header: "PCC", accessor: "PCC", columnType: "number" as const, thresholds: pccThresholds("PCC") },
    { id: "obsLow", header: "Observed MEM Low", accessor: "Observed MEM Low", columnType: "number" as const, thresholds: resourceThresholds("Observed MEM Low") },
    { id: "obsAvg", header: "Observed MEM Avg", accessor: "Observed MEM Avg", columnType: "number" as const, thresholds: resourceThresholds("Observed MEM Avg") },
    { id: "obsHigh", header: "Observed MEM High", accessor: "Observed MEM High", columnType: "number" as const, thresholds: resourceThresholds("Observed MEM High") },
    { id: "fcLow", header: "Forecast MEM Low", accessor: "Forecast MEM Low", columnType: "number" as const, thresholds: resourceThresholds("Forecast MEM Low") },
    { id: "fcAvg", header: "Forecast MEM Avg", accessor: "Forecast MEM Avg", columnType: "number" as const, thresholds: resourceThresholds("Forecast MEM Avg") },
    { id: "fcHigh", header: "Forecast MEM High", accessor: "Forecast MEM High", columnType: "number" as const, thresholds: resourceThresholds("Forecast MEM High") },
    { id: "prov", header: "Provisioning", accessor: "Provisioning", columnType: "number" as const, thresholds: PROVISIONING_THRESHOLDS },
  ], []);

  const netColumns = useMemo(() => [
    { id: "hostName", header: "Host Name", accessor: "Host Name" },
    { id: "pcc", header: "PCC", accessor: "PCC", columnType: "number" as const, thresholds: pccThresholds("PCC") },
    { id: "obsLow", header: "Observed Net I/O Low", accessor: "Observed Net I/O Low", columnType: "number" as const, thresholds: resourceThresholds("Observed Net I/O Low") },
    { id: "obsAvg", header: "Observed Net I/O Avg", accessor: "Observed Net I/O Avg", columnType: "number" as const, thresholds: resourceThresholds("Observed Net I/O Avg") },
    { id: "obsHigh", header: "Observed Net I/O High", accessor: "Observed Net I/O High", columnType: "number" as const, thresholds: resourceThresholds("Observed Net I/O High") },
    { id: "fcLow", header: "Forecast Net I/O Low", accessor: "Forecast Net I/O Low", columnType: "number" as const, thresholds: resourceThresholds("Forecast Net I/O Low") },
    { id: "fcAvg", header: "Forecast Net I/O Avg", accessor: "Forecast Net I/O Avg", columnType: "number" as const, thresholds: resourceThresholds("Forecast Net I/O Avg") },
    { id: "fcHigh", header: "Forecast Net I/O High", accessor: "Forecast Net I/O High", columnType: "number" as const, thresholds: resourceThresholds("Forecast Net I/O High") },
    { id: "prov", header: "Provisioning", accessor: "Provisioning", columnType: "number" as const, thresholds: PROVISIONING_THRESHOLDS },
  ], []);

  const buildDTPrompt = useCallback((): { text: string; contextData: string } => {
    const pct = (v: number | null | undefined) => v != null ? v.toFixed(1) + "%" : "N/A";
    const num = (v: number | null | undefined) => v != null ? v.toLocaleString() : "N/A";
    const dec = (v: number | null | undefined, d = 1) => v != null ? v.toFixed(d) : "N/A";

    const baseCtx = `App: Dynatrace Traffic Analyzer for Infrastructure\nHosts monitored: ${num(activeHosts.length)}\nTimeframe: ${timeframeDays}d\nTraffic scenario: ${trafficChangePercent >= 0 ? "+" : ""}${trafficChangePercent}%\n`;

    switch (activeTabKey) {
      case "overview":
        return {
          text: `Analyze current infrastructure capacity health. Summarize CPU, memory, and network I/O utilization vs forecasts, identify the highest-risk resource, and give the top 3 actions to prevent saturation. Respond in JSON with summary, insights, recommendations.`,
          contextData: baseCtx + `\nCPU: avg ${pct(cpu.avg)}, high ${pct(cpu.high)}, forecast ${pct(cpuForecast.avg)}\nMemory: avg ${pct(memory.avg)}, high ${pct(memory.high)}, forecast ${pct(memForecast.avg)}\nNetwork I/O: avg ${pct(net.avg)}, high ${pct(net.high)}, forecast ${pct(netForecast.avg)}\nTraffic correlation — CPU PCC: ${dec(cpuPCC, 3)}, Mem PCC: ${dec(memPCC, 3)}, Net I/O PCC: ${dec(netPCC, 3)}`,
        };
      case "forecast-breakdown":
        return {
          text: `Analyze capacity forecast breakdown across all resources. For each resource (CPU, memory, network I/O), assess whether the forecast is within safe headroom given the ${trafficChangePercent >= 0 ? "+" : ""}${trafficChangePercent}% traffic scenario. Identify which resource will hit capacity first and when. Respond in JSON.`,
          contextData: baseCtx + `\nCPU: observed avg ${pct(cpu.avg)} / high ${pct(cpu.high)}, forecast avg ${pct(cpuForecast.avg)} / high ${pct(cpuForecast.high)}, change ${dec(cpuForecast.percentChange)}%\nMemory: observed avg ${pct(memory.avg)} / high ${pct(memory.high)}, forecast avg ${pct(memForecast.avg)} / high ${pct(memForecast.high)}, change ${dec(memForecast.percentChange)}%\nNetwork I/O: observed avg ${pct(net.avg)} / high ${pct(net.high)}, forecast avg ${pct(netForecast.avg)} / high ${pct(netForecast.high)}, change ${dec(netForecast.percentChange)}%`,
        };
      case "metrics-observed":
        return {
          text: `Analyze observed infrastructure metrics. Assess whether current CPU, memory, and network I/O utilization levels indicate immediate risk, and identify any resource already under pressure. Respond in JSON.`,
          contextData: baseCtx + `\nObserved Metrics:\n  CPU: low ${pct(cpu.low)}, avg ${pct(cpu.avg)}, high ${pct(cpu.high)}, change ${dec(cpu.change)}%\n  Memory: low ${pct(memory.low)}, avg ${pct(memory.avg)}, high ${pct(memory.high)}, change ${dec(memory.change)}%\n  Network I/O: low ${pct(net.low)}, avg ${pct(net.avg)}, high ${pct(net.high)}, change ${dec(net.change)}%\n  Traffic: low ${dec(traffic.low)}, median ${dec(traffic.median)}, high ${dec(traffic.high)}, change ${dec(traffic.change)}%`,
        };
      case "metrics-forecast":
        return {
          text: `Analyze forecast infrastructure metrics for the ${trafficChangePercent >= 0 ? "+" : ""}${trafficChangePercent}% traffic scenario. For each resource, determine if forecast headroom is adequate and what provisioning decisions need to be made. Respond in JSON.`,
          contextData: baseCtx + `\nForecast Metrics:\n  CPU: avg ${pct(cpuForecast.avg)}, high ${pct(cpuForecast.high)}, change ${dec(cpuForecast.percentChange)}%\n  Memory: avg ${pct(memForecast.avg)}, high ${pct(memForecast.high)}, change ${dec(memForecast.percentChange)}%\n  Network I/O: avg ${pct(netForecast.avg)}, high ${pct(netForecast.high)}, change ${dec(netForecast.percentChange)}%\n  Traffic PCC — CPU: ${dec(cpuPCC, 3)}, Mem: ${dec(memPCC, 3)}, Net I/O: ${dec(netPCC, 3)}`,
        };
      case "top-cpu":
        return {
          text: `Analyze the top CPU-impacted hosts. Identify which hosts are driving the highest CPU load, whether it's correlated with traffic, and what remediation actions (right-sizing, process optimization, load balancing) would have the most impact. Respond in JSON.`,
          contextData: baseCtx + `\nCPU Overview: avg ${pct(cpu.avg)}, high ${pct(cpu.high)}, PCC with traffic: ${dec(cpuPCC, 3)}\nForecast CPU: avg ${pct(cpuForecast.avg)}, high ${pct(cpuForecast.high)}\nTotal hosts: ${num(activeHosts.length)}`,
        };
      case "top-memory":
        return {
          text: `Analyze the top memory-impacted hosts. Identify hosts with the highest memory pressure, whether memory growth is correlated with traffic, and whether right-sizing or application-level fixes are more appropriate. Respond in JSON.`,
          contextData: baseCtx + `\nMemory Overview: avg ${pct(memory.avg)}, high ${pct(memory.high)}, PCC with traffic: ${dec(memPCC, 3)}\nForecast Memory: avg ${pct(memForecast.avg)}, high ${pct(memForecast.high)}\nTotal hosts: ${num(activeHosts.length)}`,
        };
      case "top-disk":
        return {
          text: `Analyze the top network I/O-impacted hosts. Identify hosts with the highest network throughput, whether network usage is correlated with traffic, and what actions (bandwidth scaling, traffic shaping, offloading) would have the most impact. Respond in JSON.`,
          contextData: baseCtx + `\nNetwork I/O Overview: avg ${pct(net.avg)}, high ${pct(net.high)}, PCC with traffic: ${dec(netPCC, 3)}\nForecast Network I/O: avg ${pct(netForecast.avg)}, high ${pct(netForecast.high)}\nTotal hosts: ${num(activeHosts.length)}`,
        };
      case "analytics":
        return {
          text: `Analyze infrastructure analytics including correlation coefficients, statistical variance, and elasticity. Determine which resources are most tightly coupled to traffic growth, which show unpredictable variance, and what the analytics imply for capacity planning. Respond in JSON.`,
          contextData: baseCtx + `\nPearson Correlation Coefficients (traffic vs resource):\n  CPU PCC: ${dec(cpuPCC, 3)}\n  Memory PCC: ${dec(memPCC, 3)}\n  Net I/O PCC: ${dec(netPCC, 3)}\nAnalytics extras: ${analyticsExtras ? JSON.stringify({ cpu: { rSquared: analyticsExtras.cpu.rSquared, elasticity: analyticsExtras.cpu.elasticity, cv: analyticsExtras.cpu.cv }, mem: { rSquared: analyticsExtras.mem.rSquared, elasticity: analyticsExtras.mem.elasticity, cv: analyticsExtras.mem.cv }, net: { rSquared: analyticsExtras.net.rSquared, elasticity: analyticsExtras.net.elasticity, cv: analyticsExtras.net.cv } }) : "N/A"}`,
        };
      case "saturation":
        return {
          text: `Analyze host saturation countdown data. Identify which hosts will hit resource saturation soonest, what the projected timeline is, and what interventions are needed before saturation occurs. Respond in JSON.`,
          contextData: baseCtx + `\nSaturation Countdown: ${saturationData.length} hosts tracked\nCPU current high: ${pct(cpu.high)}, forecast high: ${pct(cpuForecast.high)}\nMemory current high: ${pct(memory.high)}, forecast high: ${pct(memForecast.high)}\nNetwork I/O current high: ${pct(net.high)}, forecast high: ${pct(netForecast.high)}`,
        };
      case "what-if":
        return {
          text: `Analyze what-if capacity scenarios. For the modeled traffic change of ${trafficChangePercent >= 0 ? "+" : ""}${trafficChangePercent}%, determine which scenario outcome is most likely, which resources become the bottleneck under stress, and what the safe maximum traffic growth is before requiring infrastructure investment. Respond in JSON.`,
          contextData: baseCtx + `\nWhat-If Scenarios computed: ${scenarioResults.length}\nCurrent baseline — CPU: ${pct(cpu.avg)} avg / ${pct(cpu.high)} high, Memory: ${pct(memory.avg)} avg / ${pct(memory.high)} high\nForecast at +${trafficChangePercent}% — CPU: ${pct(cpuForecast.avg)}, Memory: ${pct(memForecast.avg)}, Network I/O: ${pct(netForecast.avg)}\nPCC: CPU ${dec(cpuPCC, 3)}, Mem ${dec(memPCC, 3)}, Net I/O ${dec(netPCC, 3)}`,
        };
      case "right-sizing":
        return {
          text: `Analyze right-sizing recommendations for infrastructure hosts. Identify over-provisioned hosts (candidates for downsizing), under-provisioned hosts (at risk), and the estimated cost savings from right-sizing the fleet. Respond in JSON.`,
          contextData: baseCtx + `\nRight-Sizing Fleet: ${rightSizingData.length} hosts evaluated\nCPU fleet avg: ${pct(cpu.avg)}, Memory fleet avg: ${pct(memory.avg)}\nForecast CPU: ${pct(cpuForecast.avg)}, Forecast Memory: ${pct(memForecast.avg)}`,
        };
      case "host-heatmap":
        return {
          text: `Analyze the host heatmap for infrastructure capacity distribution. Identify clusters of high-utilization hosts, geographic or group concentration of capacity risk, and whether load is evenly distributed. Respond in JSON.`,
          contextData: baseCtx + `\nHeatmap hosts: ${heatmapData.length}\nCPU distribution: avg ${pct(cpu.avg)}, high ${pct(cpu.high)}\nMemory distribution: avg ${pct(memory.avg)}, high ${pct(memory.high)}\nHost groups selected: ${selectedHostGroups.join(", ") || "all"}`,
        };
      case "correlation-matrix":
        return {
          text: `Analyze the cross-resource correlation matrix for infrastructure. Identify which resource pairs are most strongly correlated (CPU/memory, memory/network I/O, etc.), what that implies about workload behavior, and whether a single bottleneck is likely to cascade across resources. Respond in JSON.`,
          contextData: baseCtx + `\nCorrelation Matrix:\n${correlationMatrix ? JSON.stringify(correlationMatrix, null, 2) : "N/A"}\nPCC by resource: CPU ${dec(cpuPCC, 3)}, Mem ${dec(memPCC, 3)}, Net I/O ${dec(netPCC, 3)}`,
        };
      case "trend-analysis":
        return {
          text: `Analyze infrastructure resource trends over the ${timeframeDays}-day period. For each resource (CPU, memory, network I/O), characterize the trend direction, slope, and volatility. Identify which resources are trending toward risk and what the inflection point timeline is. Respond in JSON.`,
          contextData: baseCtx + `\nTrend Data:\n${trendData ? JSON.stringify(trendData, null, 2) : "N/A"}\nObserved: CPU avg ${pct(cpu.avg)}, Mem avg ${pct(memory.avg)}, Net I/O avg ${pct(net.avg)}\nForecast: CPU ${pct(cpuForecast.avg)}, Mem ${pct(memForecast.avg)}, Net I/O ${pct(netForecast.avg)}`,
        };
      case "capacity-report":
        return {
          text: `Generate a capacity planning report for infrastructure. Summarize the overall capacity health, forecast remaining headroom, and provide a 30/60/90-day capacity outlook with specific infrastructure investment recommendations. Respond in JSON.`,
          contextData: baseCtx + `\nCapacity Summary:\n  CPU: avg ${pct(cpu.avg)}, high ${pct(cpu.high)}, forecast ${pct(cpuForecast.avg)} (+${dec(cpuForecast.percentChange)}%)\n  Memory: avg ${pct(memory.avg)}, high ${pct(memory.high)}, forecast ${pct(memForecast.avg)} (+${dec(memForecast.percentChange)}%)\n  Network I/O: avg ${pct(net.avg)}, high ${pct(net.high)}, forecast ${pct(netForecast.avg)} (+${dec(netForecast.percentChange)}%)\n  Hosts: ${num(activeHosts.length)} | Timeframe: ${timeframeDays}d | Scenario: ${trafficChangePercent >= 0 ? "+" : ""}${trafficChangePercent}%`,
        };
      case "baselines":
        return {
          text: `Analyze infrastructure baselines. Compare current metrics against saved baselines to identify drift, regression, or improvement. Determine if current performance is within acceptable baseline bounds or if anomalies need investigation. Respond in JSON.`,
          contextData: baseCtx + `\nBaselines saved: ${baselines.length}\nCurrent: CPU avg ${pct(cpu.avg)}, Mem avg ${pct(memory.avg)}, Net I/O avg ${pct(net.avg)}\nForecast: CPU ${pct(cpuForecast.avg)}, Mem ${pct(memForecast.avg)}, Net I/O ${pct(netForecast.avg)}`,
        };
      case "alert-rules":
        return {
          text: `Analyze infrastructure alert rules and current violations. Identify which alert thresholds are being breached, whether the alert configuration is appropriate for current capacity levels, and recommend threshold adjustments or new rules to catch emerging risks. Respond in JSON.`,
          contextData: baseCtx + `\nAlert rules defined: ${alertRules.length}\nAlert violations: ${alertViolations.length}\nCurrent: CPU high ${pct(cpu.high)}, Mem high ${pct(memory.high)}, Net I/O high ${pct(net.high)}`,
        };
      default:
        return {
          text: `Analyze infrastructure capacity and traffic patterns. Provide an executive summary of resource utilization, forecast risks, and top recommendations. Respond in JSON.`,
          contextData: baseCtx + `\nCPU: avg ${pct(cpu.avg)}, high ${pct(cpu.high)}\nMemory: avg ${pct(memory.avg)}, high ${pct(memory.high)}\nNetwork I/O: avg ${pct(net.avg)}, high ${pct(net.high)}`,
        };
    }
  }, [activeTabKey, trafficChangePercent, cpu, memory, net, traffic, cpuPCC, memPCC, netPCC, cpuForecast, memForecast, netForecast, timeframeDays, activeHosts, selectedHostGroups, analyticsExtras, saturationData, scenarioResults, rightSizingData, heatmapData, correlationMatrix, trendData, baselines, alertRules, alertViolations]);

  return (
    <DTIntelligenceContext.Provider value={{ open: dtOpen, close: () => setDtOpen(false), activeTabKey: activeTabKey }}>
    <Flex flexDirection="column" gap={0}>
      {/* Filters - sticky at top */}
      <div style={{ position: "sticky", top: 0, zIndex: 10, background: "linear-gradient(180deg, rgba(20, 22, 38, 0.97) 0%, rgba(26, 26, 46, 0.95) 100%)", backdropFilter: "blur(12px)", padding: "12px 20px 10px 20px", borderBottom: "1px solid rgba(99, 130, 191, 0.15)", boxShadow: "0 4px 20px rgba(0, 0, 0, 0.3)" }}>
        <Flex flexDirection="column" gap={4} style={{ width: "100%" }}>
          <Strong style={{ textAlign: "center", letterSpacing: 0.5 }}>Traffic Percentage: {trafficChangePercent}%</Strong>
        <input
          type="range"
          min={0}
          max={TRAFFIC_CHANGE_OPTIONS.length - 1}
          value={TRAFFIC_CHANGE_OPTIONS.indexOf(trafficChangePercent)}
          onChange={(e) => setTrafficChangePercent(TRAFFIC_CHANGE_OPTIONS[Number(e.target.value)])}
          style={{ width: "100%", cursor: "pointer" }}
        />
        <div style={{ position: "relative", width: "100%", height: 16 }}>
          {TRAFFIC_CHANGE_OPTIONS.map((v, i) => (
            <span key={v} style={{ position: "absolute", left: `${(i / (TRAFFIC_CHANGE_OPTIONS.length - 1)) * 100}%`, transform: "translateX(-50%)", fontSize: 10, color: v === trafficChangePercent ? "#4589ff" : "#aaa", fontWeight: v === trafficChangePercent ? 700 : 400, whiteSpace: "nowrap" }}>{v}</span>
          ))}
        </div>
        </Flex>
        <Flex gap={16} alignItems="flex-end" flexWrap="wrap" style={{ paddingTop: 8 }}>
        <Flex flexDirection="column" gap={4} style={{ width: 400, minWidth: 0, maxWidth: 400, flex: "0 0 400px" }}>
          <Strong>Host Group</Strong>
          <div style={{ maxWidth: 400, overflow: "hidden" }}>
            <Select<string, true>
              multiple
              value={selectedHostGroups}
              onChange={(val) => { setSelectedHostGroups(val ?? []); setSelectedHosts([]); }}
            >
              <Select.Filter />
              <Select.Content>
                {hostGroupOptions.map((g) => (
                  <Select.Option key={g} value={g}>{g}</Select.Option>
                ))}
              </Select.Content>
            </Select>
          </div>
        </Flex>
        <Flex flexDirection="column" gap={4} style={{ width: 600, minWidth: 0, maxWidth: 600, flex: "0 0 600px" }}>
          <Strong>Host</Strong>
          <div style={{ maxWidth: 600, overflow: "hidden" }}>
            <Select<string, true>
              multiple
              value={selectedHosts}
              onChange={(val) => setSelectedHosts(val ?? [])}
            >
              <Select.Filter />
              <Select.Content>
                {hostOptions.map((h) => (
                  <Select.Option key={h} value={h}>{h}</Select.Option>
                ))}
              </Select.Content>
            </Select>
          </div>
        </Flex>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "flex-end" }}>
          {dtIntelligenceEnabled && (
            <DTIntelligenceButton open={dtOpen} onToggle={() => setDtOpen(v => !v)} />
          )}
          <button className={`tafi-ai-btn${aiOpen ? " active" : ""}`} onClick={() => setAiOpen(v => !v)} style={{ alignSelf: "flex-end" }}>
            <SparkleIcon />AI Insights
          </button>
          <Flex flexDirection="column" gap={4} style={{ minWidth: 140 }}>
            <Strong>Timeframe</Strong>
            <Select
              value={timeframeDays}
              onChange={(val) => { if (val != null) setTimeframeDays(val as number); }}
            >
              <Select.Content>
                {TIMEFRAME_OPTIONS.map((opt) => (
                  <Select.Option key={opt.value} value={opt.value}>{opt.label}</Select.Option>
                ))}
              </Select.Content>
            </Select>
          </Flex>
          <Button variant="default" onClick={() => setHelpOpen(true)}>
            <Button.Prefix><HelpIcon /></Button.Prefix>
          </Button>
          <Button variant="default" onClick={() => { setTempTopN(topN); setTempProvisionGoal(provisionGoal); setTempNetProvisionGoal(netProvisionGoal); setTempTrafficMetric(trafficMetric); setTempTabConfig([...tabConfig]); setSettingsOpen(true); }}>
            <Button.Prefix><SettingIcon /></Button.Prefix>
          </Button>
        </div>
        </Flex>
      </div>

      <Flex flexDirection="column" padding={16} gap={16}>
      {hostGroupList.isError && <div role="alert">Could not load host groups: {hostGroupList.error.message}</div>}
      {hostList.isError && <div role="alert">Could not load hosts: {hostList.error.message}. {hostScopeReady ? "Metrics are not filtered by host." : "Analysis is paused until the host selection is available."}</div>}
      {hostList.isSuccess && hostOptions.length === 0 && <div role="status">No Smartscape hosts were found{selectedHostGroups.length ? " in the selected host groups" : ""}. {hostScopeReady ? "Metrics are not filtered by host." : "Analysis is paused; choose another host group."}</div>}
      {!hostScopeReady && !hostList.isError && !hostList.isSuccess && <div role="status">Loading the selected host scope…</div>}
      {!hostScopeReady && hostList.isSuccess && hostOptions.length > 0 && <div role="status">The selected host is no longer available. Update the host selection to continue.</div>}
      {hostScopeReady && metricsResult.isError && <div role="alert">Could not load metrics for the selected hosts: {metricsResult.error.message}</div>}
      {hostScopeReady && [cpuByHost, memByHost, netByHost].filter(result => result.isError).map((result, index) =>
        result.isError && <div role="alert" key={index}>Could not load a host analysis: {result.error.message}</div>)}
      {dtIntelligenceEnabled && hostScopeReady && <DTIWrapper buildPrompt={buildDTPrompt} />}

      {/* Help Modal */}
      <Modal
        title={
          <Flex alignItems="center" justifyContent="space-between" style={{ flex: 1, paddingRight: 8 }}>
            <span>Traffic Analyzer — Help &amp; Formulas</span>
            <button
              onClick={() => window.open("https://github.com/TechShady/traffic-analyzer-for-infra/raw/main/USER_GUIDE.md", "_blank")}
              style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 12px", borderRadius: 6, border: "1px solid rgba(69,137,255,0.35)", background: "rgba(69,137,255,0.1)", color: "#7ab4ff", fontSize: 12, fontWeight: 600, cursor: "pointer", marginRight: 8 }}
            >
              📄 User Guide
            </button>
          </Flex>
        }
        show={helpOpen}
        onDismiss={() => setHelpOpen(false)}
        size="large"
      >
        <div style={{ padding: 16, maxHeight: "70vh", overflowY: "auto", fontSize: 13, lineHeight: 1.6 }}>

          <h3 style={{ marginTop: 0 }}>What's New</h3>
          <div style={{ marginBottom: 16, padding: "10px 14px", background: "rgba(69,137,255,0.08)", borderRadius: 8, borderLeft: "3px solid rgba(255,131,43,0.7)" }}>
            <p style={{ fontSize: 12, opacity: 0.5, marginBottom: 4, margin: "0 0 4px" }}>October 10, 2026</p>
            <p style={{ margin: "0 0 6px" }}><strong>AI Features — AI Assist &amp; Dynatrace Intelligence (Tab-Aware)</strong></p>
            <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
              <li><strong>New AI FEATURES section in Settings</strong>: Two independent toggle cards let you enable AI Assist and Dynatrace Intelligence. Both default to OFF.</li>
              <li><strong>AI Assist</strong>: Rule-based, deterministic analysis computed locally from live Dynatrace data. No external API calls, zero latency. When enabled, the ✦ AI Assist button appears in each tab header.</li>
              <li><strong>Dynatrace Intelligence</strong>: Generative analysis via Davis CoPilot. Requires the <code>davis-copilot:conversations:execute</code> scope. Adds 2–5 s latency. The panel now re-fires automatically whenever you switch tabs — all 17 tabs have their own tailored prompt so the analysis always matches what you are viewing.</li>
            </ul>
          </div>

          <h3>Overview</h3>
          <p>
            The Traffic Analyzer for Infrastructure correlates <strong>network traffic</strong> (measured via <code>{trafficMetric}</code>, configurable in Settings) with <strong>CPU</strong>, <strong>Memory</strong>, and <strong>Network I/O</strong> resource usage to forecast how infrastructure will respond to future traffic changes. Use the <strong>Traffic Percentage slider</strong> to simulate a traffic increase (e.g., +50%) and see how each resource is projected to respond.
          </p>

          <h3>Filters</h3>
          <ul>
            <li><strong>Traffic Percentage Slider</strong> — Simulates a traffic increase/decrease. All forecast values update dynamically.</li>
            <li><strong>Host Group</strong> — Filter hosts by host group. Hosts and groups require Smartscape read access. Query errors are shown, and analysis pauses if a selected group cannot be resolved. Tables show the host ID when its name is unavailable.</li>
            <li><strong>Host</strong> — Select specific hosts to analyze. If none selected, all hosts (or hosts in the selected group) are included.</li>
            <li><strong>Timeframe</strong> — Analysis window (1–365 days). All metrics and tables use this time range.</li>
            <li><strong>Settings (⚙)</strong> — Configure Provisioning Goal (default {DEFAULT_PROVISION_GOAL}%), Top N (max entities per table), and Traffic Metric (the Dynatrace metric used as the traffic proxy, default <code>{DEFAULT_TRAFFIC_METRIC}</code>).</li>
          </ul>

          <h3>Key Concepts</h3>

          <h4>Observed Metrics</h4>
          <p>For each resource, the timeseries data is split at the median to compute:</p>
          <ul>
            <li><strong>Median (Average)</strong> = mean of all data points</li>
            <li><strong>Low Average</strong> = mean of data points below the median</li>
            <li><strong>High Average</strong> = mean of data points above the median</li>
            <li><strong>% Change</strong> = <code>100 × (HighAvg − LowAvg) / LowAvg</code></li>
          </ul>

          <h4>Pearson Correlation Coefficient (PCC)</h4>
          <p>Measures the linear relationship between Traffic and each resource (−1 to +1):</p>
          <p style={{ fontFamily: "monospace", background: "var(--dt-colors-background-surface-default)", padding: 8, borderRadius: 4 }}>
            PCC = (n·ΣXY − ΣX·ΣY) / √[(n·ΣX² − (ΣX)²) × (n·ΣY² − (ΣY)²)]
          </p>
          <p>Where X = resource values, Y = traffic values, n = number of data points.</p>
          <ul>
            <li><span style={{ color: "#00D26A" }}>■</span> PCC ≥ 0.5 — Strong correlation (green)</li>
            <li><span style={{ color: "#FCD53F" }}>■</span> 0.3 ≤ PCC &lt; 0.5 — Moderate correlation (yellow)</li>
            <li><span style={{ color: "#F8312F" }}>■</span> PCC &lt; 0.3 — Weak correlation (red)</li>
          </ul>

          <h4>Forecast Formula</h4>
          <p>Forecasts project resource usage at a given traffic increase, weighted by PCC:</p>
          <p style={{ fontFamily: "monospace", background: "var(--dt-colors-background-surface-default)", padding: 8, borderRadius: 4 }}>
            Ratio = Resource % Change / Traffic % Change<br/>
            Factor = 1 + (Traffic Slider % × PCC × Ratio) / 100<br/>
            Forecast Value = Observed Value × Factor
          </p>
          <p>The PCC weighting ensures resources with low traffic correlation are not over-projected.</p>

          <h4>Forecast % Change</h4>
          <p style={{ fontFamily: "monospace", background: "var(--dt-colors-background-surface-default)", padding: 8, borderRadius: 4 }}>
            Forecast % Change = 100 × (ForecastHigh − ObservedHigh) / ObservedHigh × PCC
          </p>

          <h4>Provisioning</h4>
          <p>How much headroom remains before the resource hits the {provisionGoal}% capacity goal (configurable in Settings):</p>
          <p style={{ fontFamily: "monospace", background: "var(--dt-colors-background-surface-default)", padding: 8, borderRadius: 4 }}>
            Provisioning = {provisionGoal}% − (Forecast High × PCC)
          </p>
          <ul>
            <li><span style={{ color: "#00D26A" }}>■</span> Provisioning ≥ 0 — Capacity available (green)</li>
            <li><span style={{ color: "#F8312F" }}>■</span> Provisioning &lt; 0 — Over capacity (red)</li>
          </ul>

          <h3>Tab Descriptions</h3>

          <h4>Overview</h4>
          <p><strong>Forecast High</strong> — Gauge charts showing forecasted high resource usage with provisioning headroom. <strong>Observed Traffic Analysis</strong> — Shows how observed traffic changes cascade to CPU, Memory, and Network I/O (weighted by PCC).</p>

          <h4>Forecast Breakdown</h4>
          <p>Horizontal bar charts comparing observed (blue) vs. forecasted (green) values for each resource. Threshold bands: green (0–80%), yellow (80–90%), red (90–100%).</p>

          <h4>Metrics — Observed / Forecast</h4>
          <p>Single-value tiles for all raw metrics: Low, Average, High, and % Change for Traffic, CPU, Memory, and Network I/O.</p>

          <h4>Top Impacted Entities (CPU / Memory / Network I/O)</h4>
          <p>Per-host tables sorted by PCC showing the most traffic-correlated hosts. Each row includes observed values, PCC, forecasted values, and provisioning headroom. Column colors use the same threshold rules.</p>

          <h4>Capacity Report</h4>
          <p>A one-page executive summary of infrastructure capacity posture. Use the <strong>Print to PDF</strong> button to save or share the report — only the report content is printed, not the full page.</p>

          <h3>Analytics Tab — Statistical Metrics</h3>

          <h4>R² (R-Squared)</h4>
          <p>The proportion of resource variance explained by traffic:</p>
          <p style={{ fontFamily: "monospace", background: "var(--dt-colors-background-surface-default)", padding: 8, borderRadius: 4 }}>
            R² = PCC²
          </p>
          <p>Example: PCC = 0.7 → R² = 0.49, meaning traffic explains 49% of the resource's variation.</p>

          <h4>Elasticity</h4>
          <p>How sensitive a resource is to traffic changes:</p>
          <p style={{ fontFamily: "monospace", background: "var(--dt-colors-background-surface-default)", padding: 8, borderRadius: 4 }}>
            Elasticity = Resource % Change / Traffic % Change
          </p>
          <ul>
            <li><span style={{ color: "#F8312F" }}>■</span> |Elasticity| &gt; 1 — Resource scales faster than traffic (bottleneck risk)</li>
            <li><span style={{ color: "#00D26A" }}>■</span> |Elasticity| ≤ 1 — Resource scales at or below traffic rate</li>
          </ul>

          <h4>Lag Correlation</h4>
          <p>PCC computed at time offsets (0, +15min, +30min, +1h) to detect delayed traffic impact. If lag PCC &gt; instant PCC, the resource responds to traffic with a delay.</p>
          <p style={{ fontFamily: "monospace", background: "var(--dt-colors-background-surface-default)", padding: 8, borderRadius: 4 }}>
            Lag PCC(offset) = PCC( resource[0..n-offset], traffic[offset..n] )
          </p>

          <h4>Percentiles (P95, P99)</h4>
          <p>The value below which 95% or 99% of data points fall. Better than averages for capacity planning because they capture peak behavior.</p>

          <h4>Standard Deviation (StdDev)</h4>
          <p>Measures the spread/volatility of values around the mean:</p>
          <p style={{ fontFamily: "monospace", background: "var(--dt-colors-background-surface-default)", padding: 8, borderRadius: 4 }}>
            σ = √[ Σ(xᵢ − μ)² / n ]
          </p>

          <h4>Coefficient of Variation (CV)</h4>
          <p>Normalized volatility — allows comparison across different scales:</p>
          <p style={{ fontFamily: "monospace", background: "var(--dt-colors-background-surface-default)", padding: 8, borderRadius: 4 }}>
            CV = StdDev / Mean
          </p>
          <ul>
            <li><span style={{ color: "#F8312F" }}>■</span> CV &gt; 0.3 — High variability (unstable, red)</li>
            <li><span style={{ color: "#00D26A" }}>■</span> CV ≤ 0.3 — Stable (green)</li>
          </ul>

          <h4>Skewness</h4>
          <p>Measures asymmetry of the distribution:</p>
          <p style={{ fontFamily: "monospace", background: "var(--dt-colors-background-surface-default)", padding: 8, borderRadius: 4 }}>
            Skew = Σ[(xᵢ − μ) / σ]³ / n
          </p>
          <ul>
            <li>Skew &gt; 0 — Right-skewed (occasional high spikes)</li>
            <li>Skew &lt; 0 — Left-skewed (occasional low dips)</li>
            <li><span style={{ color: "#F8312F" }}>■</span> |Skew| &gt; 1 — Highly skewed (red)</li>
            <li><span style={{ color: "#FCD53F" }}>■</span> 0.5 &lt; |Skew| ≤ 1 — Moderately skewed (yellow)</li>
            <li><span style={{ color: "#00D26A" }}>■</span> |Skew| ≤ 0.5 — Approximately symmetric (green)</li>
          </ul>

          <h3>Color Thresholds</h3>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #555" }}>
                <th style={{ textAlign: "left", padding: 4 }}>Metric</th>
                <th style={{ textAlign: "left", padding: 4 }}><span style={{ color: "#00D26A" }}>Green</span></th>
                <th style={{ textAlign: "left", padding: 4 }}><span style={{ color: "#FCD53F" }}>Yellow</span></th>
                <th style={{ textAlign: "left", padding: 4 }}><span style={{ color: "#F8312F" }}>Red</span></th>
              </tr>
            </thead>
            <tbody>
              <tr><td style={{ padding: 4 }}>Resource Usage</td><td style={{ padding: 4 }}>&lt; 80%</td><td style={{ padding: 4 }}>80–90%</td><td style={{ padding: 4 }}>≥ 90%</td></tr>
              <tr><td style={{ padding: 4 }}>PCC</td><td style={{ padding: 4 }}>≥ 0.5</td><td style={{ padding: 4 }}>0.3–0.5</td><td style={{ padding: 4 }}>&lt; 0.3</td></tr>
              <tr><td style={{ padding: 4 }}>% Change</td><td style={{ padding: 4 }}>≤ 0%</td><td style={{ padding: 4 }}>0–5%</td><td style={{ padding: 4 }}>≥ 5%</td></tr>
              <tr><td style={{ padding: 4 }}>Provisioning</td><td style={{ padding: 4 }}>≥ 0</td><td style={{ padding: 4 }}>—</td><td style={{ padding: 4 }}>&lt; 0</td></tr>
            </tbody>
          </table>

          <h3>AI Insights</h3>
          <p>
            Every tab has an <strong>AI Insights</strong> button (✦ AI Insights) in the top-right corner. Click it to open a rules-based analysis panel specific to that tab's data. The panel provides:
          </p>
          <ul>
            <li><strong>Summary</strong> — A one-paragraph overview of the current capacity posture for that view.</li>
            <li><strong>Insights</strong> — Color-coded findings against infrastructure best practices: <span style={{ color: "#F8312F" }}>🔴 Critical</span>, <span style={{ color: "#FCD53F" }}>⚠️ Warning</span>, <span style={{ color: "#4589FF" }}>📊 Info</span>, <span style={{ color: "#00D26A" }}>✅ Good</span>.</li>
            <li><strong>Recommendations</strong> — Actionable next steps ranked by impact: <span style={{ color: "#F87171" }}>High</span>, <span style={{ color: "#FCD53F" }}>Medium</span>, <span style={{ color: "#6EE7B7" }}>Low</span>.</li>
          </ul>
          <p>
            The analysis is computed locally in real time from the displayed data — no external API is called. It updates automatically when you change the traffic scenario or filters, and closes when you click the button again.
          </p>

          <h3>Data Sources</h3>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #555" }}>
                <th style={{ textAlign: "left", padding: 4 }}>Label</th>
                <th style={{ textAlign: "left", padding: 4 }}>Metric Key</th>
              </tr>
            </thead>
            <tbody>
              <tr><td style={{ padding: 4 }}>Traffic</td><td style={{ padding: 4 }}><code>{trafficMetric}</code></td></tr>
              <tr><td style={{ padding: 4 }}>CPU</td><td style={{ padding: 4 }}><code>dt.host.cpu.usage</code></td></tr>
              <tr><td style={{ padding: 4 }}>Memory</td><td style={{ padding: 4 }}><code>dt.host.memory.usage</code></td></tr>
              <tr><td style={{ padding: 4 }}>Network I/O</td><td style={{ padding: 4 }}><code>dt.host.net.nic.bytes_tx</code></td></tr>
            </tbody>
          </table>
        </div>
      </Modal>

      {/* Settings Modal */}
      <Modal title="Settings" show={settingsOpen} onDismiss={() => setSettingsOpen(false)} size="large"
        footer={
          <Flex justifyContent="flex-end" gap={8}>
            <Button variant="emphasized" onClick={handleSaveSettings}>Save</Button>
          </Flex>
        }
      >
        <Flex flexDirection="column" gap={16} padding={16}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0" }}>
            <span style={{ flex: 1, fontSize: 13 }}>Dynatrace Intelligence (AI analysis)</span>
            <label style={{ position: "relative", display: "inline-block", width: 44, height: 24 }}>
              <input
                type="checkbox"
                checked={dtIntelligenceEnabled}
                onChange={(e) => {
                  setDtIntelligenceEnabled(e.target.checked);
                  try { localStorage.setItem("tafi-dt-intelligence-enabled", String(e.target.checked)); } catch {}
                  if (!e.target.checked) setDtOpen(false);
                }}
                style={{ opacity: 0, width: 0, height: 0 }}
              />
              <span style={{ position: "absolute", cursor: "pointer", top: 0, left: 0, right: 0, bottom: 0, borderRadius: 24, background: dtIntelligenceEnabled ? "#7c3aed" : "rgba(255,255,255,0.15)", transition: "0.3s" }}>
                <span style={{ position: "absolute", height: 18, width: 18, left: dtIntelligenceEnabled ? 22 : 3, bottom: 3, borderRadius: "50%", background: "white", transition: "0.3s" }} />
              </span>
            </label>
          </div>
          <Flex flexDirection="column" gap={4}>
            <Strong>Provisioning Goal - CPU &amp; Memory (%)</Strong>
            <NumberInput value={tempProvisionGoal} onChange={(val) => setTempProvisionGoal(val ?? DEFAULT_PROVISION_GOAL)} min={1} max={100} />
          </Flex>
          <Flex flexDirection="column" gap={4}>
            <Strong>Provisioning Goal - Network I/O (bytes/s)</Strong>
            <div style={{ fontSize: 12, color: "#aaa" }}>Threshold in bytes/s. Default 100,000,000 = 100 MB/s (80% of 1 Gbps NIC).</div>
            <NumberInput value={tempNetProvisionGoal} onChange={(val) => setTempNetProvisionGoal(val ?? DEFAULT_NET_PROVISION_GOAL)} min={1} />
          </Flex>
          <Flex flexDirection="column" gap={4}>
            <Strong>Top N (entities per table)</Strong>
            <NumberInput value={tempTopN} onChange={(val) => setTempTopN(val ?? DEFAULT_TOP_N)} min={1} max={10000} />
          </Flex>
          <Flex flexDirection="column" gap={4}>
            <Strong>Traffic Metric</Strong>
            <input value={tempTrafficMetric} onChange={(e) => setTempTrafficMetric(e.target.value)} placeholder={DEFAULT_TRAFFIC_METRIC} style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid rgba(99,130,191,0.3)", background: "rgba(30,35,55,0.7)", color: "#d0d4e0", fontSize: 13 }} />
          </Flex>
          <Flex flexDirection="column" gap={8}>
            <Strong>Tab Order & Visibility</Strong>
            <div style={{ fontSize: 12, color: "#aaa" }}>Use arrows to reorder. Toggle visibility with the checkbox.</div>
            <div style={{ border: "1px solid rgba(99,130,191,0.25)", borderRadius: 8, overflow: "hidden" }}>
              {tempTabConfig.map((tc, idx) => {
                const def = TAB_DEFINITIONS.find((t) => t.id === tc.id);
                return (
                  <div key={tc.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 12px", borderBottom: idx < tempTabConfig.length - 1 ? "1px solid rgba(99,130,191,0.15)" : "none", background: tc.visible ? "transparent" : "rgba(50,50,70,0.4)" }}>
                    <input type="checkbox" checked={tc.visible} onChange={() => setTempTabConfig((prev) => prev.map((t) => t.id === tc.id ? { ...t, visible: !t.visible } : t))} />
                    <span style={{ flex: 1, fontSize: 13, color: tc.visible ? "#d0d4e0" : "#666" }}>{def?.title ?? tc.id}</span>
                    <button disabled={idx === 0} onClick={() => setTempTabConfig((prev) => { const arr = [...prev]; [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]]; return arr; })} style={{ background: "none", border: "none", color: idx === 0 ? "#444" : "#4589ff", cursor: idx === 0 ? "default" : "pointer", fontSize: 16 }}>▲</button>
                    <button disabled={idx === tempTabConfig.length - 1} onClick={() => setTempTabConfig((prev) => { const arr = [...prev]; [arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]]; return arr; })} style={{ background: "none", border: "none", color: idx === tempTabConfig.length - 1 ? "#444" : "#4589ff", cursor: idx === tempTabConfig.length - 1 ? "default" : "pointer", fontSize: 16 }}>▼</button>
                  </div>
                );
              })}
            </div>
          </Flex>
        </Flex>
      </Modal>

      {hostScopeReady && isLoading && <LoadingState />}

      {hostScopeReady && !metricsResult.isError && <Tabs selectedIndex={activeTabIndex} onChange={(idx) => setActiveTabIndex(idx)}>
        {tabConfig.filter((tc) => tc.visible).map((tc) => {
          switch (tc.id) {
            case "overview": return (
        <Tab key={tc.id} title="Overview">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <SectionHeader title="Forecast High" />
            <Flex gap={16} flexWrap="wrap">
              <Flex flexDirection="column" gap={8} style={{ flex: "1 1 300px", minWidth: 280 }}>
                <Heading level={6}>CPU</Heading>
                <Flex gap={8}>
                  <MetricCard label="% Change" value={cpuForecast.percentChange} unit="%" color={getChangeColor(cpuForecast.percentChange)} bordered style={{ flex: 1, maxWidth: "none", width: "auto" }} />
                  <MetricCard label="PCC" value={cpuPCC} color={getPccColor(cpuPCC)} bordered style={{ flex: 1, maxWidth: "none", width: "auto" }} />
                </Flex>
                <Flex gap={8} alignItems="stretch">
                  <div style={{ flex: 1, border: TILE_BORDER, borderRadius: 10, padding: 8, background: TILE_BG, boxShadow: TILE_SHADOW }}>
                    <GaugeChart value={round(cpuForecast.high)} max={100} unit="percent" height={180}>
                      <GaugeChart.Label>CPU</GaugeChart.Label>
                      <GaugeChart.ColorRule comparator="greater-or-equal" matchValue={0} color="#00D26A" />
                      <GaugeChart.ColorRule comparator="greater-or-equal" matchValue={80} color="#FCD53F" />
                      <GaugeChart.ColorRule comparator="greater-or-equal" matchValue={90} color="#F8312F" />
                      <GaugeChart.ThresholdIndicator value={80} showIndicator color="#FCD53F" />
                      <GaugeChart.ThresholdIndicator value={90} showIndicator color="#F8312F" />
                    </GaugeChart>
                  </div>
                  <div style={{ flex: 1, border: TILE_BORDER, borderRadius: 10, padding: 8, display: "flex", alignItems: "center", textAlign: "center", background: TILE_BG, boxShadow: TILE_SHADOW }}>
                    <div style={{ width: "100%", height: 80 }}>
                      <SingleValue data={round(cpuProvisioning)} label="CPU Provisioning" unit="%" color={getProvisioningColor(cpuProvisioning)} />
                    </div>
                  </div>
                </Flex>
              </Flex>
              <Flex flexDirection="column" gap={8} style={{ flex: "1 1 300px", minWidth: 280 }}>
                <Heading level={6}>Memory</Heading>
                <Flex gap={8}>
                  <MetricCard label="% Change" value={memForecast.percentChange} unit="%" color={getChangeColor(memForecast.percentChange)} bordered style={{ flex: 1, maxWidth: "none", width: "auto" }} />
                  <MetricCard label="PCC" value={memPCC} color={getPccColor(memPCC)} bordered style={{ flex: 1, maxWidth: "none", width: "auto" }} />
                </Flex>
                <Flex gap={8} alignItems="stretch">
                  <div style={{ flex: 1, border: TILE_BORDER, borderRadius: 10, padding: 8, background: TILE_BG, boxShadow: TILE_SHADOW }}>
                    <GaugeChart value={round(memForecast.high * memPCC)} max={100} unit="percent" height={180}>
                      <GaugeChart.Label>Memory</GaugeChart.Label>
                      <GaugeChart.ColorRule comparator="greater-or-equal" matchValue={0} color="#00D26A" />
                      <GaugeChart.ColorRule comparator="greater-or-equal" matchValue={80} color="#FCD53F" />
                      <GaugeChart.ColorRule comparator="greater-or-equal" matchValue={90} color="#F8312F" />
                      <GaugeChart.ThresholdIndicator value={80} showIndicator color="#FCD53F" />
                      <GaugeChart.ThresholdIndicator value={90} showIndicator color="#F8312F" />
                    </GaugeChart>
                  </div>
                  <div style={{ flex: 1, border: TILE_BORDER, borderRadius: 10, padding: 8, display: "flex", alignItems: "center", textAlign: "center", background: TILE_BG, boxShadow: TILE_SHADOW }}>
                    <div style={{ width: "100%", height: 80 }}>
                      <SingleValue data={round(memProvisioning)} label="Memory Provisioning" unit="%" color={getProvisioningColor(memProvisioning)} />
                    </div>
                  </div>
                </Flex>
              </Flex>
              <Flex flexDirection="column" gap={8} style={{ flex: "1 1 300px", minWidth: 280 }}>
                <Heading level={6}>Network I/O</Heading>
                <Flex gap={8}>
                  <MetricCard label="% Change" value={netForecast.percentChange} unit="%" color={getChangeColor(netForecast.percentChange)} bordered style={{ flex: 1, maxWidth: "none", width: "auto" }} />
                  <MetricCard label="PCC" value={netPCC} color={getPccColor(netPCC)} bordered style={{ flex: 1, maxWidth: "none", width: "auto" }} />
                </Flex>
                <Flex gap={8} alignItems="stretch">
                  <div style={{ flex: 1, border: TILE_BORDER, borderRadius: 10, padding: 8, background: TILE_BG, boxShadow: TILE_SHADOW }}>
                    <GaugeChart value={netFcGaugePct} max={100} unit="percent" height={180}>
                      <GaugeChart.Label>Network I/O</GaugeChart.Label>
                      <GaugeChart.ColorRule comparator="greater-or-equal" matchValue={0} color="#00D26A" />
                      <GaugeChart.ColorRule comparator="greater-or-equal" matchValue={80} color="#FCD53F" />
                      <GaugeChart.ColorRule comparator="greater-or-equal" matchValue={90} color="#F8312F" />
                      <GaugeChart.ThresholdIndicator value={80} showIndicator color="#FCD53F" />
                      <GaugeChart.ThresholdIndicator value={90} showIndicator color="#F8312F" />
                    </GaugeChart>
                  </div>
                  <div style={{ flex: 1, border: TILE_BORDER, borderRadius: 10, padding: 8, display: "flex", alignItems: "center", textAlign: "center", background: TILE_BG, boxShadow: TILE_SHADOW }}>
                    <div style={{ width: "100%", height: 80 }}>
                      <SingleValue data={netProvisioningPct} label="Net I/O Provisioning" unit="%" color={getProvisioningColor(netProvisioningPct)} />
                    </div>
                  </div>
                </Flex>
              </Flex>
            </Flex>

            <SectionHeader title="Observed Traffic Analysis" />
            <Flex gap={8} alignItems="center" style={{ width: "100%" }}>
              <MetricCard label="Traffic Change" value={traffic.change} unit="%" color={getChangeColor(traffic.change)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <ArrowRight />
              <MetricCard label="CPU Change" value={cpu.change * cpuPCC} unit="%" color={getChangeColor(cpu.change * cpuPCC)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Memory Change" value={memory.change * memPCC} unit="%" color={getChangeColor(memory.change * memPCC)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Net I/O Change" value={net.change * netPCC} unit="%" color={getChangeColor(net.change * netPCC)} bordered style={{ flex: 1, maxWidth: "none" }} />
            </Flex>
            <SectionHeader title={"\u00A0"} />
          </Flex>
        </Tab>
            ); case "forecast-breakdown": return (
        <Tab key={tc.id} title="Forecast Breakdown">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <Heading level={6}>CPU Observed (Blue) vs Forecast (Green)</Heading>
            <CategoricalBarChart data={cpuBarData} height={250} layout="horizontal">
              <CategoricalBarChart.Legend hidden />
              <CategoricalBarChart.ValueAxis label="%" max={100} />
              <CategoricalBarChart.ThresholdIndicator data={{ min: 0, max: 80 }} color="#00D26A" />
              <CategoricalBarChart.ThresholdIndicator data={{ min: 80, max: 90 }} color="#FCD53F" />
              <CategoricalBarChart.ThresholdIndicator data={{ min: 90, max: 100 }} color="#F8312F" />
            </CategoricalBarChart>

            <Heading level={6}>Memory Observed (Blue) vs Forecast (Green)</Heading>
            <CategoricalBarChart data={memBarData} height={250} layout="horizontal">
              <CategoricalBarChart.Legend hidden />
              <CategoricalBarChart.ValueAxis label="%" max={100} />
              <CategoricalBarChart.ThresholdIndicator data={{ min: 0, max: 80 }} color="#00D26A" />
              <CategoricalBarChart.ThresholdIndicator data={{ min: 80, max: 90 }} color="#FCD53F" />
              <CategoricalBarChart.ThresholdIndicator data={{ min: 90, max: 100 }} color="#F8312F" />
            </CategoricalBarChart>

            <Heading level={6}>Network I/O Observed (Blue) vs Forecast (Green)</Heading>
            <CategoricalBarChart data={netBarData} height={250} layout="horizontal">
              <CategoricalBarChart.Legend hidden />
              <CategoricalBarChart.ValueAxis label="B/s" />
            </CategoricalBarChart>
          </Flex>
        </Tab>
            ); case "metrics-observed": return (
        <Tab key={tc.id} title="Metrics - Observed">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <Heading level={6}>Traffic</Heading>
            <Flex gap={8} flexWrap="wrap">
              <MetricCard label="Low Traffic Average" value={traffic.low} color="#134FC9" bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Traffic Average" value={traffic.median} color="#134FC9" bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="High Traffic Average" value={traffic.high} color="#134FC9" bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Traffic Change" value={traffic.change} unit="%" color={getChangeColor(traffic.change)} bordered style={{ flex: 1, maxWidth: "none" }} />
            </Flex>
            <Heading level={6}>CPU</Heading>
            <Flex gap={8} flexWrap="wrap">
              <MetricCard label="CPU Low" value={cpu.low} unit="%" color={getResourceColor(cpu.low)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="CPU Avg" value={cpu.avg} unit="%" color={getResourceColor(cpu.avg)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="CPU High" value={cpu.high} unit="%" color={getResourceColor(cpu.high)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="CPU Change" value={cpu.change} unit="%" color={getChangeColor(cpu.change)} bordered style={{ flex: 1, maxWidth: "none" }} />
            </Flex>
            <Heading level={6}>Memory</Heading>
            <Flex gap={8} flexWrap="wrap">
              <MetricCard label="Memory Low" value={memory.low} unit="%" color={getResourceColor(memory.low)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Memory Avg" value={memory.avg} unit="%" color={getResourceColor(memory.avg)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Memory High" value={memory.high} unit="%" color={getResourceColor(memory.high)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Memory Change" value={memory.change} unit="%" color={getChangeColor(memory.change)} bordered style={{ flex: 1, maxWidth: "none" }} />
            </Flex>
            <Heading level={6}>Network I/O</Heading>
            <Flex gap={8} flexWrap="wrap">
              <MetricCard label="Net I/O Low" value={net.low} color={getResourceColor(net.low)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Net I/O Avg" value={net.avg} color={getResourceColor(net.avg)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Net I/O High" value={net.high} color={getResourceColor(net.high)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Net I/O Change" value={net.change} unit="%" color={getChangeColor(net.change)} bordered style={{ flex: 1, maxWidth: "none" }} />
            </Flex>
          </Flex>
        </Tab>
            ); case "metrics-forecast": return (
        <Tab key={tc.id} title="Metrics - Forecast">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <Heading level={6}>Traffic</Heading>
            <Flex gap={8} flexWrap="wrap">
              <MetricCard label="Traffic Average" value={traffic.median + traffic.median * (trafficChangePercent / 100)} color="#134FC9" bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Traffic Change" value={traffic.median * (trafficChangePercent / 100)} color="#134FC9" bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Traffic Change %" value={trafficChangePercent} unit="%" color="#134FC9" bordered style={{ flex: 1, maxWidth: "none" }} />
            </Flex>
            <Heading level={6}>CPU</Heading>
            <Flex gap={8} flexWrap="wrap">
              <MetricCard label="CPU Low" value={cpuForecast.low} unit="%" color={getResourceColor(cpuForecast.low)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="CPU Avg" value={cpuForecast.avg} unit="%" color={getResourceColor(cpuForecast.avg)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="CPU High" value={cpuForecast.high} unit="%" color={getResourceColor(cpuForecast.high)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="% Change (High)" value={cpuForecast.percentChange} unit="%" color={getChangeColor(cpuForecast.percentChange)} bordered style={{ flex: 1, maxWidth: "none" }} />
            </Flex>
            <Heading level={6}>Memory</Heading>
            <Flex gap={8} flexWrap="wrap">
              <MetricCard label="Memory Low" value={memForecast.low} unit="%" color={getResourceColor(memForecast.low)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Memory Avg" value={memForecast.avg} unit="%" color={getResourceColor(memForecast.avg)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Memory High" value={memForecast.high} unit="%" color={getResourceColor(memForecast.high)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="% Change (High)" value={memForecast.percentChange} unit="%" color={getChangeColor(memForecast.percentChange)} bordered style={{ flex: 1, maxWidth: "none" }} />
            </Flex>
            <Heading level={6}>Network I/O</Heading>
            <Flex gap={8} flexWrap="wrap">
              <MetricCard label="Net I/O Low" value={netForecast.low} color={getResourceColor(netForecast.low)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Net I/O Avg" value={netForecast.avg} color={getResourceColor(netForecast.avg)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Net I/O High" value={netForecast.high} color={getResourceColor(netForecast.high)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="% Change (High)" value={netForecast.percentChange} unit="%" color={getChangeColor(netForecast.percentChange)} bordered style={{ flex: 1, maxWidth: "none" }} />
            </Flex>
          </Flex>
        </Tab>
            ); case "top-cpu": return (
        <Tab key={tc.id} title="Top Impacted Entities - CPU">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <Heading level={6}>CPU % by Host - Top {topN} (sorted by Pearson Correlation)</Heading>
            {cpuByHost.isLoading ? <LoadingState /> : (
              <DataTable data={cpuTableData} columns={cpuColumns} sortable resizable columnSizing={cpuColSizing} onColumnSizingChange={setCpuColSizing}>
                <DataTable.Pagination defaultPageSize={10} />
              </DataTable>
            )}
          </Flex>
        </Tab>
            ); case "top-memory": return (
        <Tab key={tc.id} title="Top Impacted Entities - Memory">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <Heading level={6}>Memory % by Host - Top {topN} (sorted by Pearson Correlation)</Heading>
            {memByHost.isLoading ? <LoadingState /> : (
              <DataTable data={memTableData} columns={memColumns} sortable resizable columnSizing={memColSizing} onColumnSizingChange={setMemColSizing}>
                <DataTable.Pagination defaultPageSize={10} />
              </DataTable>
            )}
          </Flex>
        </Tab>
            ); case "top-disk": return (
        <Tab key={tc.id} title="Top Impacted Entities - Network I/O">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <Heading level={6}>Net I/O by Host - Top {topN} (sorted by Pearson Correlation)</Heading>
            {netByHost.isLoading ? <LoadingState /> : (
              <DataTable data={netTableData} columns={netColumns} sortable resizable columnSizing={netColSizing} onColumnSizingChange={setNetColSizing}>
                <DataTable.Pagination defaultPageSize={10} />
              </DataTable>
            )}
          </Flex>
        </Tab>
            ); case "analytics": return (
        <Tab key={tc.id} title="Analytics">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            {analyticsResult.isLoading ? <LoadingState /> : !analytics || !analyticsExtras ? (
              <Flex justifyContent="center" padding={32}><Strong>No analytics data available</Strong></Flex>
            ) : (
              <>
                {/* Correlation Analysis */}
                <SectionHeader title="Correlation Analysis — Traffic vs Resources" />
                <Heading level={6}>Pearson Correlation Coefficient (PCC)</Heading>
                <Flex gap={8} flexWrap="wrap">
                  <MetricCard label="CPU PCC" value={analytics.cpu.pcc} color={analytics.cpu.pcc >= 0.5 ? GREEN : analytics.cpu.pcc >= 0.3 ? YELLOW : RED} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Memory PCC" value={analytics.mem.pcc} color={analytics.mem.pcc >= 0.5 ? GREEN : analytics.mem.pcc >= 0.3 ? YELLOW : RED} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Net I/O PCC" value={analytics.net.pcc} color={analytics.net.pcc >= 0.5 ? GREEN : analytics.net.pcc >= 0.3 ? YELLOW : RED} bordered style={{ flex: 1, maxWidth: "none" }} />
                </Flex>
                {execSummaries && (
                  <InsightBox>
                    <strong>What this means:</strong> PCC measures how closely each resource moves with traffic (0 = no relationship, 1 = moves in lockstep).
                    <ul style={{ margin: "6px 0 0 0", paddingLeft: 20 }}>
                      <li>{execSummaries.correlation.cpu}</li>
                      <li>{execSummaries.correlation.mem}</li>
                      <li>{execSummaries.correlation.net}</li>
                    </ul>
                  </InsightBox>
                )}

                <Heading level={6}>R² — Variance Explained by Traffic</Heading>
                <Flex gap={8} flexWrap="wrap">
                  <MetricCard label="CPU R²" value={analyticsExtras.cpu.rSquared} color={analyticsExtras.cpu.rSquared >= 0.5 ? GREEN : analyticsExtras.cpu.rSquared >= 0.25 ? YELLOW : RED} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Memory R²" value={analyticsExtras.mem.rSquared} color={analyticsExtras.mem.rSquared >= 0.5 ? GREEN : analyticsExtras.mem.rSquared >= 0.25 ? YELLOW : RED} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Net I/O R²" value={analyticsExtras.net.rSquared} color={analyticsExtras.net.rSquared >= 0.5 ? GREEN : analyticsExtras.net.rSquared >= 0.25 ? YELLOW : RED} bordered style={{ flex: 1, maxWidth: "none" }} />
                </Flex>
                {execSummaries && (
                  <InsightBox>
                    <strong>What this means:</strong> R² tells you what percentage of a resource's ups and downs can be attributed to traffic.
                    <ul style={{ margin: "6px 0 0 0", paddingLeft: 20 }}>
                      <li>{execSummaries.rSquared.cpu}</li>
                      <li>{execSummaries.rSquared.mem}</li>
                      <li>{execSummaries.rSquared.net}</li>
                    </ul>
                  </InsightBox>
                )}

                <Heading level={6}>Elasticity — Resource Sensitivity to Traffic</Heading>
                <Flex gap={8} flexWrap="wrap">
                  <MetricCard label="CPU Elasticity" value={analyticsExtras.cpu.elasticity} color={Math.abs(analyticsExtras.cpu.elasticity) > 1 ? RED : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Memory Elasticity" value={analyticsExtras.mem.elasticity} color={Math.abs(analyticsExtras.mem.elasticity) > 1 ? RED : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Net I/O Elasticity" value={analyticsExtras.net.elasticity} color={Math.abs(analyticsExtras.net.elasticity) > 1 ? RED : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                </Flex>
                {execSummaries && (
                  <InsightBox>
                    <strong>What this means:</strong> Elasticity shows how much a resource amplifies traffic changes. A value of 2× means the resource grows twice as fast as traffic.
                    <ul style={{ margin: "6px 0 0 0", paddingLeft: 20 }}>
                      <li>{execSummaries.elasticity.cpu}</li>
                      <li>{execSummaries.elasticity.mem}</li>
                      <li>{execSummaries.elasticity.net}</li>
                    </ul>
                  </InsightBox>
                )}

                {/* Lag Correlation */}
                <SectionHeader title="Lag Correlation — Delayed Traffic Impact" />
                <Heading level={6}>CPU — PCC at Time Offsets</Heading>
                <Flex gap={8} flexWrap="wrap">
                  <MetricCard label="No Lag (0m)" value={analytics.cpu.pcc} color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Lag +15min" value={analytics.cpu.lagPCC15m} color="#4589FF" bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Lag +30min" value={analytics.cpu.lagPCC30m} color="#78A9FF" bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Lag +1h" value={analytics.cpu.lagPCC1h} color="#A6C8FF" bordered style={{ flex: 1, maxWidth: "none" }} />
                </Flex>
                <Heading level={6}>Memory — PCC at Time Offsets</Heading>
                <Flex gap={8} flexWrap="wrap">
                  <MetricCard label="No Lag (0m)" value={analytics.mem.pcc} color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Lag +15min" value={analytics.mem.lagPCC15m} color="#4589FF" bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Lag +30min" value={analytics.mem.lagPCC30m} color="#78A9FF" bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Lag +1h" value={analytics.mem.lagPCC1h} color="#A6C8FF" bordered style={{ flex: 1, maxWidth: "none" }} />
                </Flex>
                <Heading level={6}>Network I/O — PCC at Time Offsets</Heading>
                <Flex gap={8} flexWrap="wrap">
                  <MetricCard label="No Lag (0m)" value={analytics.net.pcc} color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Lag +15min" value={analytics.net.lagPCC15m} color="#4589FF" bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Lag +30min" value={analytics.net.lagPCC30m} color="#78A9FF" bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Lag +1h" value={analytics.net.lagPCC1h} color="#A6C8FF" bordered style={{ flex: 1, maxWidth: "none" }} />
                </Flex>
                {execSummaries && (
                  <InsightBox>
                    <strong>What this means:</strong> Lag correlation tells you how quickly each resource reacts to traffic changes. Sometimes impact isn't immediate — it shows up minutes or hours later.
                    <ul style={{ margin: "6px 0 0 0", paddingLeft: 20 }}>
                      <li>{execSummaries.lag.cpu}</li>
                      <li>{execSummaries.lag.mem}</li>
                      <li>{execSummaries.lag.net}</li>
                    </ul>
                  </InsightBox>
                )}

                {/* Distribution */}
                <SectionHeader title="Distribution — Percentiles & Variability" />
                <Heading level={6}>Traffic</Heading>
                <Flex gap={8} flexWrap="wrap">
                  <MetricCard label="Min" value={analytics.traffic.min} color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="P95" value={analytics.traffic.p95} color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="P99" value={analytics.traffic.p99} color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Max" value={analytics.traffic.max} color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Std Dev" value={analytics.traffic.stdDev} color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="CV" value={analyticsExtras.traffic.cv} color={analyticsExtras.traffic.cv > 0.3 ? RED : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Skewness" value={analytics.traffic.skew} color={Math.abs(analytics.traffic.skew) > 1 ? RED : Math.abs(analytics.traffic.skew) > 0.5 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                </Flex>
                {execSummaries && <InsightBox>{execSummaries.distribution.traffic}</InsightBox>}
                <Heading level={6}>CPU</Heading>
                <Flex gap={8} flexWrap="wrap">
                  <MetricCard label="Min" value={analytics.cpu.min} unit="%" color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="P95" value={analytics.cpu.p95} unit="%" color={analytics.cpu.p95 >= 90 ? RED : analytics.cpu.p95 >= 80 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="P99" value={analytics.cpu.p99} unit="%" color={analytics.cpu.p99 >= 90 ? RED : analytics.cpu.p99 >= 80 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Max" value={analytics.cpu.max} unit="%" color={analytics.cpu.max >= 90 ? RED : analytics.cpu.max >= 80 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Std Dev" value={analytics.cpu.stdDev} color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="CV" value={analyticsExtras.cpu.cv} color={analyticsExtras.cpu.cv > 0.3 ? RED : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Skewness" value={analytics.cpu.skew} color={Math.abs(analytics.cpu.skew) > 1 ? RED : Math.abs(analytics.cpu.skew) > 0.5 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                </Flex>
                {execSummaries && <InsightBox>{execSummaries.distribution.cpu}</InsightBox>}
                <Heading level={6}>Memory</Heading>
                <Flex gap={8} flexWrap="wrap">
                  <MetricCard label="Min" value={analytics.mem.min} unit="%" color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="P95" value={analytics.mem.p95} unit="%" color={analytics.mem.p95 >= 90 ? RED : analytics.mem.p95 >= 80 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="P99" value={analytics.mem.p99} unit="%" color={analytics.mem.p99 >= 90 ? RED : analytics.mem.p99 >= 80 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Max" value={analytics.mem.max} unit="%" color={analytics.mem.max >= 90 ? RED : analytics.mem.max >= 80 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Std Dev" value={analytics.mem.stdDev} color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="CV" value={analyticsExtras.mem.cv} color={analyticsExtras.mem.cv > 0.3 ? RED : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Skewness" value={analytics.mem.skew} color={Math.abs(analytics.mem.skew) > 1 ? RED : Math.abs(analytics.mem.skew) > 0.5 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                </Flex>
                {execSummaries && <InsightBox>{execSummaries.distribution.mem}</InsightBox>}
                <Heading level={6}>Network I/O</Heading>
                <Flex gap={8} flexWrap="wrap">
                  <MetricCard label="Min" value={analytics.net.min} unit="%" color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="P95" value={analytics.net.p95} unit="%" color={analytics.net.p95 >= 90 ? RED : analytics.net.p95 >= 80 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="P99" value={analytics.net.p99} unit="%" color={analytics.net.p99 >= 90 ? RED : analytics.net.p99 >= 80 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Max" value={analytics.net.max} unit="%" color={analytics.net.max >= 90 ? RED : analytics.net.max >= 80 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Std Dev" value={analytics.net.stdDev} color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="CV" value={analyticsExtras.net.cv} color={analyticsExtras.net.cv > 0.3 ? RED : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Skewness" value={analytics.net.skew} color={Math.abs(analytics.net.skew) > 1 ? RED : Math.abs(analytics.net.skew) > 0.5 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                </Flex>
                {execSummaries && <InsightBox>{execSummaries.distribution.net}</InsightBox>}
                <SectionHeader title={"\u00A0"} />
              </>
            )}
          </Flex>
        </Tab>
            ); case "saturation": return (
        <Tab key={tc.id} title="Saturation Countdown">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <SectionHeader title={`Days Until Resources Hit ${provisionGoal}% Capacity`} />
            <InsightBox>
              <strong>How to read this:</strong> Based on the current growth trend over the last {timeframeDays} days, this estimates how many days until each resource reaches your {provisionGoal}% provisioning goal. Hosts appearing at the top with low day counts need attention soonest. "—" means the resource is not trending toward saturation.
            </InsightBox>
            {!saturationData.length ? (
              <Flex justifyContent="center" padding={32}><Strong>No host data available</Strong></Flex>
            ) : (
              <>
                <Flex gap={16} flexWrap="wrap">
                  <div style={{ flex: "1 1 200px", border: TILE_BORDER, borderRadius: 10, padding: 16, background: TILE_BG, boxShadow: TILE_SHADOW, textAlign: "center" }}>
                    <div style={{ fontSize: 12, color: "#8899bb" }}>Hosts At Risk (≤30d)</div>
                    <div style={{ fontSize: 32, fontWeight: 700, color: RED }}>{saturationData.filter((r) => typeof r._minDays === "number" && r._minDays <= 30).length}</div>
                  </div>
                  <div style={{ flex: "1 1 200px", border: TILE_BORDER, borderRadius: 10, padding: 16, background: TILE_BG, boxShadow: TILE_SHADOW, textAlign: "center" }}>
                    <div style={{ fontSize: 12, color: "#8899bb" }}>Warning (31–90d)</div>
                    <div style={{ fontSize: 32, fontWeight: 700, color: YELLOW }}>{saturationData.filter((r) => typeof r._minDays === "number" && r._minDays > 30 && r._minDays <= 90).length}</div>
                  </div>
                  <div style={{ flex: "1 1 200px", border: TILE_BORDER, borderRadius: 10, padding: 16, background: TILE_BG, boxShadow: TILE_SHADOW, textAlign: "center" }}>
                    <div style={{ fontSize: 12, color: "#8899bb" }}>Healthy (90+d or Stable)</div>
                    <div style={{ fontSize: 32, fontWeight: 700, color: GREEN }}>{saturationData.filter((r) => r._minDays === Infinity || (typeof r._minDays === "number" && r._minDays > 90)).length}</div>
                  </div>
                </Flex>
                <DataTable
                  data={saturationData.map(({ _minDays, ...rest }) => rest)}
                  columns={[
                    { id: "host", header: "Host Name", accessor: "Host Name" },
                    { id: "cpuCurr", header: "CPU Current (%)", accessor: "CPU Current (%)", columnType: "number" as const, thresholds: resourceThresholds("CPU Current (%)") },
                    { id: "cpuDays", header: "CPU Days to Sat.", accessor: "CPU Days to Saturation" },
                    { id: "memCurr", header: "MEM Current (%)", accessor: "MEM Current (%)", columnType: "number" as const, thresholds: resourceThresholds("MEM Current (%)") },
                    { id: "memDays", header: "MEM Days to Sat.", accessor: "MEM Days to Saturation" },
                    { id: "netCurr", header: "Net I/O Current (%)", accessor: "Net I/O Current (%)", columnType: "number" as const, thresholds: resourceThresholds("Net I/O Current (%)") },
                    { id: "netDays", header: "Net I/O Days to Sat.", accessor: "Net I/O Days to Saturation" },
                    { id: "earliest", header: "Earliest Saturation", accessor: "Earliest Saturation" },
                  ]}
                  sortable resizable
                >
                  <DataTable.Pagination defaultPageSize={15} />
                </DataTable>
              </>
            )}
          </Flex>
        </Tab>
            ); case "what-if": return (
        <Tab key={tc.id} title="What-If Scenarios">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <SectionHeader title="Compare Multiple Traffic Scenarios Side-by-Side" />
            <InsightBox>
              <strong>How to use:</strong> Define different traffic growth scenarios (e.g., "Holiday Peak" at 300%, "Normal Growth" at 110%) and compare their impact on all resources simultaneously. This helps you plan for best-case, expected, and worst-case outcomes.
            </InsightBox>
            <Flex gap={8} alignItems="flex-end" flexWrap="wrap">
              <Flex flexDirection="column" gap={4} style={{ flex: "1 1 200px" }}>
                <Strong>Scenario Name</Strong>
                <input value={newScenarioName} onChange={(e) => setNewScenarioName(e.target.value)} placeholder="e.g. Holiday Peak" style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid rgba(99,130,191,0.3)", background: "rgba(30,35,55,0.7)", color: "#d0d4e0", fontSize: 13 }} />
              </Flex>
              <Flex flexDirection="column" gap={4} style={{ flex: "0 0 160px" }}>
                <Strong>Traffic %</Strong>
                <NumberInput value={newScenarioPercent} onChange={(val) => setNewScenarioPercent(val ?? 100)} min={0} max={5000} />
              </Flex>
              <Button variant="emphasized" onClick={addScenario}>Add Scenario</Button>
            </Flex>
            {scenarioResults.length > 0 && (
              <DataTable
                data={scenarioResults}
                columns={[
                  { id: "name", header: "Scenario", accessor: "Scenario" },
                  { id: "traffic", header: "Traffic %", accessor: "Traffic %", columnType: "number" as const },
                  { id: "cpuH", header: "CPU High", accessor: "CPU High", columnType: "number" as const, thresholds: resourceThresholds("CPU High") },
                  { id: "cpuP", header: "CPU Prov.", accessor: "CPU Prov.", columnType: "number" as const, thresholds: PROVISIONING_THRESHOLDS },
                  { id: "memH", header: "MEM High", accessor: "MEM High", columnType: "number" as const, thresholds: resourceThresholds("MEM High") },
                  { id: "memP", header: "MEM Prov.", accessor: "MEM Prov.", columnType: "number" as const, thresholds: PROVISIONING_THRESHOLDS },
                  { id: "netH", header: "Net I/O High", accessor: "Net I/O High", columnType: "number" as const, thresholds: resourceThresholds("Net I/O High") },
                  { id: "netP", header: "Net I/O Prov.", accessor: "Net I/O Prov.", columnType: "number" as const, thresholds: PROVISIONING_THRESHOLDS },
                ]}
                sortable resizable
              />
            )}
            <Flex gap={8} flexWrap="wrap">
              {scenarios.map((s) => (
                <Button key={s.id} variant="default" onClick={() => setScenarios((prev) => prev.filter((p) => p.id !== s.id))}>
                  Remove "{s.name}"
                </Button>
              ))}
            </Flex>
          </Flex>
        </Tab>
            ); case "right-sizing": return (
        <Tab key={tc.id} title="Right-Sizing">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <SectionHeader title="Right-Sizing Recommendations" />
            <InsightBox>
              <strong>How to read this:</strong> Compares each host's forecasted peak usage against your {provisionGoal}% provisioning goal.
              <ul style={{ margin: "6px 0 0 0", paddingLeft: 20 }}>
                <li><span style={{ color: RED }}>■ Under-Provisioned</span> — Forecasted usage exceeds the goal. Needs more resources or load balancing.</li>
                <li><span style={{ color: YELLOW }}>■ Over-Provisioned</span> — Headroom of 40%+ on both CPU & Memory. Consider downsizing to save costs.</li>
                <li><span style={{ color: GREEN }}>■ Optimal</span> — Headroom is within a healthy range.</li>
              </ul>
            </InsightBox>
            {!rightSizingData.length ? (
              <Flex justifyContent="center" padding={32}><Strong>No host data available</Strong></Flex>
            ) : (
              <>
                <Flex gap={16} flexWrap="wrap">
                  <div style={{ flex: "1 1 200px", border: TILE_BORDER, borderRadius: 10, padding: 16, background: TILE_BG, boxShadow: TILE_SHADOW, textAlign: "center" }}>
                    <div style={{ fontSize: 12, color: "#8899bb" }}>Under-Provisioned</div>
                    <div style={{ fontSize: 32, fontWeight: 700, color: RED }}>{rightSizingData.filter((r) => r.Status === "Under-Provisioned").length}</div>
                  </div>
                  <div style={{ flex: "1 1 200px", border: TILE_BORDER, borderRadius: 10, padding: 16, background: TILE_BG, boxShadow: TILE_SHADOW, textAlign: "center" }}>
                    <div style={{ fontSize: 12, color: "#8899bb" }}>Over-Provisioned</div>
                    <div style={{ fontSize: 32, fontWeight: 700, color: YELLOW }}>{rightSizingData.filter((r) => r.Status === "Over-Provisioned").length}</div>
                  </div>
                  <div style={{ flex: "1 1 200px", border: TILE_BORDER, borderRadius: 10, padding: 16, background: TILE_BG, boxShadow: TILE_SHADOW, textAlign: "center" }}>
                    <div style={{ fontSize: 12, color: "#8899bb" }}>Optimal</div>
                    <div style={{ fontSize: 32, fontWeight: 700, color: GREEN }}>{rightSizingData.filter((r) => r.Status === "Optimal").length}</div>
                  </div>
                  <div style={{ flex: "1 1 200px", border: TILE_BORDER, borderRadius: 10, padding: 16, background: TILE_BG, boxShadow: TILE_SHADOW, textAlign: "center" }}>
                    <div style={{ fontSize: 12, color: "#8899bb" }}>Low Correlation</div>
                    <div style={{ fontSize: 32, fontWeight: 700, color: "#8899bb" }}>{activeHosts.length - rightSizingData.length}</div>
                  </div>
                </Flex>
                <DataTable
                  data={rightSizingData.map(({ _statusColor, ...rest }) => rest)}
                  columns={[
                    { id: "host", header: "Host Name", accessor: "Host Name" },
                    { id: "cpuFc", header: "CPU Forecast High", accessor: "CPU Forecast High", columnType: "number" as const, thresholds: resourceThresholds("CPU Forecast High") },
                    { id: "cpuH", header: "CPU Headroom", accessor: "CPU Headroom", columnType: "number" as const, thresholds: PROVISIONING_THRESHOLDS },
                    { id: "memFc", header: "MEM Forecast High", accessor: "MEM Forecast High", columnType: "number" as const, thresholds: resourceThresholds("MEM Forecast High") },
                    { id: "memH", header: "MEM Headroom", accessor: "MEM Headroom", columnType: "number" as const, thresholds: PROVISIONING_THRESHOLDS },
                    { id: "status", header: "Status", accessor: "Status",
                      cell: ({ value }: { value: string }) => (
                        <span style={{ fontWeight: 700, color: value === "Under-Provisioned" ? RED : value === "Over-Provisioned" ? YELLOW : GREEN }}>{value}</span>
                      ) },
                  ]}
                  sortable resizable
                >
                  <DataTable.Pagination defaultPageSize={15} />
                </DataTable>
              </>
            )}
          </Flex>
        </Tab>
            ); case "host-heatmap": return (
        <Tab key={tc.id} title="Host Heatmap">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <SectionHeader title="Host Capacity Heatmap — Forecasted CPU High" />
            <InsightBox>
              <strong>How to read this:</strong> Each hexagon represents one host. The color shows forecasted peak CPU usage:
              <span style={{ color: GREEN }}> ■ &lt;80%</span> (healthy),
              <span style={{ color: YELLOW }}> ■ 80–90%</span> (warning),
              <span style={{ color: RED }}> ■ &gt;90%</span> (critical). Larger values fill more of the color scale. Quickly spot which hosts are at risk.
            </InsightBox>
            {!heatmapData.length ? (
              <Flex justifyContent="center" padding={32}><Strong>No host data available</Strong></Flex>
            ) : (
              <div style={{ border: TILE_BORDER, borderRadius: 10, padding: 16, background: TILE_BG, boxShadow: TILE_SHADOW }}>
                <HoneycombChart
                  data={heatmapData}
                  colorScheme={[
                    { from: 0, to: 80, color: GREEN },
                    { from: 80, to: 90, color: YELLOW },
                    { from: 90, to: 200, color: RED },
                  ]}
                  showLabels
                >
                  <HoneycombChart.Legend />
                </HoneycombChart>
              </div>
            )}
          </Flex>
        </Tab>
            ); case "correlation-matrix": return (
        <Tab key={tc.id} title="Correlation Matrix">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <SectionHeader title="Cross-Resource Correlation Matrix" />
            <InsightBox>
              <strong>How to read this:</strong> This shows how each pair of resources moves together. Values close to 1 mean they increase and decrease in lockstep. If CPU and Memory are highly correlated, a traffic spike will stress both simultaneously — compounding the risk. Use this to identify which resources need to be scaled together.
            </InsightBox>
            {!correlationMatrix ? (
              <Flex justifyContent="center" padding={32}><Strong>No analytics data available</Strong></Flex>
            ) : (
              <div style={{ border: TILE_BORDER, borderRadius: 10, padding: 24, background: TILE_BG, boxShadow: TILE_SHADOW }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, textAlign: "center" }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid rgba(99,130,191,0.3)" }}>
                      <th style={{ padding: 12, textAlign: "left" }}></th>
                      <th style={{ padding: 12 }}>Traffic</th>
                      <th style={{ padding: 12 }}>CPU</th>
                      <th style={{ padding: 12 }}>Memory</th>
                      <th style={{ padding: 12 }}>Network I/O</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      { label: "Traffic", values: [1, correlationMatrix.trafficCpu, correlationMatrix.trafficMem, correlationMatrix.trafficNet] },
                      { label: "CPU", values: [correlationMatrix.trafficCpu, 1, correlationMatrix.cpuMem, correlationMatrix.cpuNet] },
                      { label: "Memory", values: [correlationMatrix.trafficMem, correlationMatrix.cpuMem, 1, correlationMatrix.memNet] },
                      { label: "Network I/O", values: [correlationMatrix.trafficNet, correlationMatrix.cpuNet, correlationMatrix.memNet, 1] },
                    ].map((row) => (
                      <tr key={row.label} style={{ borderBottom: "1px solid rgba(99,130,191,0.15)" }}>
                        <td style={{ padding: 12, textAlign: "left", fontWeight: 700 }}>{row.label}</td>
                        {row.values.map((v, i) => (
                          <td key={i} style={{ padding: 12, fontWeight: v === 1 ? 400 : 700, color: v === 1 ? "#666" : v >= 0.5 ? GREEN : v >= 0.3 ? YELLOW : RED, background: v === 1 ? "transparent" : `rgba(${v >= 0.5 ? "0,210,106" : v >= 0.3 ? "252,213,63" : "248,49,47"}, 0.1)` }}>
                            {v === 1 ? "—" : round(v)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Flex>
        </Tab>
            ); case "trend-analysis": return (
        <Tab key={tc.id} title="Trend Analysis">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <SectionHeader title="Trend Decomposition — Growth Direction & Volatility" />
            <InsightBox>
              <strong>How to read this:</strong> This breaks each resource's timeseries into two components:
              <ul style={{ margin: "6px 0 0 0", paddingLeft: 20 }}>
                <li><strong>Trend Slope</strong> — Is the resource trending up or down? A positive slope means it's growing over time. Larger values = faster growth.</li>
                <li><strong>Residual Volatility</strong> — How "noisy" is the data after removing the trend? High volatility means unpredictable spikes that make capacity planning harder.</li>
                <li><strong>Trend Start → End</strong> — The smoothed value at the beginning vs end of your timeframe, showing the overall trajectory.</li>
              </ul>
            </InsightBox>
            {!trendData ? (
              <Flex justifyContent="center" padding={32}><Strong>No analytics data available</Strong></Flex>
            ) : (
              <>
                {(["cpu", "mem", "net", "traffic"] as const).map((key) => {
                  const data = trendData[key];
                  const label = key === "cpu" ? "CPU" : key === "mem" ? "Memory" : key === "net" ? "Network I/O" : "Traffic";
                  const slopeColor = data.trendSlope > 0.5 ? RED : data.trendSlope > 0.1 ? YELLOW : GREEN;
                  return (
                    <div key={key}>
                      <Heading level={6}>{label}</Heading>
                      <Flex gap={8} flexWrap="wrap">
                        <MetricCard label="Trend Slope (/interval)" value={data.trendSlope} color={slopeColor} bordered style={{ flex: 1, maxWidth: "none" }} />
                        <MetricCard label="Residual Volatility" value={data.residualStd} color={data.residualStd > 5 ? RED : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                        <MetricCard label="Trend Start" value={data.trendStart} unit="%" color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                        <MetricCard label="Trend End" value={data.trendEnd} unit="%" color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                      </Flex>
                      <InsightBox color={slopeColor}>
                        {data.trendSlope > 0.5
                          ? `⚠️ ${label} is growing rapidly. At this rate, capacity action is needed soon.`
                          : data.trendSlope > 0.1
                          ? `${label} is gradually increasing. Keep monitoring — it's trending upward but not yet urgent.`
                          : data.trendSlope > -0.1
                          ? `${label} is relatively flat — no significant growth trend. Current capacity should hold.`
                          : `${label} is trending downward — usage is decreasing over time, which is favorable.`
                        }
                        {data.residualStd > 5 ? ` Note: High volatility (${data.residualStd}) means spikes are common — plan for peak capacity, not averages.` : ""}
                      </InsightBox>
                    </div>
                  );
                })}
              </>
            )}
          </Flex>
        </Tab>
            ); case "capacity-report": return (
        <Tab key={tc.id} title="Capacity Report">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <SectionHeader title="Executive Capacity Summary" />
            <InsightBox>
              <strong>How to use:</strong> This is a one-page summary of your infrastructure capacity posture. Use the "Print to PDF" button to save or share with stakeholders.
            </InsightBox>
            {metrics && (
              <>
                <Button variant="emphasized" onClick={() => {
                  const el = document.getElementById("capacity-report-content");
                  if (!el) return;
                  const w = window.open("", "_blank");
                  if (!w) return;
                  w.document.write(`<html><head><title>Capacity Report</title><style>body{font-family:monospace;font-size:13px;line-height:1.8;padding:24px;color:#1a1a2e;background:#fff;}strong{font-weight:700;}</style></head><body>${el.innerHTML}</body></html>`);
                  w.document.close();
                  w.print();
                }}>
                  Print to PDF
                </Button>
                <div id="capacity-report-content" style={{ border: TILE_BORDER, borderRadius: 10, padding: 24, background: TILE_BG, boxShadow: TILE_SHADOW, fontFamily: "monospace", fontSize: 13, lineHeight: 1.8, whiteSpace: "pre-wrap", color: "#d0d4e0" }}>
                  <div style={{ fontSize: 16, fontWeight: 700, color: "#4589FF", marginBottom: 12 }}>CAPACITY REPORT — {new Date().toLocaleDateString()}</div>
                  <div>Timeframe: <strong>{timeframeDays} days</strong> | Traffic Scenario: <strong>+{trafficChangePercent}%</strong> | Provision Goal: <strong>{provisionGoal}%</strong></div>
                  <div>Hosts Analyzed: <strong>{activeHosts.length}</strong></div>
                  <div style={{ marginTop: 16, fontWeight: 700, color: "#4589FF" }}>RESOURCE FORECASTS</div>
                  <div>CPU:    Observed High=<span style={{ color: getResourceColor(cpu.high) }}>{round(cpu.high)}%</span>  →  Forecast High=<span style={{ color: getResourceColor(cpuForecast.high) }}>{round(cpuForecast.high)}%</span>  |  Headroom=<span style={{ color: getProvisioningColor(cpuProvisioning) }}>{round(cpuProvisioning)}%</span></div>
                  <div>Memory: Observed High=<span style={{ color: getResourceColor(memory.high) }}>{round(memory.high)}%</span>  →  Forecast High=<span style={{ color: getResourceColor(memForecast.high) }}>{round(memForecast.high)}%</span>  |  Headroom=<span style={{ color: getProvisioningColor(memProvisioning) }}>{round(memProvisioning)}%</span></div>
                  <div>Net I/O: Observed High=<span style={{ color: getResourceColor(net.high) }}>{round(net.high)}</span>  →  Forecast High=<span style={{ color: getResourceColor(netForecast.high) }}>{round(netForecast.high)}</span>  |  Headroom=<span style={{ color: getProvisioningColor(netProvisioningPct) }}>{netProvisioningPct}%</span></div>
                  <div style={{ marginTop: 16, fontWeight: 700, color: "#4589FF" }}>RIGHT-SIZING SUMMARY</div>
                  <div><span style={{ color: RED }}>Under-Provisioned: {rightSizingData.filter((r) => r.Status === "Under-Provisioned").length}</span> | <span style={{ color: YELLOW }}>Over-Provisioned: {rightSizingData.filter((r) => r.Status === "Over-Provisioned").length}</span> | <span style={{ color: GREEN }}>Optimal: {rightSizingData.filter((r) => r.Status === "Optimal").length}</span> | <span style={{ color: "#8899bb" }}>Low Correlation: {activeHosts.length - rightSizingData.length}</span></div>
                  <div style={{ marginTop: 16, fontWeight: 700, color: "#4589FF" }}>SATURATION RISK</div>
                  <div><span style={{ color: RED }}>At Risk (≤30d): {saturationData.filter((r) => typeof r._minDays === "number" && r._minDays <= 30).length}</span> | <span style={{ color: YELLOW }}>Warning (31–90d): {saturationData.filter((r) => typeof r._minDays === "number" && r._minDays > 30 && r._minDays <= 90).length}</span></div>
                  {alertViolations.length > 0 && (
                    <>
                      <div style={{ marginTop: 16, fontWeight: 700, color: RED }}>ALERT VIOLATIONS ({alertViolations.length})</div>
                      {alertViolations.slice(0, 10).map((v, i) => (
                        <div key={i}>{v.host}: {v.rule} (actual: {v.actual}%)</div>
                      ))}
                    </>
                  )}
                </div>
              </>
            )}
          </Flex>
        </Tab>
            ); case "baselines": return (
        <Tab key={tc.id} title="Baselines">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <SectionHeader title="Baseline Snapshots — Track Capacity Over Time" />
            <InsightBox>
              <strong>How to use:</strong> Save a snapshot of today's metrics as a named baseline (e.g., "Before migration", "Post scale-out"). Compare future data against these baselines to verify that capacity actions had the expected effect.
            </InsightBox>
            <Flex gap={8} alignItems="flex-end" flexWrap="wrap">
              <Flex flexDirection="column" gap={4} style={{ flex: "1 1 200px" }}>
                <Strong>Baseline Name</Strong>
                <input value={baselineName} onChange={(e) => setBaselineName(e.target.value)} placeholder="e.g. Pre-migration baseline" style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid rgba(99,130,191,0.3)", background: "rgba(30,35,55,0.7)", color: "#d0d4e0", fontSize: 13 }} />
              </Flex>
              <Button variant="emphasized" onClick={saveBaseline} disabled={!metrics || !baselineName.trim()}>Save Current as Baseline</Button>
            </Flex>
            {baselines.length > 0 && (
              <>
                <Heading level={6}>Saved Baselines vs Current</Heading>
                <DataTable
                  data={baselines.map((b) => ({
                    Name: b.name,
                    "Saved At": b.timestamp,
                    "CPU High (then)": b.cpuHigh,
                    "CPU High (now)": round(cpu.high),
                    "CPU Δ": round(cpu.high - b.cpuHigh),
                    "MEM High (then)": b.memHigh,
                    "MEM High (now)": round(memory.high),
                    "MEM Δ": round(memory.high - b.memHigh),
                    "Net I/O High (then)": b.netHigh,
                    "Net I/O High (now)": round(net.high),
                    "Net I/O Δ": round(net.high - b.netHigh),
                  }))}
                  columns={[
                    { id: "name", header: "Baseline", accessor: "Name" },
                    { id: "saved", header: "Saved At", accessor: "Saved At" },
                    { id: "cpuThen", header: "CPU (then)", accessor: "CPU High (then)", columnType: "number" as const },
                    { id: "cpuNow", header: "CPU (now)", accessor: "CPU High (now)", columnType: "number" as const },
                    { id: "cpuD", header: "CPU Δ", accessor: "CPU Δ", columnType: "number" as const, thresholds: [{ comparator: "greater-than" as const, value: 0, backgroundColor: RED, color: "#000" }, { comparator: "less-than-or-equal-to" as const, value: 0, backgroundColor: GREEN, color: "#000" }] },
                    { id: "memThen", header: "MEM (then)", accessor: "MEM High (then)", columnType: "number" as const },
                    { id: "memNow", header: "MEM (now)", accessor: "MEM High (now)", columnType: "number" as const },
                    { id: "memD", header: "MEM Δ", accessor: "MEM Δ", columnType: "number" as const, thresholds: [{ comparator: "greater-than" as const, value: 0, backgroundColor: RED, color: "#000" }, { comparator: "less-than-or-equal-to" as const, value: 0, backgroundColor: GREEN, color: "#000" }] },
                    { id: "netThen", header: "Net I/O (then)", accessor: "Net I/O High (then)", columnType: "number" as const },
                    { id: "netNow", header: "Net I/O (now)", accessor: "Net I/O High (now)", columnType: "number" as const },
                    { id: "netD", header: "Net I/O Δ", accessor: "Net I/O Δ", columnType: "number" as const, thresholds: [{ comparator: "greater-than" as const, value: 0, backgroundColor: RED, color: "#000" }, { comparator: "less-than-or-equal-to" as const, value: 0, backgroundColor: GREEN, color: "#000" }] },
                  ]}
                  sortable resizable
                />
                <Flex gap={8} flexWrap="wrap">
                  {baselines.map((b) => (
                    <Button key={b.id} variant="default" onClick={() => setBaselines((prev) => prev.filter((p) => p.id !== b.id))}>
                      Remove "{b.name}"
                    </Button>
                  ))}
                </Flex>
              </>
            )}
          </Flex>
        </Tab>
            ); case "alert-rules": return (
        <Tab key={tc.id} title="Alert Rules">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <SectionHeader title="Custom Capacity Alert Rules" />
            <InsightBox>
              <strong>How to use:</strong> Define threshold rules to flag hosts that breach your capacity criteria. For example, "Flag any host where Forecast CPU High &gt; 90%". Rules are evaluated against the current per-host data and violations appear below in real-time.
            </InsightBox>
            <Flex gap={8} alignItems="flex-end" flexWrap="wrap">
              <Flex flexDirection="column" gap={4} style={{ flex: "1 1 180px" }}>
                <Strong>Metric</Strong>
                <Select value={newAlertMetric} onChange={(val) => { if (val) setNewAlertMetric(val as string); }}>
                  <Select.Content>
                    {["Forecast CPU High", "Forecast MEM High", "Forecast Net I/O High", "Observed CPU High", "Observed MEM High"].map((m) => (
                      <Select.Option key={m} value={m}>{m}</Select.Option>
                    ))}
                  </Select.Content>
                </Select>
              </Flex>
              <Flex flexDirection="column" gap={4} style={{ flex: "0 0 100px" }}>
                <Strong>Operator</Strong>
                <Select value={newAlertComparator} onChange={(val) => { if (val) setNewAlertComparator(val as string); }}>
                  <Select.Content>
                    <Select.Option value=">">&gt;</Select.Option>
                    <Select.Option value=">=">&gt;=</Select.Option>
                    <Select.Option value="<">&lt;</Select.Option>
                  </Select.Content>
                </Select>
              </Flex>
              <Flex flexDirection="column" gap={4} style={{ flex: "0 0 120px" }}>
                <Strong>Threshold (%)</Strong>
                <NumberInput value={newAlertThreshold} onChange={(val) => setNewAlertThreshold(val ?? 90)} min={0} max={100} />
              </Flex>
              <Button variant="emphasized" onClick={addAlertRule}>Add Rule</Button>
            </Flex>
            {alertRules.length > 0 && (
              <>
                <Heading level={6}>Active Rules</Heading>
                <Flex gap={8} flexWrap="wrap">
                  {alertRules.map((rule) => (
                    <div key={rule.id} style={{ padding: "8px 16px", border: TILE_BORDER, borderRadius: 8, background: TILE_BG, display: "flex", alignItems: "center", gap: 8 }}>
                      <Strong>{rule.metric} {rule.comparator} {rule.threshold}%</Strong>
                      <Button variant="default" onClick={() => setAlertRules((prev) => prev.filter((r) => r.id !== rule.id))}>✕</Button>
                    </div>
                  ))}
                </Flex>
              </>
            )}
            {alertViolations.length > 0 && (
              <>
                <Heading level={6}>Violations ({alertViolations.length})</Heading>
                <DataTable
                  data={alertViolations}
                  columns={[
                    { id: "rule", header: "Rule", accessor: "rule" },
                    { id: "host", header: "Host", accessor: "host" },
                    { id: "actual", header: "Actual Value (%)", accessor: "actual", columnType: "number" as const, thresholds: resourceThresholds("actual") },
                  ]}
                  sortable resizable
                >
                  <DataTable.Pagination defaultPageSize={15} />
                </DataTable>
              </>
            )}
            {alertRules.length > 0 && alertViolations.length === 0 && (
              <InsightBox color={GREEN}>
                <strong>✓ All clear.</strong> No hosts are currently violating your alert rules.
              </InsightBox>
            )}
          </Flex>
        </Tab>
            ); default: return null;
          }
        })}
      </Tabs>}
      </Flex>
    </Flex>
    </DTIntelligenceContext.Provider>
  );
};
