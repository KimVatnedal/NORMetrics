#!/usr/bin/env bun
/**
 * UpdateSubstrateMetrics.ts
 *
 * Orchestrerer alle datakilder og oppdaterer Substrate NOR-Common-Metrics dataset.
 *
 * Usage:
 *   bun run UpdateSubstrateMetrics.ts [--dry-run] [--category=Priser]
 *
 * Output:
 *   ${PROJECTS_DIR}/Substrate/Data/NOR-Common-Metrics/NOR-Common-Metrics.md
 *   ${PROJECTS_DIR}/Substrate/Data/NOR-Common-Metrics/nor-metrics-current.csv
 *   ${PROJECTS_DIR}/Substrate/Data/NOR-Common-Metrics/nor-metrics-historical.csv
 */

import { parseArgs } from "util";
import { existsSync, mkdirSync, writeFileSync, appendFileSync, readFileSync } from "fs";
import { join } from "path";
import { fetchSSBTable, TABLE_CONFIGS } from "./FetchSSBTable.ts";
import { fetchNorgesBankSeries, NB_SERIES } from "./FetchNorgesBankData.ts";
import { fetchAllEnergyData } from "./FetchEnergyData.ts";
import type { SSBSeriesData } from "./FetchSSBTable.ts";

// ============================================================================
// KONFIGURASJON
// ============================================================================

function expandPath(p: string): string {
  const home = process.env.HOME || "";
  return p.replace(/^\$\{?HOME\}?/, home).replace(/^~/, home);
}

const SUBSTRATE_PATH = join(
  expandPath(process.env.PROJECTS_DIR || join(process.env.HOME || "", "Documents/Projects")),
  "Substrate/Data/NOR-Common-Metrics"
);

// ============================================================================
// ALLE METRICS
// ============================================================================

// Hvilke SSB-konfigurasjoner som hentes per kjøring
const SSB_FETCH_KEYS = Object.keys(TABLE_CONFIGS);
const NB_FETCH_KEYS = Object.keys(NB_SERIES);

// ============================================================================
// FORMATERING
// ============================================================================

function formatValue(series: SSBSeriesData): string {
  if (series.latest?.value == null) return "N/A";
  const v = Number(series.latest.value);
  const unit = series.unit.toLowerCase();

  if (unit.includes("prosent") || unit.includes("%")) return `${v.toFixed(1)}%`;
  if (unit.includes("millioner nok")) return `${(v / 1000).toFixed(1)} mrd NOK`;
  if (unit.includes("nok per")) return `${v.toFixed(2)}`;
  if (unit.includes("øre/kwh")) return `${v.toFixed(1)} øre/kWh`;
  if (unit.includes("indeks")) return `${v.toFixed(1)}`;
  if (unit.includes("1000 person")) return `${v.toFixed(0)}K`;
  if (unit.includes("antall")) return `${(v / 1000).toFixed(0)}K`;
  return `${v.toFixed(2)}`;
}

function trendArrow(series: SSBSeriesData): string {
  return series.trends["1y"]?.direction || "→";
}

function formatTrendValue(t: { pctChange: number; trendUnit: "pct" | "pp" }): string {
  const sign = t.pctChange >= 0 ? "+" : "";
  return t.trendUnit === "pp"
    ? `${sign}${t.pctChange.toFixed(2)}pp`
    : `${sign}${t.pctChange.toFixed(1)}%`;
}

function yoyChange(series: SSBSeriesData): string {
  const t = series.trends["1y"];
  if (!t) return "N/A";
  return formatTrendValue(t);
}

// ============================================================================
// KATEGORISORTERING
// ============================================================================

const CATEGORY_ORDER = [
  "Nasjonalregnskap",
  "Priser",
  "Arbeidsmarked",
  "Boligmarked",
  "Pengepolitikk",
  "Finansmarked",
  "Penge og kreditt",
  "Utenrikshandel",
  "Petroleum",
  "Kraft og vannmagasiner",
  "Shipping",
  "Offentlige finanser",
  "Demografi",
];

// ============================================================================
// GENERER MARKDOWN
// ============================================================================

function generateMarkdown(
  results: Map<string, SSBSeriesData>,
  timestamp: string
): string {
  const byCategory = new Map<string, SSBSeriesData[]>();

  for (const series of results.values()) {
    if (!byCategory.has(series.category)) {
      byCategory.set(series.category, []);
    }
    byCategory.get(series.category)!.push(series);
  }

  let md = `# NOR-Common-Metrics
**Oppdatert:** ${timestamp}
**Kilder:** SSB PxWeb API v2, Norges Bank, NVE, Nordpool, FRED
**Metrics:** ${results.size} indikatorer

---

## Snapshot

| Kategori | Indikator | Verdi | 1Y endring | Trend |
|----------|-----------|-------|------------|-------|
`;

  // Snapshot-tabell
  for (const cat of CATEGORY_ORDER) {
    const series = byCategory.get(cat) || [];
    for (const s of series) {
      md += `| ${cat} | ${s.name} | ${formatValue(s)} | ${yoyChange(s)} | ${trendArrow(s)} |\n`;
    }
  }

  md += `\n---\n\n## Detaljer per kategori\n\n`;

  // Detaljert per kategori
  for (const cat of CATEGORY_ORDER) {
    const series = byCategory.get(cat);
    if (!series?.length) continue;

    md += `### ${cat}\n\n`;
    md += `| Indikator | Verdi | Siste periode | 10Å | 5Å | 2Å | 1Å |\n`;
    md += `|-----------|-------|---------------|-----|----|----|----|\n`;

    for (const s of series) {
      const t = (y: "10y" | "5y" | "2y" | "1y") => {
        const trend = s.trends[y];
        if (!trend) return "—";
        return formatTrendValue(trend);
      };
      md += `| ${s.name} | ${formatValue(s)} | ${s.latest?.period || "—"} | ${t("10y")} | ${t("5y")} | ${t("2y")} | ${t("1y")} |\n`;
    }
    md += "\n";
  }

  md += `---\n*Generert av NORMetrics skill*\n`;
  return md;
}

// ============================================================================
// GENERER CSV
// ============================================================================

function generateCurrentCSV(results: Map<string, SSBSeriesData>): string {
  const lines = ["metric_id,metric_name,category,value,unit,period,source,trend_1y,trend_5y"];
  for (const [id, s] of results) {
    const v = s.latest?.value ?? "";
    const t1 = s.trends["1y"]?.pctChange.toFixed(2) ?? "";
    const t5 = s.trends["5y"]?.pctChange.toFixed(2) ?? "";
    lines.push(`${id},"${s.name}","${s.category}",${v},"${s.unit}",${s.latest?.period || ""},"${s.tableId}",${t1},${t5}`);
  }
  return lines.join("\n");
}

function generateHistoricalCSVRow(
  timestamp: string,
  results: Map<string, SSBSeriesData>
): string {
  const lines: string[] = [];
  for (const [id, s] of results) {
    if (s.latest?.value !== null && s.latest?.value !== undefined) {
      lines.push(`${timestamp},${id},${s.latest.value},${s.latest.period}`);
    }
  }
  return lines.join("\n");
}

// ============================================================================
// HOVED-FUNKSJON
// ============================================================================

async function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      "dry-run": { type: "boolean", default: false },
      category: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    console.log(`
UpdateSubstrateMetrics.ts — Oppdater NOR-Common-Metrics Substrate-dataset

Usage:
  bun run UpdateSubstrateMetrics.ts [--dry-run] [--category=Priser]

Options:
  --dry-run          Ikke skriv til fil, bare vis status
  --category=NAME    Hent kun én kategori
  -h, --help         Vis hjelp

Environment:
  FRED_API_KEY       Nødvendig for Brent crude og BDI
  PROJECTS_DIR       Override for prosjektsti (standard: ~/Documents/Projects)
`);
    process.exit(0);
  }

  const timestamp = new Date().toISOString().replace("T", " ").split(".")[0];
  const results = new Map<string, SSBSeriesData>();

  // --- SSB-tabeller ---
  console.error("Henter SSB-data...");
  for (const key of SSB_FETCH_KEYS) {
    if (values.category && TABLE_CONFIGS[key]?.category !== values.category) continue;
    console.error(`  SSB: ${key}...`);
    const data = await fetchSSBTable(key);
    if (data) results.set(key, data);
    await new Promise((r) => setTimeout(r, 600)); // 30 req/min = 2s, men vi er generøse
  }

  // --- Norges Bank ---
  console.error("Henter Norges Bank-data...");
  for (const key of NB_FETCH_KEYS) {
    if (values.category && NB_SERIES[key]?.category !== values.category) continue;
    console.error(`  NB: ${key}...`);
    const data = await fetchNorgesBankSeries(key);
    if (data) results.set(`NB_${key}`, data);
    await new Promise((r) => setTimeout(r, 300));
  }

  // --- Energi, marked, FRED ---
  if (!values.category || ["Kraft og vannmagasiner", "Petroleum", "Finansmarked", "Shipping"].includes(values.category)) {
    console.error("Henter energi- og markedsdata...");
    const energyData = await fetchAllEnergyData();
    for (const [key, data] of Object.entries(energyData)) {
      if (data) results.set(key, data);
    }
  }

  console.error(`\nFerdig: ${results.size} metrics hentet.`);

  if (values["dry-run"]) {
    console.log("Dry-run: viser snapshot\n");
    for (const [id, s] of results) {
      console.log(`  ${id.padEnd(40)} ${formatValue(s).padEnd(15)} ${s.latest?.period || ""}`);
    }
    return;
  }

  // Skriv til Substrate
  if (!existsSync(SUBSTRATE_PATH)) {
    mkdirSync(SUBSTRATE_PATH, { recursive: true });
    console.error(`Opprettet: ${SUBSTRATE_PATH}`);
  }

  const mdPath = join(SUBSTRATE_PATH, "NOR-Common-Metrics.md");
  const currentCsvPath = join(SUBSTRATE_PATH, "nor-metrics-current.csv");
  const historicalCsvPath = join(SUBSTRATE_PATH, "nor-metrics-historical.csv");

  writeFileSync(mdPath, generateMarkdown(results, timestamp), "utf-8");
  console.error(`Skrevet: ${mdPath}`);

  writeFileSync(currentCsvPath, generateCurrentCSV(results), "utf-8");
  console.error(`Skrevet: ${currentCsvPath}`);

  const histRow = generateHistoricalCSVRow(new Date().toISOString(), results);
  if (!existsSync(historicalCsvPath)) {
    writeFileSync(historicalCsvPath, "fetch_timestamp,metric_id,value,period\n" + histRow + "\n", "utf-8");
  } else {
    appendFileSync(historicalCsvPath, histRow + "\n", "utf-8");
  }
  console.error(`Oppdatert: ${historicalCsvPath}`);

  console.error("\n✅ NOR-Common-Metrics oppdatert.");
}

main();
