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
  metricsQuery,
  cpuByHostQuery,
  memoryByHostQuery,
  diskByHostQuery,
  analyticsQuery,
  parseMetrics,
  parseAnalytics,
  forecast,
  forecastForHost,
  computePCC,
} from "../queries";
import type { MetricsData, AnalyticsData } from "../queries";

const TRAFFIC_CHANGE_OPTIONS = [
  0, 1, 2, 3, 4, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75,
  80, 85, 90, 95, 100, 110, 120, 130, 140, 147, 150, 200, 250, 300, 350, 400,
  450, 500, 600, 700, 800, 900, 1000, 2000, 3000, 4000, 5000,
];

const DEFAULT_PROVISION_GOAL = 80;
const DEFAULT_TOP_N = 100;
const DEFAULT_TRAFFIC_METRIC = "dt.host.cpu.system";

const TAB_DEFINITIONS = [
  { id: "overview", title: "Overview" },
  { id: "forecast-breakdown", title: "Forecast Breakdown" },
  { id: "metrics-observed", title: "Metrics - Observed" },
  { id: "metrics-forecast", title: "Metrics - Forecast" },
  { id: "top-cpu", title: "Top Impacted Entities - CPU" },
  { id: "top-memory", title: "Top Impacted Entities - Memory" },
  { id: "top-disk", title: "Top Impacted Entities - Disk" },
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
  cpuFcHigh: number; memFcHigh: number; diskFcHigh: number;
  cpuProv: number; memProv: number; diskProv: number;
  cpuPCC: number; memPCC: number; diskPCC: number;
  provGoal: number; trafficPct: number;
  cpuChange: number; memChange: number; diskChange: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  const resStatus = (name: string, val: number) => {
    if (val >= 90) ins.push({ severity: "critical", text: `${name} forecast high is ${round(val)}% — exceeds the 90% critical threshold. Capacity action required.` });
    else if (val >= 80) ins.push({ severity: "warning", text: `${name} forecast high is ${round(val)}% — in the 80–90% warning zone. Plan ahead.` });
    else ins.push({ severity: "good", text: `${name} forecast high is ${round(val)}% — below 80%, within healthy range.` });
  };
  resStatus("CPU", p.cpuFcHigh); resStatus("Memory", p.memFcHigh); resStatus("Disk", p.diskFcHigh);
  const weakPCC = ([["CPU", p.cpuPCC], ["Memory", p.memPCC], ["Disk", p.diskPCC]] as [string, number][]).filter(([, v]) => v < 0.3);
  if (weakPCC.length) ins.push({ severity: "warning", text: `${weakPCC.map(([n]) => n).join(", ")} ${weakPCC.length > 1 ? "have" : "has"} weak traffic correlation (PCC < 0.3) — forecasts may be less reliable for these resources.` });
  const under = [["CPU", p.cpuProv], ["Memory", p.memProv], ["Disk", p.diskProv]] as [string, number][];
  const underNames = under.filter(([, v]) => v < 0).map(([n]) => n);
  if (underNames.length) { ins.push({ severity: "critical", text: `${underNames.join(", ")} projected to exceed the ${p.provGoal}% provisioning goal at +${p.trafficPct}% traffic.` }); recs.push({ impact: "high", text: `Plan capacity expansion for ${underNames.join(", ")} before reaching the ${p.provGoal}% threshold. Review the Saturation and Right-Sizing tabs for host-level detail.` }); }
  if (p.trafficPct > 0) recs.push({ impact: "medium", text: `At +${p.trafficPct}% traffic, use the Saturation Countdown and Right-Sizing tabs to identify which specific hosts need attention.` });
  if (p.cpuPCC >= 0.5 && p.memPCC >= 0.5) recs.push({ impact: "low", text: `CPU and Memory are both traffic-correlated — plan capacity changes together since a traffic spike will stress both simultaneously.` });
  const crit = ins.filter(i => i.severity === "critical").length;
  const warn = ins.filter(i => i.severity === "warning").length;
  const summary = `The Overview tab is the capacity planning command center for Platform Engineers, SREs, and Infrastructure Managers. It answers the central question: can current infrastructure absorb +${p.trafficPct}% more traffic across CPU, Memory, and Disk simultaneously? Each resource gauge shows the PCC-weighted forecast high at the selected scenario — strong traffic correlation (PCC ≥ 0.7) makes forecasts highly reliable, while weak correlation (< 0.3) signals that other drivers dominate utilization and forecasts carry wider uncertainty. Provisioning headroom compares the forecast against your ${p.provGoal}% target: a positive score means capacity buffer exists, a negative score means the planning ceiling is already exceeded. Google SRE and AWS Well-Architected both recommend maintaining peak utilization below 80% with a 90-day capacity runway. Use the Saturation and Right-Sizing tabs for host-level drill-down once this overview flags a concern. ${crit >= 2 ? `Critical capacity risk detected across ${crit} resources at the +${p.trafficPct}% scenario — the fleet cannot handle this load without immediate expansion.` : crit === 1 ? `One resource is at critical capacity risk — prioritize it before the next traffic growth event.` : warn > 0 ? `Resources are approaching warning thresholds — proactive capacity planning is recommended.` : `All resources are forecast healthy with adequate headroom at the +${p.trafficPct}% scenario.`}`;
  return { summary, insights: ins.slice(0, 5), recs: recs.slice(0, 3) };
}

function analyzeForecastBreakdown(p: {
  cpuObsHigh: number; cpuFcHigh: number; cpuFcPct: number;
  memObsHigh: number; memFcHigh: number; memFcPct: number;
  diskObsHigh: number; diskFcHigh: number; diskFcPct: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  const deltas = [["CPU", p.cpuFcHigh - p.cpuObsHigh, p.cpuFcHigh, p.cpuFcPct], ["Memory", p.memFcHigh - p.memObsHigh, p.memFcHigh, p.memFcPct], ["Disk", p.diskFcHigh - p.diskObsHigh, p.diskFcHigh, p.diskFcPct]] as [string, number, number, number][];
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
  const summary = `The Forecast Breakdown tab is for Capacity Planners and Infrastructure Engineers who need to understand exactly how much each resource changes between observed conditions and the projected traffic scenario. Rather than showing only final forecast values, this tab decomposes the delta — how many percentage points does CPU, Memory, or Disk Free shift as traffic increases? This reveals which resources are traffic-elastic and will hit thresholds faster under sustained growth versus which are capacity-stable. The horizontal bar charts compare observed low, average, and high values against their forecast counterparts, making traffic sensitivity visually obvious. Best practice is to act on the resource with the largest delta-and-high combination first, as it will reach capacity limits soonest. ${allGreen ? `All three resources are forecasted below 80% at this scenario — the observed-to-forecast delta is modest and capacity looks well-positioned.` : `${deltas[0][0]} shows the largest forecast increase — review the Top Impacted Entities tabs to find which hosts are driving this delta.`}`;
  return { summary, insights: ins.slice(0, 5), recs: recs.slice(0, 3) };
}

function analyzeMetricsObserved(p: {
  cpuLow: number; cpuAvg: number; cpuHigh: number; cpuChange: number;
  memLow: number; memAvg: number; memHigh: number; memChange: number;
  diskLow: number; diskAvg: number; diskHigh: number; diskChange: number;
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
  check("CPU", p.cpuHigh, p.cpuChange); check("Memory", p.memHigh, p.memChange); check("Disk", p.diskHigh, p.diskChange);
  if (p.trafficChange >= 30) ins.push({ severity: "info", text: `Traffic itself varies ${round(p.trafficChange)}% between low and high periods — this variability is the foundation of all forecasts.` });
  const maxChange = Math.max(p.cpuChange, p.memChange, p.diskChange);
  if (maxChange >= 20) recs.push({ impact: "medium", text: `High resource variability suggests bursty workloads. Ensure your provisioning goal accounts for peak periods, not averages.` });
  recs.push({ impact: "low", text: `Observed metrics are baseline — apply a traffic scenario using the slider to see how these values are projected to change under load.` });
  const worstHigh = Math.max(p.cpuHigh, p.memHigh, p.diskHigh);
  const summary = `The Metrics Observed tab gives Capacity Analysts, SREs, and Platform Engineers the ground-truth baseline of actual infrastructure behavior with no traffic scenario applied — these values are the foundation all forecasts are built from. It shows low, average, and high utilization for CPU, Memory, Disk Free, and the traffic metric across the selected timeframe, along with the percent swing between low and high periods. A swing above 20% indicates volatile, bursty workloads that require peak-based provisioning rather than average-based planning — one of the most common sources of capacity surprises in production. This tab is the right starting point: if observed values are already in warning or critical territory, no traffic growth is needed to have a capacity problem. ${worstHigh >= 90 ? `At least one resource is already at critical levels under observed conditions — investigate and resolve this before applying any traffic growth scenario.` : worstHigh >= 80 ? `Observed data shows resources in the warning zone — limited headroom exists even without traffic growth.` : `Observed resource levels are within healthy bounds — the forecasting foundation is solid. Apply a traffic scenario to assess future capacity needs.`}`;
  return { summary, insights: ins.slice(0, 5), recs: recs.slice(0, 3) };
}

function analyzeMetricsForecast(p: {
  cpuFcLow: number; cpuFcAvg: number; cpuFcHigh: number; cpuFcPct: number;
  memFcLow: number; memFcAvg: number; memFcHigh: number; memFcPct: number;
  diskFcLow: number; diskFcAvg: number; diskFcHigh: number; diskFcPct: number;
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
  check("Disk", p.diskFcLow, p.diskFcAvg, p.diskFcHigh, p.diskFcPct);
  if (p.trafficPct === 0) ins.push({ severity: "info", text: `Traffic slider is at 0% — these values reflect current observed metrics. Adjust the slider to model growth scenarios.` });
  const maxFcHigh = Math.max(p.cpuFcHigh, p.memFcHigh, p.diskFcHigh);
  if (maxFcHigh >= 80) recs.push({ impact: "high", text: `At +${p.trafficPct}% traffic, one or more resources hit the warning/critical zone. Run What-If Scenarios to find the traffic threshold where each resource first becomes critical.` });
  recs.push({ impact: "medium", text: `Cross-reference with the Top Impacted Entities tabs to identify which hosts will first breach capacity at this traffic level.` });
  const summary = `The Metrics Forecast tab gives Capacity Planners and Infrastructure Engineers a forward-looking view of what CPU, Memory, Disk Free, and traffic volumes will look like at the currently selected scenario — the quantitative complement to the Observed tab. It shows low, average, and high forecast values per resource along with the percentage growth from baseline, making it easy to communicate specific capacity requirements in concrete terms. Forecasts are linear projections scaled by PCC: resources with weak traffic correlation show muted growth regardless of the traffic slider, which is a signal that their utilization is driven by other factors not captured by the traffic metric. Use What-If Scenarios to explore multiple growth milestones without repeatedly adjusting the slider. ${maxFcHigh >= 90 ? `At +${p.trafficPct}% traffic, critical thresholds are breached — infrastructure cannot sustain this load without additional capacity.` : maxFcHigh >= 80 ? `At +${p.trafficPct}% traffic, resources are entering the warning zone — capacity action is recommended before this growth level is reached.` : `All resources are forecast in the healthy range at +${p.trafficPct}% traffic — current infrastructure has headroom to absorb this projected load.`}`;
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
  cpuPCC: number; memPCC: number; diskPCC: number;
  cpuR2: number; memR2: number; diskR2: number;
  cpuElast: number; memElast: number; diskElast: number;
  cpuLagBest: string; memLagBest: string; diskLagBest: string;
  cpuCV: number; memCV: number; diskCV: number;
  cpuP99: number; memP99: number; diskP99: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  const pccInsight = (name: string, pcc: number) => {
    if (pcc >= 0.7) ins.push({ severity: "good", text: `${name} is strongly driven by traffic (PCC ${round(pcc)}) — forecasts for ${name.toLowerCase()} are highly reliable.` });
    else if (pcc >= 0.5) ins.push({ severity: "info", text: `${name} has meaningful traffic correlation (PCC ${round(pcc)}) — a useful but not dominant predictor.` });
    else if (pcc >= 0.3) ins.push({ severity: "warning", text: `${name} has moderate traffic correlation (PCC ${round(pcc)}) — traffic is one factor but others dominate. Forecasts have wider uncertainty.` });
    else ins.push({ severity: "warning", text: `${name} shows weak traffic correlation (PCC ${round(pcc)}) — traffic is a poor predictor of ${name.toLowerCase()}. Investigate other drivers.` });
  };
  pccInsight("CPU", p.cpuPCC); pccInsight("Memory", p.memPCC); pccInsight("Disk", p.diskPCC);
  const highElast = [["CPU", p.cpuElast], ["Memory", p.memElast], ["Disk", p.diskElast]] as [string, number][];
  highElast.filter(([, e]) => Math.abs(e) > 1).forEach(([name, e]) => ins.push({ severity: "warning", text: `${name} elasticity is ${round(Math.abs(e))}x — it grows ${round(Math.abs(e))}× faster than traffic. This is a bottleneck risk under sustained traffic growth.` }));
  if (p.cpuCV > 0.3 || p.memCV > 0.3) ins.push({ severity: "warning", text: `High coefficient of variation on ${[p.cpuCV > 0.3 ? "CPU" : "", p.memCV > 0.3 ? "Memory" : ""].filter(Boolean).join("/")} indicates volatile, spiky usage. Plan for peak capacity, not averages.` });
  if (Math.max(p.cpuPCC, p.memPCC, p.diskPCC) < 0.3) recs.push({ impact: "high", text: `All resources show weak traffic correlation. Consider reviewing the traffic metric used in Settings — it may not accurately represent the actual load driver.` });
  const highElastNames = highElast.filter(([, e]) => Math.abs(e) > 1).map(([n]) => n);
  if (highElastNames.length) recs.push({ impact: "high", text: `${highElastNames.join(" and ")} amplify traffic changes. During traffic spikes, these resources will hit limits faster than others — ensure auto-scaling or over-provisioning covers them.` });
  recs.push({ impact: "low", text: `Lag correlation tells you how quickly resources respond to traffic. If a resource's best correlation is at a lag offset, pre-provision it before anticipated traffic events.` });
  const bestPCC = Math.max(p.cpuPCC, p.memPCC, p.diskPCC);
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
  scenarios: { name: string; trafficPct: number; cpuHigh: number; memHigh: number; diskHigh: number; cpuProv: number; memProv: number; diskProv: number }[];
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  p.scenarios.forEach(s => {
    const worst = Math.max(s.cpuHigh, s.memHigh, s.diskHigh);
    const underProv = [s.cpuProv < 0 ? "CPU" : "", s.memProv < 0 ? "MEM" : "", s.diskProv < 0 ? "Disk" : ""].filter(Boolean);
    if (worst >= 90 || underProv.length > 0) ins.push({ severity: "critical", text: `Scenario "${s.name}" (+${s.trafficPct}%): resource${underProv.length ? ` (${underProv.join(", ")}) under-provisioned` : ` peaks at ${round(worst)}%`} — critical.` });
    else if (worst >= 80) ins.push({ severity: "warning", text: `Scenario "${s.name}" (+${s.trafficPct}%): at least one resource reaches ${round(worst)}% — warning zone.` });
    else ins.push({ severity: "good", text: `Scenario "${s.name}" (+${s.trafficPct}%): all resources below 80% — infrastructure handles this load.` });
  });
  const critScenarios = p.scenarios.filter(s => Math.max(s.cpuHigh, s.memHigh, s.diskHigh) >= 90 || s.cpuProv < 0 || s.memProv < 0 || s.diskProv < 0);
  if (critScenarios.length) recs.push({ impact: "high", text: `${critScenarios.length} scenario${critScenarios.length > 1 ? "s breach" : " breaches"} critical thresholds. Define your growth ceiling and plan capacity to cover the worst case.` });
  const safeScenarios = p.scenarios.filter(s => Math.max(s.cpuHigh, s.memHigh, s.diskHigh) < 80);
  if (safeScenarios.length) recs.push({ impact: "low", text: `Current infrastructure safely handles: ${safeScenarios.map(s => s.name).join(", ")}. Use this as your comfort envelope for traffic events.` });
  const worstCaseTraffic = p.scenarios.reduce((max, s) => s.trafficPct > max ? s.trafficPct : max, 0);
  const allOk = p.scenarios.every(s => Math.max(s.cpuHigh, s.memHigh, s.diskHigh) < 80);
  const summary = `The What-If Scenarios tab is built for Capacity Planners and Engineering Managers running pre-event infrastructure assessments — product launches, seasonal peaks, marketing campaigns, or major releases. It lets you define named traffic growth scenarios and immediately see whether CPU, Memory, and Disk all stay below your provisioning threshold at each level, providing a real-time capacity negotiation tool. The value is in establishing your comfort envelope: scenarios where all resources stay green define your safe operating range, while scenarios that breach thresholds define where additional capacity is required before committing to a traffic target. Each scenario evaluates all three resources simultaneously — a common planning mistake is optimizing for CPU alone while Memory or Disk quietly becomes the binding constraint. ${!p.scenarios.length ? `No scenarios defined — add scenarios to compare infrastructure capacity across different traffic growth projections.` : allOk ? `All ${p.scenarios.length} defined scenarios show all resources below 80% — infrastructure has sufficient headroom even at ${worstCaseTraffic}% traffic growth.` : critScenarios.length > 0 ? `${critScenarios.length} of ${p.scenarios.length} scenarios breach critical thresholds — identify the traffic ceiling and plan capacity before committing to those growth targets.` : `All scenarios are in the warning zone or better — no immediate crisis, but growth beyond these scenarios may push resources into critical territory.`}`;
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
  trafficCpu: number; trafficMem: number; trafficDisk: number;
  cpuMem: number; cpuDisk: number; memDisk: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  const pairs: [string, number][] = [
    ["Traffic↔CPU", p.trafficCpu], ["Traffic↔Memory", p.trafficMem], ["Traffic↔Disk", p.trafficDisk],
    ["CPU↔Memory", p.cpuMem], ["CPU↔Disk", p.cpuDisk], ["Memory↔Disk", p.memDisk],
  ];
  pairs.forEach(([name, pcc]) => {
    if (pcc >= 0.7) ins.push({ severity: "warning", text: `${name} correlation is ${round(pcc)} (strong) — these resources move together. A spike will stress both simultaneously, compounding risk.` });
    else if (pcc >= 0.5) ins.push({ severity: "info", text: `${name} correlation is ${round(pcc)} — moderate coupling. Plan scaling changes together.` });
    else if (pcc < 0.3) ins.push({ severity: "good", text: `${name} correlation is ${round(pcc)} — weak. These resources respond independently, giving you more flexibility.` });
  });
  const highCrossPairs = [["CPU↔Memory", p.cpuMem], ["CPU↔Disk", p.cpuDisk], ["Memory↔Disk", p.memDisk]].filter(([, v]) => (v as number) >= 0.7) as [string, number][];
  if (highCrossPairs.length) recs.push({ impact: "medium", text: `${highCrossPairs.map(([n]) => n).join(", ")} are tightly coupled. When you scale one, scale the other — they will saturate together.` });
  const weakTrafficPairs = [["CPU", p.trafficCpu], ["Memory", p.trafficMem], ["Disk", p.trafficDisk]].filter(([, v]) => (v as number) < 0.3) as [string, number][];
  if (weakTrafficPairs.length) recs.push({ impact: "high", text: `${weakTrafficPairs.map(([n]) => n).join(", ")} ${weakTrafficPairs.length > 1 ? "have" : "has"} weak traffic correlation — find what actually drives these resources (batch jobs, memory leaks, non-traffic workloads).` });
  const avgPCC = (p.trafficCpu + p.trafficMem + p.trafficDisk) / 3;
  const summary = `The Correlation Matrix tab is for Analytics Engineers and Capacity Architects who want to understand the coupling structure between resources and traffic across the host fleet. It shows Pearson Correlation Coefficients for every metric pair — Traffic↔CPU, Traffic↔Memory, Traffic↔Disk, and all cross-resource pairs — revealing both forecasting confidence and compound capacity risk. High traffic correlations (≥ 0.7) mean the traffic metric reliably predicts that resource's behavior; low values indicate other drivers dominate and forecasts carry wider uncertainty. High cross-resource correlations mean a traffic spike will stress multiple resources simultaneously, requiring coordinated scaling. Best practice: treat any pair with correlation ≥ 0.7 as "must scale together" — provisioning one without the other leaves the coupled resource as an unaddressed bottleneck. ${avgPCC >= 0.6 ? `Strong overall traffic correlation — the traffic metric reliably predicts infrastructure behavior. High cross-resource coupling means traffic spikes stress multiple resources simultaneously.` : avgPCC >= 0.4 ? `Moderate traffic correlation — forecasts are useful directional indicators. Review cross-resource pairs to understand compound stress patterns during traffic events.` : `Weak overall traffic correlation — the traffic metric may not capture actual workload patterns. Investigate non-traffic drivers and cross-resource relationships.`}`;
  return { summary, insights: ins.slice(0, 6), recs: recs.slice(0, 3) };
}

function analyzeTrend(p: {
  cpuSlope: number; cpuVol: number; cpuStart: number; cpuEnd: number;
  memSlope: number; memVol: number; memStart: number; memEnd: number;
  diskSlope: number; diskVol: number; diskStart: number; diskEnd: number;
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
  trendCheck("Disk", p.diskSlope, p.diskVol, p.diskStart, p.diskEnd);
  const fastestResource = [["CPU", p.cpuSlope], ["Memory", p.memSlope], ["Disk", p.diskSlope]].reduce((max, cur) => (cur[1] as number) > (max[1] as number) ? cur : max) as [string, number];
  if ((fastestResource[1] as number) > 0.1) recs.push({ impact: "medium", text: `${fastestResource[0]} is growing fastest — it will hit capacity limits first if current trends continue. Prioritize it in the next capacity cycle.` });
  if (p.trafficSlope > 0.1) recs.push({ impact: "low", text: `Traffic itself is trending up — this is the root driver of resource growth. Validate with the traffic team whether this growth is sustained or seasonal.` });
  recs.push({ impact: "low", text: `Extend the timeframe in Filters to get a longer trend window — short windows can mislead if they capture a temporary spike or dip.` });
  const anyRapid = [p.cpuSlope, p.memSlope, p.diskSlope].some(s => s > 0.5);
  const allFlat = [p.cpuSlope, p.memSlope, p.diskSlope].every(s => Math.abs(s) <= 0.1);
  const summary = `The Trend Analysis tab is designed for Capacity Strategists and Infrastructure Analysts who need to understand the directional trajectory of resource utilization over time, independent of any traffic scenario. It decomposes each resource's time series into a linear trend slope, smoothed start and end values, and residual volatility — giving you both the growth direction and the noise level around it. A positive slope indicates growing consumption that will eventually breach capacity; high residual volatility means the trend line understates actual peak risk during spikes. This tab is particularly valuable for distinguishing sustained organic growth (requiring procurement) from temporary anomalies (requiring monitoring). Extend the timeframe in Filters for a more robust slope estimate — short windows are easily dominated by single events. ${anyRapid ? `One or more resources are growing rapidly — at the current rate, capacity thresholds will be breached without intervention. Cross-reference with Saturation Countdown for time estimates.` : allFlat ? `All resource trends are flat over the analysis window — no significant growth detected. Capacity posture is stable; re-analyze periodically to catch emerging trends.` : `Resources show gradual upward trends — no immediate urgency, but the trajectory warrants monitoring. Extend the timeframe to validate whether the slope is sustained or noise.`}`;
  return { summary, insights: ins.slice(0, 6), recs: recs.slice(0, 3) };
}

function analyzeCapacityReport(p: {
  cpuObsHigh: number; cpuFcHigh: number; cpuProv: number; cpuPCC: number;
  memObsHigh: number; memFcHigh: number; memProv: number; memPCC: number;
  diskObsHigh: number; diskFcHigh: number; diskProv: number; diskPCC: number;
  under: number; over: number; optimal: number;
  atRisk30: number; warning90: number;
  alertViolations: number; trafficPct: number; provGoal: number; hostsAnalyzed: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  const worstFc = Math.max(p.cpuFcHigh, p.memFcHigh, p.diskFcHigh);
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
  baselines: { name: string; cpuHigh: number; memHigh: number; diskHigh: number }[];
  cpuNow: number; memNow: number; diskNow: number;
}): AIInsightsData {
  const ins: AIInsight[] = [];
  const recs: AIRec[] = [];
  if (!p.baselines.length) {
    return { summary: "The Baselines tab gives Platform Engineers and Capacity Managers a longitudinal drift detection capability — you save named snapshots of current resource highs and PCC values, then compare future readings to detect capacity growth or regression. This is most valuable after infrastructure changes (scale-outs, OS upgrades, deployments) or at regular review intervals. No baselines have been saved yet — save your first baseline now to establish a reference point for future comparisons.", insights: [], recs: [{ impact: "low", text: "Save a baseline now to establish a comparison point for future capacity reviews." }] };
  }
  const latest = p.baselines[p.baselines.length - 1];
  const cpuDelta = p.cpuNow - latest.cpuHigh;
  const memDelta = p.memNow - latest.memHigh;
  const diskDelta = p.diskNow - latest.diskHigh;
  if (Math.abs(cpuDelta) > 10) ins.push({ severity: cpuDelta > 0 ? "warning" : "good", text: `CPU high has ${cpuDelta > 0 ? "increased" : "decreased"} by ${round(Math.abs(cpuDelta))}pp since baseline "${latest.name}".` });
  if (Math.abs(memDelta) > 10) ins.push({ severity: memDelta > 0 ? "warning" : "good", text: `Memory high has ${memDelta > 0 ? "increased" : "decreased"} by ${round(Math.abs(memDelta))}pp since baseline "${latest.name}".` });
  if (Math.abs(diskDelta) > 10) ins.push({ severity: diskDelta > 0 ? "warning" : "good", text: `Disk high has ${diskDelta > 0 ? "increased" : "decreased"} by ${round(Math.abs(diskDelta))}pp since baseline "${latest.name}".` });
  if (cpuDelta < 2 && memDelta < 2 && diskDelta < 2) ins.push({ severity: "good", text: `All resources are within 2pp of the latest baseline "${latest.name}" — no significant capacity drift detected.` });
  if (p.baselines.length > 1) ins.push({ severity: "info", text: `${p.baselines.length} baselines saved. Compare across all of them to identify long-term capacity growth trends.` });
  if (cpuDelta > 10 || memDelta > 10) recs.push({ impact: "medium", text: `Significant drift from the last baseline suggests a real workload change. Validate whether this is expected (new deployments, traffic growth) or unexpected (leak, misconfiguration).` });
  recs.push({ impact: "low", text: `Save a new baseline after each significant infrastructure change (scale-out, migration, reconfig) to maintain an accurate history.` });
  const maxDelta = Math.max(Math.abs(cpuDelta), Math.abs(memDelta), Math.abs(diskDelta));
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
  if (p.ruleCount < 3) recs.push({ impact: "low", text: `Consider adding more rules to cover all resources (CPU, Memory, Disk) and both observed and forecast values for comprehensive coverage.` });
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
  diskHigh: number;
  cpuPCC: number;
  memPCC: number;
  diskPCC: number;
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
  const [tempTrafficMetric, setTempTrafficMetric] = useState<string>(DEFAULT_TRAFFIC_METRIC);
  const [tabConfig, setTabConfig] = useState<TabConfig[]>(DEFAULT_TAB_CONFIG);
  const [tempTabConfig, setTempTabConfig] = useState<TabConfig[]>(DEFAULT_TAB_CONFIG);
  const [cpuColSizing, setCpuColSizing] = useState<Record<string, number>>({});
  const [memColSizing, setMemColSizing] = useState<Record<string, number>>({});
  const [diskColSizing, setDiskColSizing] = useState<Record<string, number>>({});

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

  // Clear selected hosts that are no longer in the filtered list
  const validSelectedHosts = useMemo(() => {
    if (selectedHosts.length === 0) return [];
    return selectedHosts.filter((h) => hostOptions.includes(h));
  }, [selectedHosts, hostOptions]);

  const activeHosts = validSelectedHosts.length > 0 ? validSelectedHosts : hostOptions;

  // Single metrics query (replaces separate CPU/Memory/Disk queries)
  const metricsResult = useDql({ query: metricsQuery(activeHosts, timeframeDays, trafficMetric) });

  // Table queries with per-host PCC
  const cpuByHost = useDql({ query: cpuByHostQuery(activeHosts, topN, timeframeDays, trafficMetric) });
  const memByHost = useDql({ query: memoryByHostQuery(activeHosts, topN, timeframeDays, trafficMetric) });
  const diskByHost = useDql({ query: diskByHostQuery(activeHosts, topN, timeframeDays, trafficMetric) });

  // Analytics query
  const analyticsResult = useDql({ query: analyticsQuery(activeHosts, timeframeDays, trafficMetric) });

  const isLoading = metricsResult.isLoading;

  // Parse the metrics array
  const metrics: MetricsData | null = useMemo(() => parseMetrics(metricsResult.data?.records), [metricsResult.data]);

  // Derived observed values
  const cpu = useMemo(() => metrics ? { low: metrics.cpuLow, avg: metrics.cpuMedian, high: metrics.cpuHigh, change: metrics.cpuChange } : { low: 0, avg: 0, high: 0, change: 0 }, [metrics]);
  const memory = useMemo(() => metrics ? { low: metrics.memLow, avg: metrics.memMedian, high: metrics.memHigh, change: metrics.memChange } : { low: 0, avg: 0, high: 0, change: 0 }, [metrics]);
  const disk = useMemo(() => metrics ? { low: metrics.diskLow, avg: metrics.diskMedian, high: metrics.diskHigh, change: metrics.diskChange } : { low: 0, avg: 0, high: 0, change: 0 }, [metrics]);
  const traffic = useMemo(() => metrics ? { median: metrics.trafficMedian, low: metrics.trafficLow, high: metrics.trafficHigh, change: metrics.trafficChange } : { median: 0, low: 0, high: 0, change: 0 }, [metrics]);

  const cpuPCC = metrics?.cpuPCC ?? 0;
  const memPCC = metrics?.memPCC ?? 0;
  const diskPCC = metrics?.diskPCC ?? 0;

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
      disk: {
        rSquared: analytics.disk.pcc * analytics.disk.pcc,
        cv: safeDiv(analytics.disk.stdDev, analytics.disk.mean),
        elasticity: safeDiv(metrics.diskChange, metrics.trafficChange),
      },
      traffic: {
        cv: safeDiv(analytics.traffic.stdDev, analytics.traffic.mean),
      },
    };
  }, [analytics, metrics]);

  // Forecasted values (with PCC)
  const cpuForecast = useMemo(() => forecast(cpu, trafficChangePercent, traffic.change, cpuPCC), [cpu, trafficChangePercent, traffic.change, cpuPCC]);
  const memForecast = useMemo(() => forecast(memory, trafficChangePercent, traffic.change, memPCC), [memory, trafficChangePercent, traffic.change, memPCC]);
  const diskForecast = useMemo(() => forecast(disk, trafficChangePercent, traffic.change, diskPCC), [disk, trafficChangePercent, traffic.change, diskPCC]);

  // Provisioning (PCC-weighted)
  const cpuProvisioning = provisionGoal - cpuForecast.high * cpuPCC;
  const memProvisioning = provisionGoal - memForecast.high * memPCC;
  const diskProvisioning = provisionGoal - diskForecast.high * diskPCC;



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

  const diskBarData = useMemo(() => [
    { category: "Observed Low", value: round(disk.low), color: "#134FC9" },
    { category: "Observed Average", value: round(disk.avg), color: "#134FC9" },
    { category: "Observed High", value: round(disk.high), color: "#134FC9" },
    { category: "Forecast Low", value: round(diskForecast.low), color: getResourceColor(diskForecast.low) },
    { category: "Forecast Average", value: round(diskForecast.avg), color: getResourceColor(diskForecast.avg) },
    { category: "Forecast High", value: round(diskForecast.high), color: getResourceColor(diskForecast.high) },
  ], [disk, diskForecast]);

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

  const diskTableData = useMemo(() => {
    if (!diskByHost.data?.records || !metrics) return [];
    return diskByHost.data.records.map((r) => {
      const pcc = num(r["Pearson Correlation Coefficient"]);
      const obs = { low: num(r["Observed Disk Free Low"]), avg: num(r["Observed Disk Free Avg"]), high: num(r["Observed Disk Free High"]), change: num(r["diskFree.PercentChange"]) };
      const fc = forecastForHost(obs, trafficChangePercent, traffic.change, pcc);
      return { "Host Name": r["Host Name"] as string, "PCC": round(pcc), "Observed Disk Free Low": round(obs.low), "Observed Disk Free Avg": round(obs.avg), "Observed Disk Free High": round(obs.high), "Forecast Disk Free Low": round(fc.low), "Forecast Disk Free Avg": round(fc.avg), "Forecast Disk Free High": round(fc.high), Provisioning: round(provisionGoal - fc.high) };
    });
  }, [diskByHost.data, trafficChangePercent, traffic.change, metrics, provisionGoal]);

  const handleSaveSettings = () => {
    setTopN(tempTopN);
    setProvisionGoal(tempProvisionGoal);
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
    const diskMap = new Map(diskTableData.map((r) => [r["Host Name"], r]));
    const hosts = Array.from(new Set([...cpuMap.keys(), ...memMap.keys(), ...diskMap.keys()]));
    return hosts.map((h) => {
      const c = cpuMap.get(h);
      const m = memMap.get(h);
      const d = diskMap.get(h);
      const cpuCurrent = c ? c["Observed CPU High"] : 0;
      const cpuFc = c ? c["Forecast CPU High"] : 0;
      const memCurrent = m ? m["Observed MEM High"] : 0;
      const memFc = m ? m["Forecast MEM High"] : 0;
      const diskCurrent = d ? d["Observed Disk Free High"] : 0;
      const diskFc = d ? d["Forecast Disk Free High"] : 0;
      const daysToSat = (current: number, fc: number) => {
        if (fc <= current || fc <= 0) return Infinity;
        const ratePerDay = (fc - current) / (timeframeDays || 7);
        const gap = provisionGoal - current;
        return ratePerDay > 0 && gap > 0 ? Math.round(gap / ratePerDay) : Infinity;
      };
      const cpuDays = daysToSat(cpuCurrent, cpuFc);
      const memDays = daysToSat(memCurrent, memFc);
      const diskDays = daysToSat(diskCurrent, diskFc);
      const minDays = Math.min(cpuDays, memDays, diskDays);
      return {
        "Host Name": h,
        "CPU Current (%)": cpuCurrent,
        "CPU Days to Saturation": cpuDays === Infinity ? "—" : cpuDays,
        "MEM Current (%)": memCurrent,
        "MEM Days to Saturation": memDays === Infinity ? "—" : memDays,
        "Disk Current (%)": diskCurrent,
        "Disk Days to Saturation": diskDays === Infinity ? "—" : diskDays,
        "Earliest Saturation": minDays === Infinity ? "—" : `${minDays}d`,
        _minDays: minDays,
      };
    }).sort((a, b) => (a._minDays === Infinity ? 999999 : a._minDays) - (b._minDays === Infinity ? 999999 : b._minDays));
  }, [cpuTableData, memTableData, diskTableData, provisionGoal, timeframeDays]);

  // --- What-If Scenarios ---
  const scenarioResults = useMemo(() => {
    if (!metrics) return [];
    return scenarios.map((s) => {
      const cf = forecast(cpu, s.trafficPercent, traffic.change, cpuPCC);
      const mf = forecast(memory, s.trafficPercent, traffic.change, memPCC);
      const df = forecast(disk, s.trafficPercent, traffic.change, diskPCC);
      return {
        Scenario: s.name,
        "Traffic %": s.trafficPercent,
        "CPU High": round(cf.high),
        "CPU Prov.": round(provisionGoal - cf.high * cpuPCC),
        "MEM High": round(mf.high),
        "MEM Prov.": round(provisionGoal - mf.high * memPCC),
        "Disk High": round(df.high),
        "Disk Prov.": round(provisionGoal - df.high * diskPCC),
      };
    });
  }, [scenarios, metrics, cpu, memory, disk, traffic.change, cpuPCC, memPCC, diskPCC, provisionGoal]);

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
    const cpuDisk = computePCC(analytics.cpuArr, analytics.diskArr);
    const memDisk = computePCC(analytics.memArr, analytics.diskArr);
    return {
      trafficCpu: analytics.cpu.pcc,
      trafficMem: analytics.mem.pcc,
      trafficDisk: analytics.disk.pcc,
      cpuMem,
      cpuDisk,
      memDisk,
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
      disk: decompose(analytics.diskArr),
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
    const diskMap = new Map(diskTableData.map((r) => [r["Host Name"], r]));
    for (const rule of alertRules) {
      for (const host of allHosts) {
        const c = cpuMap.get(host);
        const m = memMap.get(host);
        const d = diskMap.get(host);
        let value = 0;
        if (rule.metric === "Forecast CPU High") value = c ? c["Forecast CPU High"] : 0;
        else if (rule.metric === "Forecast MEM High") value = m ? m["Forecast MEM High"] : 0;
        else if (rule.metric === "Forecast Disk High") value = d ? d["Forecast Disk Free High"] : 0;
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
  }, [alertRules, cpuTableData, memTableData, diskTableData]);

  // --- Baselines ---
  const saveBaseline = useCallback(() => {
    if (!metrics || !baselineName.trim()) return;
    setBaselines((prev) => [...prev, {
      id: Date.now(), name: baselineName.trim(), timestamp: new Date().toLocaleString(),
      cpuHigh: round(cpu.high), memHigh: round(memory.high), diskHigh: round(disk.high),
      cpuPCC: round(cpuPCC), memPCC: round(memPCC), diskPCC: round(diskPCC),
    }]);
    setBaselineName("");
  }, [baselineName, metrics, cpu.high, memory.high, disk.high, cpuPCC, memPCC, diskPCC]);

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
        disk: pccDesc(analytics.disk.pcc, "Disk"),
      },
      rSquared: {
        cpu: r2Desc(analyticsExtras.cpu.rSquared, "CPU"),
        mem: r2Desc(analyticsExtras.mem.rSquared, "Memory"),
        disk: r2Desc(analyticsExtras.disk.rSquared, "Disk"),
      },
      elasticity: {
        cpu: elastDesc(analyticsExtras.cpu.elasticity, "CPU"),
        mem: elastDesc(analyticsExtras.mem.elasticity, "Memory"),
        disk: elastDesc(analyticsExtras.disk.elasticity, "Disk"),
      },
      lag: {
        cpu: lagDesc(analytics.cpu.pcc, analytics.cpu.lagPCC15m, analytics.cpu.lagPCC30m, analytics.cpu.lagPCC1h, "CPU"),
        mem: lagDesc(analytics.mem.pcc, analytics.mem.lagPCC15m, analytics.mem.lagPCC30m, analytics.mem.lagPCC1h, "Memory"),
        disk: lagDesc(analytics.disk.pcc, analytics.disk.lagPCC15m, analytics.disk.lagPCC30m, analytics.disk.lagPCC1h, "Disk"),
      },
      distribution: {
        traffic: distDesc(analytics.traffic as any, analyticsExtras.traffic.cv, "Traffic"),
        cpu: distDesc(analytics.cpu, analyticsExtras.cpu.cv, "CPU"),
        mem: distDesc(analytics.mem, analyticsExtras.mem.cv, "Memory"),
        disk: distDesc(analytics.disk, analyticsExtras.disk.cv, "Disk"),
      },
    };
  }, [analytics, analyticsExtras, metrics]);

  // ── AI data: computed only for the active open tab ──
  const aiData = useMemo((): AIInsightsData | null => {
    if (!aiOpen || !activeTabKey) return null;
    switch (activeTabKey) {
      case "overview":
        return analyzeOverview({ cpuFcHigh: cpuForecast.high, memFcHigh: memForecast.high, diskFcHigh: diskForecast.high, cpuProv: cpuProvisioning, memProv: memProvisioning, diskProv: diskProvisioning, cpuPCC, memPCC, diskPCC, provGoal: provisionGoal, trafficPct: trafficChangePercent, cpuChange: cpu.change, memChange: memory.change, diskChange: disk.change });
      case "forecast-breakdown":
        return analyzeForecastBreakdown({ cpuObsHigh: cpu.high, cpuFcHigh: cpuForecast.high, cpuFcPct: cpuForecast.percentChange, memObsHigh: memory.high, memFcHigh: memForecast.high, memFcPct: memForecast.percentChange, diskObsHigh: disk.high, diskFcHigh: diskForecast.high, diskFcPct: diskForecast.percentChange });
      case "metrics-observed":
        return analyzeMetricsObserved({ cpuLow: cpu.low, cpuAvg: cpu.avg, cpuHigh: cpu.high, cpuChange: cpu.change, memLow: memory.low, memAvg: memory.avg, memHigh: memory.high, memChange: memory.change, diskLow: disk.low, diskAvg: disk.avg, diskHigh: disk.high, diskChange: disk.change, trafficChange: traffic.change });
      case "metrics-forecast":
        return analyzeMetricsForecast({ cpuFcLow: cpuForecast.low, cpuFcAvg: cpuForecast.avg, cpuFcHigh: cpuForecast.high, cpuFcPct: cpuForecast.percentChange, memFcLow: memForecast.low, memFcAvg: memForecast.avg, memFcHigh: memForecast.high, memFcPct: memForecast.percentChange, diskFcLow: diskForecast.low, diskFcAvg: diskForecast.avg, diskFcHigh: diskForecast.high, diskFcPct: diskForecast.percentChange, trafficPct: trafficChangePercent });
      case "top-cpu":
        return analyzeTopHosts({ resource: "CPU", tableData: cpuTableData as any[], fcHighKey: "Forecast CPU High", obsHighKey: "Observed CPU High" });
      case "top-memory":
        return analyzeTopHosts({ resource: "Memory", tableData: memTableData as any[], fcHighKey: "Forecast MEM High", obsHighKey: "Observed MEM High" });
      case "top-disk":
        return analyzeTopHosts({ resource: "Disk", tableData: diskTableData as any[], fcHighKey: "Forecast Disk Free High", obsHighKey: "Observed Disk Free High" });
      case "analytics": {
        if (!analytics || !analyticsExtras) return null;
        const lagBest = (pcc0: number, pcc15: number, pcc30: number, pcc1h: number) => { const m = Math.max(pcc0, pcc15, pcc30, pcc1h); return m === pcc0 ? "0m" : m === pcc15 ? "15m" : m === pcc30 ? "30m" : "1h"; };
        return analyzeAnalytics({ cpuPCC: analytics.cpu.pcc, memPCC: analytics.mem.pcc, diskPCC: analytics.disk.pcc, cpuR2: analyticsExtras.cpu.rSquared, memR2: analyticsExtras.mem.rSquared, diskR2: analyticsExtras.disk.rSquared, cpuElast: analyticsExtras.cpu.elasticity, memElast: analyticsExtras.mem.elasticity, diskElast: analyticsExtras.disk.elasticity, cpuLagBest: lagBest(analytics.cpu.pcc, analytics.cpu.lagPCC15m, analytics.cpu.lagPCC30m, analytics.cpu.lagPCC1h), memLagBest: lagBest(analytics.mem.pcc, analytics.mem.lagPCC15m, analytics.mem.lagPCC30m, analytics.mem.lagPCC1h), diskLagBest: lagBest(analytics.disk.pcc, analytics.disk.lagPCC15m, analytics.disk.lagPCC30m, analytics.disk.lagPCC1h), cpuCV: analyticsExtras.cpu.cv, memCV: analyticsExtras.mem.cv, diskCV: analyticsExtras.disk.cv, cpuP99: analytics.cpu.p99, memP99: analytics.mem.p99, diskP99: analytics.disk.p99 });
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
        return analyzeWhatIf({ scenarios: scenarioResults.map(s => ({ name: s.Scenario, trafficPct: s["Traffic %"], cpuHigh: s["CPU High"], memHigh: s["MEM High"], diskHigh: s["Disk High"], cpuProv: s["CPU Prov."], memProv: s["MEM Prov."], diskProv: s["Disk Prov."] })) });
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
        return trendData ? analyzeTrend({ cpuSlope: trendData.cpu.trendSlope, cpuVol: trendData.cpu.residualStd, cpuStart: trendData.cpu.trendStart, cpuEnd: trendData.cpu.trendEnd, memSlope: trendData.mem.trendSlope, memVol: trendData.mem.residualStd, memStart: trendData.mem.trendStart, memEnd: trendData.mem.trendEnd, diskSlope: trendData.disk.trendSlope, diskVol: trendData.disk.residualStd, diskStart: trendData.disk.trendStart, diskEnd: trendData.disk.trendEnd, trafficSlope: trendData.traffic.trendSlope, trafficVol: trendData.traffic.residualStd }) : null;
      case "capacity-report": {
        const under = rightSizingData.filter(r => r.Status === "Under-Provisioned").length;
        const over = rightSizingData.filter(r => r.Status === "Over-Provisioned").length;
        const optimal = rightSizingData.filter(r => r.Status === "Optimal").length;
        const atRisk30 = saturationData.filter(r => r._minDays !== Infinity && (r._minDays as number) <= 30).length;
        const warning90 = saturationData.filter(r => r._minDays !== Infinity && (r._minDays as number) > 30 && (r._minDays as number) <= 90).length;
        return analyzeCapacityReport({ cpuObsHigh: cpu.high, cpuFcHigh: cpuForecast.high, cpuProv: cpuProvisioning, cpuPCC, memObsHigh: memory.high, memFcHigh: memForecast.high, memProv: memProvisioning, memPCC, diskObsHigh: disk.high, diskFcHigh: diskForecast.high, diskProv: diskProvisioning, diskPCC, under, over, optimal, atRisk30, warning90, alertViolations: alertViolations.length, trafficPct: trafficChangePercent, provGoal: provisionGoal, hostsAnalyzed: activeHosts.length });
      }
      case "baselines":
        return analyzeBaselines({ baselines: baselines.map(b => ({ name: b.name, cpuHigh: b.cpuHigh, memHigh: b.memHigh, diskHigh: b.diskHigh })), cpuNow: cpu.high, memNow: memory.high, diskNow: disk.high });
      case "alert-rules": {
        const violationHosts = [...new Set(alertViolations.map(v => v.host))];
        const affectedResources = [...new Set(alertRules.map(r => r.metric.replace("Forecast ", "").replace("Observed ", "").replace(" High", "")))];
        return analyzeAlertRules({ ruleCount: alertRules.length, violationCount: alertViolations.length, violationHosts, affectedResources });
      }
      default: return null;
    }
  }, [aiOpen, activeTabKey, cpuForecast, memForecast, diskForecast, cpuProvisioning, memProvisioning, diskProvisioning, cpuPCC, memPCC, diskPCC, provisionGoal, trafficChangePercent, cpu, memory, disk, traffic, cpuTableData, memTableData, diskTableData, analytics, analyticsExtras, saturationData, scenarioResults, rightSizingData, heatmapData, correlationMatrix, trendData, baselines, alertRules, alertViolations, activeHosts.length]);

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

  const diskColumns = useMemo(() => [
    { id: "hostName", header: "Host Name", accessor: "Host Name" },
    { id: "pcc", header: "PCC", accessor: "PCC", columnType: "number" as const, thresholds: pccThresholds("PCC") },
    { id: "obsLow", header: "Observed Disk Free Low", accessor: "Observed Disk Free Low", columnType: "number" as const, thresholds: resourceThresholds("Observed Disk Free Low") },
    { id: "obsAvg", header: "Observed Disk Free Avg", accessor: "Observed Disk Free Avg", columnType: "number" as const, thresholds: resourceThresholds("Observed Disk Free Avg") },
    { id: "obsHigh", header: "Observed Disk Free High", accessor: "Observed Disk Free High", columnType: "number" as const, thresholds: resourceThresholds("Observed Disk Free High") },
    { id: "fcLow", header: "Forecast Disk Free Low", accessor: "Forecast Disk Free Low", columnType: "number" as const, thresholds: resourceThresholds("Forecast Disk Free Low") },
    { id: "fcAvg", header: "Forecast Disk Free Avg", accessor: "Forecast Disk Free Avg", columnType: "number" as const, thresholds: resourceThresholds("Forecast Disk Free Avg") },
    { id: "fcHigh", header: "Forecast Disk Free High", accessor: "Forecast Disk Free High", columnType: "number" as const, thresholds: resourceThresholds("Forecast Disk Free High") },
    { id: "prov", header: "Provisioning", accessor: "Provisioning", columnType: "number" as const, thresholds: PROVISIONING_THRESHOLDS },
  ], []);

  return (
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
          <Button variant="default" onClick={() => { setTempTopN(topN); setTempProvisionGoal(provisionGoal); setTempTrafficMetric(trafficMetric); setTempTabConfig([...tabConfig]); setSettingsOpen(true); }}>
            <Button.Prefix><SettingIcon /></Button.Prefix>
          </Button>
        </div>
        </Flex>
      </div>

      <Flex flexDirection="column" padding={16} gap={16}>

      {/* Help Modal */}
      <Modal title="Traffic Analyzer — Help & Formulas" show={helpOpen} onDismiss={() => setHelpOpen(false)} size="large">
        <div style={{ padding: 16, maxHeight: "70vh", overflowY: "auto", fontSize: 13, lineHeight: 1.6 }}>
          <h3 style={{ marginTop: 0 }}>Overview</h3>
          <p>
            The Traffic Analyzer for Infrastructure correlates <strong>network traffic</strong> (measured via <code>{trafficMetric}</code>, configurable in Settings) with <strong>CPU</strong>, <strong>Memory</strong>, and <strong>Disk</strong> resource usage to forecast how infrastructure will respond to future traffic changes. Use the <strong>Traffic Percentage slider</strong> to simulate a traffic increase (e.g., +50%) and see how each resource is projected to respond.
          </p>

          <h3>Filters</h3>
          <ul>
            <li><strong>Traffic Percentage Slider</strong> — Simulates a traffic increase/decrease. All forecast values update dynamically.</li>
            <li><strong>Host Group</strong> — Filter hosts by host group. Selecting a group restricts the Host dropdown to hosts in that group.</li>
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
          <p><strong>Forecast High</strong> — Gauge charts showing forecasted high resource usage with provisioning headroom. <strong>Observed Traffic Analysis</strong> — Shows how observed traffic changes cascade to CPU, Memory, and Disk (weighted by PCC).</p>

          <h4>Forecast Breakdown</h4>
          <p>Horizontal bar charts comparing observed (blue) vs. forecasted (green) values for each resource. Threshold bands: green (0–80%), yellow (80–90%), red (90–100%).</p>

          <h4>Metrics — Observed / Forecast</h4>
          <p>Single-value tiles for all raw metrics: Low, Average, High, and % Change for Traffic, CPU, Memory, and Disk.</p>

          <h4>Top Impacted Entities (CPU / Memory / Disk)</h4>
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
              <tr><td style={{ padding: 4 }}>Disk</td><td style={{ padding: 4 }}><code>dt.host.disk.free</code></td></tr>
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
          <Flex flexDirection="column" gap={4}>
            <Strong>Provisioning Goal (%)</Strong>
            <NumberInput value={tempProvisionGoal} onChange={(val) => setTempProvisionGoal(val ?? DEFAULT_PROVISION_GOAL)} min={1} max={100} />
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

      {isLoading && <LoadingState />}

      <Tabs selectedIndex={activeTabIndex} onChange={(idx) => setActiveTabIndex(idx)}>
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
                <Heading level={6}>Disk Free</Heading>
                <Flex gap={8}>
                  <MetricCard label="% Change" value={diskForecast.percentChange} unit="%" color={getChangeColor(diskForecast.percentChange)} bordered style={{ flex: 1, maxWidth: "none", width: "auto" }} />
                  <MetricCard label="PCC" value={diskPCC} color={getPccColor(diskPCC)} bordered style={{ flex: 1, maxWidth: "none", width: "auto" }} />
                </Flex>
                <Flex gap={8} alignItems="stretch">
                  <div style={{ flex: 1, border: TILE_BORDER, borderRadius: 10, padding: 8, background: TILE_BG, boxShadow: TILE_SHADOW }}>
                    <GaugeChart value={round(diskForecast.high * diskPCC)} max={100} unit="percent" height={180}>
                      <GaugeChart.Label>Disk Free</GaugeChart.Label>
                      <GaugeChart.ColorRule comparator="greater-or-equal" matchValue={0} color="#00D26A" />
                      <GaugeChart.ColorRule comparator="greater-or-equal" matchValue={80} color="#FCD53F" />
                      <GaugeChart.ColorRule comparator="greater-or-equal" matchValue={90} color="#F8312F" />
                      <GaugeChart.ThresholdIndicator value={80} showIndicator color="#FCD53F" />
                      <GaugeChart.ThresholdIndicator value={90} showIndicator color="#F8312F" />
                    </GaugeChart>
                  </div>
                  <div style={{ flex: 1, border: TILE_BORDER, borderRadius: 10, padding: 8, display: "flex", alignItems: "center", textAlign: "center", background: TILE_BG, boxShadow: TILE_SHADOW }}>
                    <div style={{ width: "100%", height: 80 }}>
                      <SingleValue data={round(diskProvisioning)} label="Disk Provisioning" unit="%" color={getProvisioningColor(diskProvisioning)} />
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
              <MetricCard label="Disk Free Change" value={disk.change * diskPCC} unit="%" color={getChangeColor(disk.change * diskPCC)} bordered style={{ flex: 1, maxWidth: "none" }} />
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

            <Heading level={6}>Disk Free Observed (Blue) vs Forecast (Green)</Heading>
            <CategoricalBarChart data={diskBarData} height={250} layout="horizontal">
              <CategoricalBarChart.Legend hidden />
              <CategoricalBarChart.ValueAxis label="%" max={100} />
              <CategoricalBarChart.ThresholdIndicator data={{ min: 0, max: 80 }} color="#00D26A" />
              <CategoricalBarChart.ThresholdIndicator data={{ min: 80, max: 90 }} color="#FCD53F" />
              <CategoricalBarChart.ThresholdIndicator data={{ min: 90, max: 100 }} color="#F8312F" />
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
            <Heading level={6}>Disk Free</Heading>
            <Flex gap={8} flexWrap="wrap">
              <MetricCard label="Disk Free Low" value={disk.low} unit="%" color={getResourceColor(disk.low)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Disk Free Avg" value={disk.avg} unit="%" color={getResourceColor(disk.avg)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Disk Free High" value={disk.high} unit="%" color={getResourceColor(disk.high)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Disk Free Change" value={disk.change} unit="%" color={getChangeColor(disk.change)} bordered style={{ flex: 1, maxWidth: "none" }} />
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
            <Heading level={6}>Disk Free</Heading>
            <Flex gap={8} flexWrap="wrap">
              <MetricCard label="Disk Free Low" value={diskForecast.low} unit="%" color={getResourceColor(diskForecast.low)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Disk Free Avg" value={diskForecast.avg} unit="%" color={getResourceColor(diskForecast.avg)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="Disk Free High" value={diskForecast.high} unit="%" color={getResourceColor(diskForecast.high)} bordered style={{ flex: 1, maxWidth: "none" }} />
              <MetricCard label="% Change (High)" value={diskForecast.percentChange} unit="%" color={getChangeColor(diskForecast.percentChange)} bordered style={{ flex: 1, maxWidth: "none" }} />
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
        <Tab key={tc.id} title="Top Impacted Entities - Disk">
          <Flex flexDirection="column" gap={16} paddingTop={16}>
            {aiPanel}
            <Heading level={6}>Disk Free % by Host - Top {topN} (sorted by Pearson Correlation)</Heading>
            {diskByHost.isLoading ? <LoadingState /> : (
              <DataTable data={diskTableData} columns={diskColumns} sortable resizable columnSizing={diskColSizing} onColumnSizingChange={setDiskColSizing}>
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
                  <MetricCard label="Disk PCC" value={analytics.disk.pcc} color={analytics.disk.pcc >= 0.5 ? GREEN : analytics.disk.pcc >= 0.3 ? YELLOW : RED} bordered style={{ flex: 1, maxWidth: "none" }} />
                </Flex>
                {execSummaries && (
                  <InsightBox>
                    <strong>What this means:</strong> PCC measures how closely each resource moves with traffic (0 = no relationship, 1 = moves in lockstep).
                    <ul style={{ margin: "6px 0 0 0", paddingLeft: 20 }}>
                      <li>{execSummaries.correlation.cpu}</li>
                      <li>{execSummaries.correlation.mem}</li>
                      <li>{execSummaries.correlation.disk}</li>
                    </ul>
                  </InsightBox>
                )}

                <Heading level={6}>R² — Variance Explained by Traffic</Heading>
                <Flex gap={8} flexWrap="wrap">
                  <MetricCard label="CPU R²" value={analyticsExtras.cpu.rSquared} color={analyticsExtras.cpu.rSquared >= 0.5 ? GREEN : analyticsExtras.cpu.rSquared >= 0.25 ? YELLOW : RED} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Memory R²" value={analyticsExtras.mem.rSquared} color={analyticsExtras.mem.rSquared >= 0.5 ? GREEN : analyticsExtras.mem.rSquared >= 0.25 ? YELLOW : RED} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Disk R²" value={analyticsExtras.disk.rSquared} color={analyticsExtras.disk.rSquared >= 0.5 ? GREEN : analyticsExtras.disk.rSquared >= 0.25 ? YELLOW : RED} bordered style={{ flex: 1, maxWidth: "none" }} />
                </Flex>
                {execSummaries && (
                  <InsightBox>
                    <strong>What this means:</strong> R² tells you what percentage of a resource's ups and downs can be attributed to traffic.
                    <ul style={{ margin: "6px 0 0 0", paddingLeft: 20 }}>
                      <li>{execSummaries.rSquared.cpu}</li>
                      <li>{execSummaries.rSquared.mem}</li>
                      <li>{execSummaries.rSquared.disk}</li>
                    </ul>
                  </InsightBox>
                )}

                <Heading level={6}>Elasticity — Resource Sensitivity to Traffic</Heading>
                <Flex gap={8} flexWrap="wrap">
                  <MetricCard label="CPU Elasticity" value={analyticsExtras.cpu.elasticity} color={Math.abs(analyticsExtras.cpu.elasticity) > 1 ? RED : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Memory Elasticity" value={analyticsExtras.mem.elasticity} color={Math.abs(analyticsExtras.mem.elasticity) > 1 ? RED : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Disk Elasticity" value={analyticsExtras.disk.elasticity} color={Math.abs(analyticsExtras.disk.elasticity) > 1 ? RED : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                </Flex>
                {execSummaries && (
                  <InsightBox>
                    <strong>What this means:</strong> Elasticity shows how much a resource amplifies traffic changes. A value of 2× means the resource grows twice as fast as traffic.
                    <ul style={{ margin: "6px 0 0 0", paddingLeft: 20 }}>
                      <li>{execSummaries.elasticity.cpu}</li>
                      <li>{execSummaries.elasticity.mem}</li>
                      <li>{execSummaries.elasticity.disk}</li>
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
                <Heading level={6}>Disk — PCC at Time Offsets</Heading>
                <Flex gap={8} flexWrap="wrap">
                  <MetricCard label="No Lag (0m)" value={analytics.disk.pcc} color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Lag +15min" value={analytics.disk.lagPCC15m} color="#4589FF" bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Lag +30min" value={analytics.disk.lagPCC30m} color="#78A9FF" bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Lag +1h" value={analytics.disk.lagPCC1h} color="#A6C8FF" bordered style={{ flex: 1, maxWidth: "none" }} />
                </Flex>
                {execSummaries && (
                  <InsightBox>
                    <strong>What this means:</strong> Lag correlation tells you how quickly each resource reacts to traffic changes. Sometimes impact isn't immediate — it shows up minutes or hours later.
                    <ul style={{ margin: "6px 0 0 0", paddingLeft: 20 }}>
                      <li>{execSummaries.lag.cpu}</li>
                      <li>{execSummaries.lag.mem}</li>
                      <li>{execSummaries.lag.disk}</li>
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
                <Heading level={6}>Disk Free</Heading>
                <Flex gap={8} flexWrap="wrap">
                  <MetricCard label="Min" value={analytics.disk.min} unit="%" color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="P95" value={analytics.disk.p95} unit="%" color={analytics.disk.p95 >= 90 ? RED : analytics.disk.p95 >= 80 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="P99" value={analytics.disk.p99} unit="%" color={analytics.disk.p99 >= 90 ? RED : analytics.disk.p99 >= 80 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Max" value={analytics.disk.max} unit="%" color={analytics.disk.max >= 90 ? RED : analytics.disk.max >= 80 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Std Dev" value={analytics.disk.stdDev} color={BLUE} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="CV" value={analyticsExtras.disk.cv} color={analyticsExtras.disk.cv > 0.3 ? RED : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                  <MetricCard label="Skewness" value={analytics.disk.skew} color={Math.abs(analytics.disk.skew) > 1 ? RED : Math.abs(analytics.disk.skew) > 0.5 ? YELLOW : GREEN} bordered style={{ flex: 1, maxWidth: "none" }} />
                </Flex>
                {execSummaries && <InsightBox>{execSummaries.distribution.disk}</InsightBox>}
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
                    { id: "diskCurr", header: "Disk Current (%)", accessor: "Disk Current (%)", columnType: "number" as const, thresholds: resourceThresholds("Disk Current (%)") },
                    { id: "diskDays", header: "Disk Days to Sat.", accessor: "Disk Days to Saturation" },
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
                  { id: "diskH", header: "Disk High", accessor: "Disk High", columnType: "number" as const, thresholds: resourceThresholds("Disk High") },
                  { id: "diskP", header: "Disk Prov.", accessor: "Disk Prov.", columnType: "number" as const, thresholds: PROVISIONING_THRESHOLDS },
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
                      <th style={{ padding: 12 }}>Disk</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      { label: "Traffic", values: [1, correlationMatrix.trafficCpu, correlationMatrix.trafficMem, correlationMatrix.trafficDisk] },
                      { label: "CPU", values: [correlationMatrix.trafficCpu, 1, correlationMatrix.cpuMem, correlationMatrix.cpuDisk] },
                      { label: "Memory", values: [correlationMatrix.trafficMem, correlationMatrix.cpuMem, 1, correlationMatrix.memDisk] },
                      { label: "Disk", values: [correlationMatrix.trafficDisk, correlationMatrix.cpuDisk, correlationMatrix.memDisk, 1] },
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
                {(["cpu", "mem", "disk", "traffic"] as const).map((key) => {
                  const data = trendData[key];
                  const label = key === "cpu" ? "CPU" : key === "mem" ? "Memory" : key === "disk" ? "Disk" : "Traffic";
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
                  <div>Disk:   Observed High=<span style={{ color: getResourceColor(disk.high) }}>{round(disk.high)}%</span>  →  Forecast High=<span style={{ color: getResourceColor(diskForecast.high) }}>{round(diskForecast.high)}%</span>  |  Headroom=<span style={{ color: getProvisioningColor(diskProvisioning) }}>{round(diskProvisioning)}%</span></div>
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
                    "Disk High (then)": b.diskHigh,
                    "Disk High (now)": round(disk.high),
                    "Disk Δ": round(disk.high - b.diskHigh),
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
                    { id: "diskThen", header: "Disk (then)", accessor: "Disk High (then)", columnType: "number" as const },
                    { id: "diskNow", header: "Disk (now)", accessor: "Disk High (now)", columnType: "number" as const },
                    { id: "diskD", header: "Disk Δ", accessor: "Disk Δ", columnType: "number" as const, thresholds: [{ comparator: "greater-than" as const, value: 0, backgroundColor: RED, color: "#000" }, { comparator: "less-than-or-equal-to" as const, value: 0, backgroundColor: GREEN, color: "#000" }] },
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
                    {["Forecast CPU High", "Forecast MEM High", "Forecast Disk High", "Observed CPU High", "Observed MEM High"].map((m) => (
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
      </Tabs>
      </Flex>
    </Flex>
  );
};
