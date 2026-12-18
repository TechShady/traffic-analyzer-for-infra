# Traffic Analyzer for Infrastructure — User Guide

## Overview

Traffic Analyzer for Infrastructure is a Dynatrace App that correlates network traffic growth with host-level resource utilization — CPU, memory, and disk — to forecast how your infrastructure will respond to future load changes. It pulls live telemetry from the Dynatrace Metrics and DQL APIs, applies a Pearson Correlation Coefficient model to each resource, and projects forward using a traffic scenario you control with a slider. The result is a data-driven view of which hosts and resource types are most at risk as traffic grows, where headroom exists, and what actions to take before saturation occurs.

The app is designed for infrastructure engineers and capacity planners who need to answer two questions: "Which of my hosts will saturate first if traffic increases by X%?" and "How much runway do I have before I need to provision more capacity?"

---

## Getting Started

1. Open the app from the Dynatrace App Hub or your tenant's app launcher.
2. Select a **Host Group** (optional) to filter the host list.
3. Select one or more **Hosts** to analyze, or leave both selectors empty to analyze all hosts visible in the selected group.
   Host and host-group selectors use Smartscape host nodes and require Smartscape read access. Query errors are shown; if a selected host group cannot be resolved, analysis is paused rather than silently using all hosts. Host tables show the Smartscape ID if a host name is unavailable.
4. Choose a **Timeframe** (1–365 days). A longer window gives the correlation model more data to work with and produces more stable PCC values.
5. Use the **Traffic Percentage** dropdown to simulate a traffic increase (e.g., +50%). All forecast values update immediately.
6. Open **Settings** (⚙ gear icon) to configure AI features, provisioning goal, Top N, traffic metric, and tab visibility.

---

## Interface Overview

| Control | Location | Description |
|---|---|---|
| Traffic % slider | Top bar | Simulates a traffic increase/decrease. All forecast values update dynamically. |
| Host Group selector | Top bar | Filters the Host dropdown to hosts in the chosen group. |
| Host selector | Top bar | Selects specific hosts. Empty = all hosts in the selected group (or all hosts if no group). |
| Timeframe picker | Top bar | Analysis window (1–365 days). All metrics and entity tables use this range. |
| Settings (⚙) | Top-right | Opens the Settings modal for AI features, provisioning goal, Top N, traffic metric, and tab configuration. |
| Help (?) | Top-right | Opens this help reference and formula documentation. The **📄 User Guide** download button appears at the top of the Help panel header. |

---

## Settings Reference

Open the **Settings** modal (⚙ icon) to configure the following.

### AI Features

The **AI FEATURES** section groups the two AI analysis modes, each controlled by an independent toggle. Both default to OFF.

#### AI Assist

**AI Assist** provides rule-based, deterministic analysis derived entirely from live Dynatrace data already loaded in the current view. When enabled, an **✦ AI Assist** button appears in the toolbar of every tab. Clicking it opens an insights panel showing:

- **Summary** — A one-paragraph overview of the current capacity posture for that tab's data.
- **Insights** — Color-coded findings checked against infrastructure best practices: 🔴 Critical, ⚠️ Warning, 📊 Info, ✅ Good.
- **Recommendations** — Actionable next steps ranked by impact: High, Medium, Low.

AI Assist runs entirely in the browser with zero network latency — no external API is called. The analysis updates automatically when you change the traffic scenario or filters, and closes when you click the button again. You can export any AI Assist report to PDF using the document icon in the panel header.

#### Dynatrace Intelligence (tab-aware)

**Dynatrace Intelligence** sends the current tab's context data to **Davis CoPilot** and returns a generative, narrative analysis. When enabled, a **Dynatrace Intelligence** button appears alongside the AI Assist button. Each tab produces a distinct, tailored prompt — switching tabs while the panel is open automatically re-fires the analysis with a prompt focused on what that tab actually shows.

Requirements:
- The Dynatrace tenant must have Davis CoPilot enabled.
- The app requires the `davis-copilot:conversations:execute` OAuth scope.
- Expect 2–5 seconds of latency per analysis call.

All 17 tabs are supported with tab-specific prompts. If the scope is missing or CoPilot is unavailable, an error message appears in the panel.

### Provisioning Goal

The utilization threshold (default **80%**) at which a resource is considered provisioned. Provisioning headroom is calculated as:

```
Provisioning = Goal% − (Forecast High × PCC)
```

Green values indicate available headroom; red values indicate the forecast exceeds the goal.

### Top N

Maximum number of hosts shown in the per-entity tables (Top Impacted Entities tabs). Default is **100**. Increase this if you want to see more hosts, or reduce it to focus on the most impacted.

### Traffic Metric

The Dynatrace metric key used as the traffic proxy. Default is `dt.host.cpu.system`. You can substitute any host-level timeseries metric available in your tenant (e.g., a network throughput metric).

### Tab Visibility

Each of the 17 tabs can be shown or hidden, and reordered using the up/down arrows. Changes take effect when you click **Save**. Hidden tabs are excluded from the tab bar but retain their configuration.

---

## Key Concepts

### Pearson Correlation Coefficient (PCC)

PCC measures the linear relationship between a resource metric (CPU, memory, or disk) and the traffic metric, on a scale from −1 to +1.

```
PCC = (n·ΣXY − ΣX·ΣY) / √[(n·ΣX² − (ΣX)²) × (n·ΣY² − (ΣY)²)]
```

Where X = resource values, Y = traffic values, n = number of data points.

| PCC range | Meaning | Color |
|---|---|---|
| ≥ 0.5 | Strong correlation | Green |
| 0.3 – 0.5 | Moderate correlation | Yellow |
| < 0.3 | Weak correlation | Red |

A high PCC means the resource tracks traffic closely — a traffic increase will predictably drive that resource up. A low PCC means the resource is driven by other factors; forecasts for weakly-correlated resources are dampened accordingly.

### Observed Metrics

For each resource, the timeseries is split at the median to compute:

- **Low Average** = mean of data points below the median
- **Median (Average)** = mean of all data points
- **High Average** = mean of data points above the median
- **% Change** = `100 × (High Avg − Low Avg) / Low Avg`

### Capacity Forecast

Forecasts project resource usage at a given traffic scenario, weighted by PCC so that weakly-correlated resources are not over-projected:

```
Ratio = Resource % Change / Traffic % Change
Factor = 1 + (Traffic Slider % × PCC × Ratio) / 100
Forecast Value = Observed Value × Factor
```

**Forecast % Change:**

```
Forecast % Change = 100 × (Forecast High − Observed High) / Observed High × PCC
```

### Provisioning Headroom

How much margin remains before the resource hits the configured provisioning goal:

```
Provisioning = Goal% − (Forecast High × PCC)
```

Positive = capacity available (green). Negative = projected to exceed goal (red).

### Traffic Scenario Slider

The Traffic Percentage control simulates a hypothetical future traffic level relative to the observed high. Setting it to +100% means you are asking "what happens if traffic doubles?". All forecast values, gauge charts, tables, and AI analysis respond to this value in real time.

---

## Tab Reference

### Overview

The Overview tab is the primary at-a-glance capacity dashboard. The **Forecast High** section shows three gauge charts — one each for CPU, Memory, and Disk — displaying the forecasted high utilization for the selected traffic scenario. Each gauge is color-banded at 0–80% (green), 80–90% (yellow), and 90–100% (red), with threshold markers. A provisioning tile alongside each gauge shows the headroom (or overrun) against your configured goal.

The **Observed Traffic Analysis** strip below the gauges shows how observed traffic changes cascade to each resource, weighted by PCC, giving you a quick read on which resources respond most strongly to traffic shifts.

### Forecast Breakdown

Forecast Breakdown presents horizontal bar charts comparing observed (blue) vs. forecasted (green) values for CPU, Memory, and Disk at the selected traffic scenario. The bar backgrounds are banded in the same green/yellow/red threshold bands as the gauges. This tab is useful for spotting whether any resource is already in the warning or critical zone before any traffic growth is applied.

### Metrics - Observed

A tile grid showing the raw observed metric values: Low, Average, High, and % Change for Traffic, CPU, Memory, and Disk. Use this tab to understand the baseline behavior of your infrastructure over the selected timeframe without any forecast applied.

### Metrics - Forecast

The same tile grid structure as Metrics - Observed, but showing the forecast values at the current traffic scenario slider position. Comparing this tab to Metrics - Observed gives a clear picture of what the traffic increase adds to each resource.

### Top Impacted Entities - CPU

A per-host table sorted by PCC (highest correlation first) showing the hosts most affected by traffic changes in terms of CPU utilization. Each row includes observed low/average/high, PCC, forecasted values, and provisioning headroom. Column values are color-coded with the same thresholds used in the gauge charts. The **Top N** setting controls the maximum number of rows shown.

### Top Impacted Entities - Memory

The same structure as the CPU entity table, focused on memory utilization. Hosts are ranked by PCC to surface those whose memory usage tracks traffic most closely and will therefore be most affected by a traffic increase.

### Top Impacted Entities - Disk

The same structure as the CPU and Memory entity tables, focused on disk free space. Note that disk is measured as free space (lower is worse), so the forecast represents how much free space shrinks as traffic increases.

### Analytics

The Analytics tab surfaces advanced statistical metrics beyond the basic low/average/high breakdown:

- **R² (R-Squared)** — `R² = PCC²`. The proportion of resource variance explained by traffic. PCC = 0.7 → R² = 0.49, meaning traffic explains 49% of the resource's variation.
- **Elasticity** — `Elasticity = Resource % Change / Traffic % Change`. Values above 1 mean the resource scales faster than traffic (bottleneck risk). Values at or below 1 are healthy.
- **Lag Correlation** — PCC computed at time offsets (0, +15 min, +30 min, +1 h) to detect whether a resource responds to traffic with a delay. If lag PCC > instant PCC, the resource has a delayed response.
- **Percentiles (P95, P99)** — Better than averages for capacity planning because they capture peak behavior.
- **Standard Deviation (StdDev)** — `σ = √[Σ(xᵢ − μ)² / n]`. Measures spread/volatility around the mean.
- **Coefficient of Variation (CV)** — `CV = StdDev / Mean`. CV > 0.3 indicates high variability (red); CV ≤ 0.3 is stable (green).
- **Skewness** — `Skew = Σ[(xᵢ − μ) / σ]³ / n`. |Skew| > 1 is highly skewed (red); 0.5–1 is moderately skewed (yellow); ≤ 0.5 is approximately symmetric (green).

### Saturation Countdown

Saturation Countdown shows how many days remain before each resource is projected to hit the configured provisioning goal, based on the current traffic growth trend extrapolated forward. This is useful for planning provisioning timelines: hosts with short countdowns need attention now; hosts with long countdowns can be addressed later.

### What-If Scenarios

What-If Scenarios lets you define named traffic scenarios (e.g., Low = +50%, Expected = +100%, Peak = +200%) and compare the forecasted resource impact side-by-side. You can add custom scenarios with any traffic percentage and delete ones you no longer need. This tab is most useful for capacity review meetings where multiple growth projections need to be compared.

### Right-Sizing

Right-Sizing identifies hosts that are over-provisioned — where actual utilization remains low even under the traffic scenario — and suggests where capacity could be reclaimed. The analysis uses the same PCC-weighted forecast model as the rest of the app, so hosts with low PCC (traffic does not drive their utilization) are treated conservatively. This tab complements Saturation Countdown: one shows where you need more capacity, the other shows where you may have too much.

### Host Heatmap

Host Heatmap displays a grid of host tiles (honeycomb or grid layout) colored by their forecasted resource utilization at the current traffic scenario. The heatmap gives a fleet-level view at a glance: green tiles are healthy, yellow are approaching the warning zone, and red are at or above the provisioning goal. Clicking a tile selects that host for deeper analysis in the other tabs.

### Correlation Matrix

Correlation Matrix shows a table of PCC values across all hosts and resource types simultaneously. The matrix makes it easy to identify which hosts have consistently high or low correlation across all three resources, and which resource (CPU, memory, or disk) is most tightly coupled to traffic across the fleet.

### Trend Analysis

Trend Analysis plots resource utilization timeseries over the selected timeframe alongside the traffic metric, making the correlation relationship visually apparent. Overlaid trend lines show the direction and slope of each resource's trajectory. This tab is useful for validating the PCC values: you should see the resource and traffic lines moving together for high-PCC hosts.

### Capacity Report

Capacity Report is a one-page executive summary of the infrastructure capacity posture across all resources at the current traffic scenario. It is designed for sharing with stakeholders who need a clear, printable overview without the interactive detail of the other tabs. Use the **Print to PDF** button to generate a clean PDF — only the report content prints, not the full page chrome.

### Baselines

Baselines lets you capture the current metric state as a named snapshot (e.g., "Pre-Migration Baseline", "Q4 Peak Baseline"). Saved baselines appear as reference lines in the metrics views, making it easy to track whether resource utilization has drifted up or down relative to a known-good state. This tab is particularly valuable for change management: capture a baseline before a major deployment and compare against it afterward.

### Alert Rules

Alert Rules lets you define threshold-based rules against any forecast metric. Each rule specifies a metric (e.g., Forecast CPU High), a comparator (> or <), and a threshold value. Rules with breached thresholds are highlighted in red. This provides a lightweight early-warning layer on top of the forecast model, surfacing which hosts are projected to exceed their alert thresholds at the current traffic scenario before you need to check Dynatrace alerting.

---

## Glossary

| Term | Definition |
|---|---|
| PCC | Pearson Correlation Coefficient. Measures linear relationship between traffic and a resource on a −1 to +1 scale. |
| Forecast | Projected resource value at the simulated traffic scenario, weighted by PCC. |
| Provisioning Goal | Configurable utilization ceiling (default 80%) above which a resource is considered at risk. |
| Provisioning Headroom | Goal% minus forecasted utilization. Positive = safe. Negative = over goal. |
| Elasticity | Resource % Change divided by Traffic % Change. Values above 1 indicate the resource grows faster than traffic. |
| R² | PCC squared. The proportion of resource variance explained by traffic. |
| CV | Coefficient of Variation. StdDev / Mean. Normalized measure of volatility. |
| Traffic Metric | The Dynatrace metric key used as the traffic proxy (configurable; default `dt.host.cpu.system`). |
| Observed High | Mean of all data points above the median for the selected timeframe. |
| Forecast High | Observed High multiplied by the forecast factor at the current traffic scenario. |
| Davis CoPilot | Dynatrace's generative AI engine. Used by the Dynatrace Intelligence feature. |
| AI Assist | Rule-based, deterministic local analysis. No external API calls. Zero latency. |
| Dynatrace Intelligence | Generative analysis via Davis CoPilot. Requires `davis-copilot:conversations:execute` scope. 2–5s latency. |
| Saturation | The point at which a resource reaches or exceeds its provisioning goal under the current traffic scenario. |
| Top N | Maximum number of hosts shown in per-entity tables. Configurable in Settings. |
| Lag Correlation | PCC computed at time offsets to detect whether a resource responds to traffic with a delay. |
