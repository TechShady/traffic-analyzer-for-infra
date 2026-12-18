# Traffic Analyzer for Infrastructure — Architecture & Design

## Tech Stack

| Layer | Technology |
|---|---|
| App framework | Dynatrace App SDK (`@dynatrace-sdk/*`) |
| UI components | Strato (`@dynatrace/strato-components`, `@dynatrace/strato-components-preview`) |
| Language | TypeScript + React (functional components, hooks) |
| Data access | DQL via `useDql` hook; Metrics v2 via `useMetricsV2` hook |
| AI (rule-based) | In-browser, zero-latency analysis — no external calls |
| AI (generative) | Davis CoPilot via `@dynatrace-sdk/client-davis-copilot` |
| Build | Node.js (requires `NODE_OPTIONS=--max-old-space-size=32768`) |
| Linting/Types | TypeScript strict, `ui/tsconfig.json` |

---

## Repository Layout

```
traffic-analyzer-for-infra/
├── ui/
│   ├── app/
│   │   ├── pages/
│   │   │   ├── TrafficAnalyzer.tsx      # Main page component (all tab rendering, modals, state)
│   │   │   └── TrafficAnalyzer.css      # Page-level styles
│   │   ├── components/
│   │   │   ├── AIAssist.tsx             # Rule-based AI insights panel, button, context, PDF export
│   │   │   └── DynatraceIntelligence.tsx # Davis CoPilot generative AI panel, hook, button
│   │   ├── queries.ts                   # DQL query builders, metric parsers, PCC/forecast math
│   │   └── index.tsx                    # App entry point
│   └── tsconfig.json
├── USER_GUIDE.md
├── DESIGN.md
└── app.config.json                      # Tenant credentials — never commit or push
```

---

## Tab Structure

Tabs are defined as a static array at the top of `TrafficAnalyzer.tsx`:

```typescript
const TAB_DEFINITIONS = [
  { id: "overview",           title: "Overview" },
  { id: "forecast-breakdown", title: "Forecast Breakdown" },
  { id: "metrics-observed",   title: "Metrics - Observed" },
  { id: "metrics-forecast",   title: "Metrics - Forecast" },
  { id: "top-cpu",            title: "Top Impacted Entities - CPU" },
  { id: "top-memory",         title: "Top Impacted Entities - Memory" },
  { id: "top-disk",           title: "Top Impacted Entities - Disk" },
  { id: "analytics",          title: "Analytics" },
  { id: "saturation",         title: "Saturation Countdown" },
  { id: "what-if",            title: "What-If Scenarios" },
  { id: "right-sizing",       title: "Right-Sizing" },
  { id: "host-heatmap",       title: "Host Heatmap" },
  { id: "correlation-matrix", title: "Correlation Matrix" },
  { id: "trend-analysis",     title: "Trend Analysis" },
  { id: "capacity-report",    title: "Capacity Report" },
  { id: "baselines",          title: "Baselines" },
  { id: "alert-rules",        title: "Alert Rules" },
];
```

Each tab can be shown/hidden and reordered by the user via Settings. The runtime tab configuration is stored in `tabConfig` state (a `TabConfig[]` array persisted to localStorage). The active tab is tracked by `activeTabIndex` (integer); the active tab id string is derived as:

```typescript
const visibleTabIds = useMemo(
  () => tabConfig.filter(tc => tc.visible).map(tc => tc.id),
  [tabConfig]
);
const activeTabKey = visibleTabIds[activeTabIndex] ?? "";
```

`activeTabKey` is the canonical identifier used by the DTI tab-awareness system to know which prompt to fire.

### TabConfig Interface

```typescript
interface TabConfig {
  id: string;
  visible: boolean;
}

const DEFAULT_TAB_CONFIG: TabConfig[] = TAB_DEFINITIONS.map((t) => ({
  id: t.id,
  visible: true,
}));
```

---

## Data Model

### MetricsData

Parsed from a single DQL query that returns a timeseries split at the median for all four metrics (traffic, CPU, memory, disk).

```typescript
interface MetricsData {
  trafficLow: number;
  trafficMedian: number;
  trafficHigh: number;
  trafficChange: number;
  cpuLow: number;
  cpuMedian: number;
  cpuHigh: number;
  cpuChange: number;
  memLow: number;
  memMedian: number;
  memHigh: number;
  memChange: number;
  diskLow: number;
  diskMedian: number;
  diskHigh: number;
  diskChange: number;
}
```

`cpuChange = 100 × (cpuHigh − cpuLow) / cpuLow` (same formula for all resources and traffic).

### AnalyticsData

Parsed from a separate DQL analytics query that computes per-resource statistical metrics.

```typescript
interface AnalyticsData {
  cpuPCC: number;
  memPCC: number;
  diskPCC: number;
  cpuStdDev: number;
  memStdDev: number;
  diskStdDev: number;
  cpuP95: number;
  cpuP99: number;
  memP95: number;
  memP99: number;
  diskP95: number;
  diskP99: number;
  cpuSkewness: number;
  memSkewness: number;
  diskSkewness: number;
  cpuElasticity: number;
  memElasticity: number;
  diskElasticity: number;
  cpuLagPCC: number[];   // [0min, +15min, +30min, +1h]
  memLagPCC: number[];
  diskLagPCC: number[];
}
```

### ForecastData

Not a stored interface — derived inline via the `forecast()` helper from `queries.ts`:

```typescript
// In queries.ts
function forecast(
  observed: { low: number; avg: number; high: number; change: number },
  trafficChange: number,
  trafficData: { change: number },
  pcc: number
): { low: number; avg: number; high: number; percentChange: number }
```

The forecast factor is computed as:

```
Ratio = observed.change / trafficData.change
Factor = 1 + (trafficChange × pcc × Ratio) / 100
Forecast Value = observed.value × Factor
```

---

## DQL / Metrics API Queries

All queries are built in `ui/app/queries.ts` as pure functions that accept host filter arrays, timeframe days, and the traffic metric key. The queries are executed via the `useDql` React hook from `@dynatrace-sdk/react-hooks`.

### Key Query Builders

| Function | Purpose |
|---|---|
| `metricsQuery(hosts, days, trafficMetric)` | Single query returning timeseries low/avg/high for all four metrics |
| `cpuByHostQuery(hosts, topN, days, trafficMetric)` | Per-host CPU with PCC; returns top N sorted by PCC descending |
| `memoryByHostQuery(hosts, topN, days, trafficMetric)` | Per-host memory with PCC; returns top N sorted by PCC descending |
| `diskByHostQuery(hosts, topN, days, trafficMetric)` | Per-host disk free with PCC; returns top N sorted by PCC descending |
| `analyticsQuery(hosts, days, trafficMetric)` | Statistical metrics: StdDev, percentiles, skewness, elasticity, lag PCC |
| `hostListQuery()` | Distinct host names across the tenant |
| `hostGroupListQuery()` | Distinct host group names |
| `hostsForGroupQuery(groups)` | Host names filtered to the specified groups |

Parsed results are returned by `parseMetrics()` and `parseAnalytics()` which normalize DQL record shapes into typed interfaces.

---

## Correlation Calculation

Pearson Correlation Coefficient is computed in `computePCC()` in `queries.ts`:

```
PCC = (n·ΣXY − ΣX·ΣY) / √[(n·ΣX² − (ΣX)²) × (n·ΣY² − (ΣY)²)]
```

Where X = resource metric values (CPU %, memory %, disk free %) and Y = traffic metric values. The computation runs inside the DQL query using Dynatrace's built-in timeseries correlation functions, then is returned in the query result alongside the raw metric values.

Color thresholds:
- PCC ≥ 0.5 → green (strong correlation)
- 0.3 ≤ PCC < 0.5 → yellow (moderate)
- PCC < 0.3 → red (weak)

---

## Forecast Model

The forecast is a **linear scaling model weighted by PCC**. It does not use time-series regression in the traditional sense — instead it uses the observed relationship between traffic % change and resource % change over the selected timeframe, then applies that ratio to the simulated traffic increase, dampened by PCC.

```
Ratio  = Resource % Change / Traffic % Change
Factor = 1 + (TrafficSlider% × PCC × Ratio) / 100
Forecast Value = Observed Value × Factor
```

This design choice means:
- Resources with PCC = 1 are projected fully proportional to traffic.
- Resources with PCC = 0 are not projected at all (Factor = 1).
- Resources that vary faster than traffic (Ratio > 1) will project steeper.

Forecast % Change applies an additional PCC weighting to the change figure:

```
Forecast % Change = 100 × (ForecastHigh − ObservedHigh) / ObservedHigh × PCC
```

---

## AI Features Architecture

### AI Assist (`ui/app/components/AIAssist.tsx`)

AI Assist is a rule-based analysis engine that runs entirely in the browser. It produces structured output (`AIAssistData`) containing a summary, color-coded insights, and prioritized recommendations.

```typescript
export type InsightSeverity = "good" | "warning" | "critical" | "info";

export type AIAssistData = {
  summary: string;
  insights: InsightItem[];
  recommendations: RecommendationItem[];
};
```

Key exports:
- `AIAssistPanel` — Renders the panel with animated word-by-word streaming effect, PDF export, and close button.
- `AIAssistButton` — Pill button that toggles the panel open/closed.
- `AIAssistContext` — React context carrying `{ open, close }` for child components.
- `useAIAssist(analysisFn)` — Hook that calls `analysisFn()` (only when `open === true`) and returns the rendered panel node. The caller supplies the analysis function; the hook memoizes it against the `open` flag.
- `ensureStyles()` — Injects shared CSS once into `<head>`. Called by both button and panel.
- `exportPDF(data, title)` — Opens a new window, writes a print-ready HTML page, and calls `window.print()`.

The `MarkdownContent` component renders lightweight markdown (headings, bold, bullet lists, tables) with the same word-streaming animation, making Davis CoPilot responses render cleanly alongside AI Assist content.

### Dynatrace Intelligence (`ui/app/components/DynatraceIntelligence.tsx`)

Dynatrace Intelligence sends a structured prompt to Davis CoPilot via the `@dynatrace-sdk/client-davis-copilot` client and renders the response through the shared `AIAssistPanel`.

#### Tab-Awareness Design

DTI is tab-aware: switching tabs while the panel is open automatically re-fires the analysis with a prompt tailored to that tab's data. The mechanism:

1. `DTIntelligenceContext` carries `{ open, close, activeTabKey }` — the active tab id string is threaded through context from `TrafficAnalyzer.tsx`.
2. `useDTIntelligence` hook tracks the last fetched tab key in `prevTabKeyRef`. On every render, if `open === true` and `activeTabKey !== prevTabKeyRef.current`, it clears the previous analysis and fires a new API call.
3. `fetchedRef` prevents double-firing on the initial mount; `prevTabKeyRef` prevents re-firing when the same tab is active.

```typescript
// Deduplication logic inside useDTIntelligence
if (fetchedRef.current && activeTabKey === prevTabKeyRef.current) return;
fetchedRef.current = true;
prevTabKeyRef.current = activeTabKey;
```

When the panel is closed (`open = false`), both refs are reset so the next open fires a fresh call for whatever tab is active at that moment.

#### Prompt Building

Each tab supplies a distinct prompt to `buildDTPrompt()` via a 17-case switch on `activeTabKey`. The prompt includes:
- A natural-language task statement focused on what that tab shows.
- A structured `contextData` string with the relevant metric values, PCC, host counts, and filter state.

The Davis CoPilot client call:

```typescript
davisCopilotClient.recommenderConversation({
  body: {
    text,
    context: [{ type: "supplementary", value: contextData }],
    annotations: { "origin-app": "my.traffic.analyzer.infra.app" },
  },
})
```

The response text is parsed as JSON into `AIAssistData`. If JSON parsing fails (CoPilot returned prose instead of structured JSON), the raw text is placed into `summary` with empty insights and recommendations arrays.

#### Required Scope

The app requires the `davis-copilot:conversations:execute` OAuth scope. If the scope is absent, the API call rejects and an error panel is displayed.

### Settings Integration

In `TrafficAnalyzer.tsx`, both AI features are gated by settings toggles persisted to `localStorage`:

- `dtIntelligenceEnabled` — controls DTI visibility. Key: `"tafi-dt-intelligence-enabled"`.
- AI Assist is available on every tab via the AI Insights button when the AI Assist toggle is enabled.

The `DTIntelligenceContext.Provider` wraps the entire page and receives `activeTabKey` at line 728 so the tab-aware firing works regardless of which tab is rendering.

---

## Color Thresholds Reference

| Metric | Green | Yellow | Red |
|---|---|---|---|
| Resource usage | < 80% | 80–90% | ≥ 90% |
| PCC | ≥ 0.5 | 0.3–0.5 | < 0.3 |
| % Change | ≤ 0% | 0–5% | ≥ 5% |
| Provisioning | ≥ 0 | — | < 0 |
| CV | ≤ 0.3 | — | > 0.3 |
| |Skew| | ≤ 0.5 | 0.5–1.0 | > 1.0 |
| Elasticity | ≤ 1 | — | > 1 |

---

## Data Sources

| Label | Metric Key |
|---|---|
| Traffic | Configurable (default `dt.host.cpu.system`) |
| CPU | `dt.host.cpu.usage` |
| Memory | `dt.host.memory.usage` |
| Disk | `dt.host.disk.free` |
