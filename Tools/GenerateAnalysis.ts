#!/usr/bin/env bun
/**
 * GenerateAnalysis.ts
 *
 * Genererer Norsk Økonomi Statusrapport fra NOR-Common-Metrics Substrate-data.
 * Kjør UpdateSubstrateMetrics.ts først for oppdaterte tall.
 *
 * Usage:
 *   bun run GenerateAnalysis.ts [--output=path/to/file.md]
 */

import { parseArgs } from "util";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "fs";
import { join } from "path";

const SUBSTRATE_PATH = join(
  process.env.PROJECTS_DIR || join(process.env.HOME || "", "Documents/Projects"),
  "Substrate/Data/NOR-Common-Metrics"
);

// ============================================================================
// LES SUBSTRATE-DATA
// ============================================================================

interface MetricRow {
  id: string;
  name: string;
  category: string;
  value: number | null;
  unit: string;
  period: string;
  source: string;
  trend1y: number | null;
  trend5y: number | null;
}

function loadMetrics(): MetricRow[] {
  const csvPath = join(SUBSTRATE_PATH, "nor-metrics-current.csv");
  if (!existsSync(csvPath)) {
    console.error(`Finner ikke ${csvPath} — kjør UpdateSubstrateMetrics.ts først`);
    process.exit(1);
  }

  const lines = readFileSync(csvPath, "utf-8").trim().split("\n").slice(1);
  return lines.map((line) => {
    const parts = line.match(/(".*?"|[^,]+)(?=,|$)/g) || [];
    const clean = (s?: string) => (s || "").replace(/^"|"$/g, "").trim();
    return {
      id: clean(parts[0]),
      name: clean(parts[1]),
      category: clean(parts[2]),
      value: parts[3] ? parseFloat(clean(parts[3])) || null : null,
      unit: clean(parts[4]),
      period: clean(parts[5]),
      source: clean(parts[6]),
      trend1y: parts[7] ? parseFloat(clean(parts[7])) || null : null,
      trend5y: parts[8] ? parseFloat(clean(parts[8])) || null : null,
    };
  });
}

// ============================================================================
// HJELPE-FUNKSJONER
// ============================================================================

function fmt(m: MetricRow): string {
  if (m.value === null) return "N/A";
  const v = m.value;
  const u = m.unit.toLowerCase();
  if (u.includes("prosent") || u.includes("%")) return `${v.toFixed(1)}%`;
  if (u.includes("mrd") || u.includes("milliarder")) return `${v.toFixed(1)} mrd NOK`;
  if (u.includes("nok per eur")) return `${v.toFixed(2)} NOK`;
  if (u.includes("nok per usd")) return `${v.toFixed(2)} NOK`;
  if (u.includes("øre/kwh")) return `${v.toFixed(1)} øre/kWh`;
  if (u.includes("indeks")) return `${v.toFixed(1)}`;
  return `${v.toFixed(2)}`;
}

function arrow(trend?: number | null): string {
  if (trend === null || trend === undefined) return "→";
  if (Math.abs(trend) < 1.5) return "→";
  return trend > 0 ? "↑" : "↓";
}

function pct(trend?: number | null): string {
  if (trend === null || trend === undefined) return "N/A";
  const sign = trend >= 0 ? "+" : "";
  return `${sign}${trend.toFixed(1)}%`;
}

function find(metrics: MetricRow[], ...ids: string[]): MetricRow | undefined {
  for (const id of ids) {
    const m = metrics.find((m) => m.id === id);
    if (m) return m;
  }
  return undefined;
}

function byCategory(metrics: MetricRow[], cat: string): MetricRow[] {
  return metrics.filter((m) => m.category === cat);
}

// ============================================================================
// RAPPORT-GENERERING
// ============================================================================

function generateReport(metrics: MetricRow[]): string {
  const now = new Date().toISOString().replace("T", " ").split(".")[0];

  // Nøkkelmetrics for sammendrag
  const bnp = find(metrics, "KNRMakroHov_BNP");
  const kpi = find(metrics, "14700_total");
  const kpiJae = find(metrics, "14700_jae");
  const ledighet = find(metrics, "13760_ledighet");
  const styringsrente = find(metrics, "NB_STYRINGSRENTE");
  const eurNok = find(metrics, "NB_EUR_NOK");
  const boligNasj = find(metrics, "OmsBorFriSalg_pris");
  const fyllingsgrad = find(metrics, "NVE_MAGASIN");
  const strom = find(metrics, "NORDPOOL_NO1");
  const brent = find(metrics, "BRENT_CRUDE");
  const osebx = find(metrics, "OSEBX");

  let md = `# Norsk Økonomi — Statusrapport

**Generert:** ${now}
**Dataperiode:** 10 år til nå
**Kilder:** SSB, Norges Bank, NVE, Nordpool, FRED

---

## Sammendrag

`;

  // Nøkkelfunn
  if (kpi) md += `- **Inflasjon (KPI)** er ${fmt(kpi)} (${pct(kpi.trend1y)} siste år) ${arrow(kpi.trend1y)}\n`;
  if (kpiJae) md += `- **KPI-JAE** (underliggende inflasjon) er ${fmt(kpiJae)} ${arrow(kpiJae.trend1y)}\n`;
  if (ledighet) md += `- **Arbeidsledighet (AKU)** på ${fmt(ledighet)} ${arrow(ledighet.trend1y)}\n`;
  if (bnp) md += `- **Fastlands-BNP** vokste ${pct(bnp.trend1y)} siste år ${arrow(bnp.trend1y)}\n`;
  if (styringsrente) md += `- **Styringsrente** er ${fmt(styringsrente)}\n`;
  if (eurNok) md += `- **EUR/NOK** er ${fmt(eurNok)} ${arrow(eurNok.trend1y)}\n`;
  if (fyllingsgrad) {
    md += `- **Vannmagasiner** er ${fmt(fyllingsgrad)} fulle`;
    const vsMedian = find(metrics, "NVE_MAGASIN_VS_MEDIAN");
    if (vsMedian?.value !== null && vsMedian?.value !== undefined) {
      const dev = vsMedian.value;
      md += ` (${dev >= 0 ? "+" : ""}${dev.toFixed(1)}pp vs. median)`;
    }
    md += "\n";
  }
  if (strom) md += `- **Strømpris NO1** er ${fmt(strom)}\n`;
  if (osebx) md += `- **Oslo Børs (OSEBX)** er ${fmt(osebx)} (${pct(osebx.trend1y)} siste år)\n`;

  md += `
---

## Nåsituasjon

| Kategori | Indikator | Verdi | 1Å endring | Trend |
|----------|-----------|-------|------------|-------|
`;

  const SNAPSHOT_IDS = [
    "KNRMakroHov_BNP", "14700_total", "14700_jae",
    "13760_ledighet", "13760_sysselsatte",
    "OmsBorFriSalg_pris", "NB_STYRINGSRENTE", "NB_EUR_NOK", "NB_USD_NOK",
    "NVE_MAGASIN", "NORDPOOL_NO1", "BRENT_CRUDE", "OSEBX",
    "08801_balanse",
  ];

  for (const id of SNAPSHOT_IDS) {
    const m = find(metrics, id);
    if (m) {
      md += `| ${m.category} | ${m.name} | ${fmt(m)} | ${pct(m.trend1y)} | ${arrow(m.trend1y)} |\n`;
    }
  }

  md += `
---

## Trendanalyse per kategori

`;

  // Alle kategorier
  const categories = [
    "Nasjonalregnskap",
    "Priser",
    "Arbeidsmarked",
    "Boligmarked",
    "Pengepolitikk",
    "Finansmarked",
    "Utenrikshandel",
    "Petroleum",
    "Kraft og vannmagasiner",
    "Shipping",
    "Demografi",
    "Penge og kreditt",
  ];

  for (const cat of categories) {
    const catMetrics = byCategory(metrics, cat);
    if (!catMetrics.length) continue;

    md += `### ${cat}\n\n`;
    md += `| Indikator | Nå | 5Å | 1Å |\n`;
    md += `|-----------|----|----|----|\n`;
    for (const m of catMetrics) {
      md += `| ${m.name} | ${fmt(m)} | ${pct(m.trend5y)} ${arrow(m.trend5y)} | ${pct(m.trend1y)} ${arrow(m.trend1y)} |\n`;
    }
    md += "\n";
  }

  md += `---

## Kryss-metrisk analyse

### Oljepris og norsk krone
`;

  if (brent && eurNok) {
    const oilTrend = brent.trend1y;
    const nokTrend = eurNok.trend1y;
    if (oilTrend !== null && nokTrend !== null) {
      const correlation = (oilTrend > 0 && nokTrend < 0) || (oilTrend < 0 && nokTrend > 0)
        ? "korrelerer negativt (sterkere krone ved høy oljepris — forventet)"
        : "avviker fra historisk mønster — undersøk videre";
      md += `Brent crude er ${fmt(brent)} (${pct(oilTrend)} siste år). EUR/NOK er ${fmt(eurNok)} (${pct(nokTrend)}). Disse ${correlation}.\n\n`;
    }
  }

  md += `### Pengepolitikk og boligmarked\n`;
  if (styringsrente && boligNasj) {
    md += `Styringsrente ${fmt(styringsrente)}. Boligpris nasjonalt ${fmt(boligNasj)} (${pct(boligNasj?.trend1y)} siste år). `;
    const rente = styringsrente.value || 0;
    const boligVekst = boligNasj.trend1y || 0;
    if (rente > 3.5 && boligVekst < 5) {
      md += `Høy rente ser ut til å dempe boligprisveksten.\n\n`;
    } else if (rente > 3.5 && boligVekst >= 5) {
      md += `Boligprisene holder seg sterke til tross for høy rente — etterspørselspress?\n\n`;
    } else {
      md += `Moderat rentenivå med normal prisvekst.\n\n`;
    }
  }

  md += `### Inflasjon og sentralbank
`;
  if (kpiJae && styringsrente) {
    const inf = kpiJae.value || 0;
    const rente = styringsrente.value || 0;
    md += `KPI-JAE er ${fmt(kpiJae)}, Norges Banks inflasjonsmål er 2%. `;
    if (inf > 2.5) {
      md += `Underliggende inflasjon over mål — peker mot vedvarende høy rente.\n\n`;
    } else if (inf < 1.5) {
      md += `Inflasjon under mål — rom for rentekutt.\n\n`;
    } else {
      md += `Inflasjon nær mål — stabil pengepolitikk forventet.\n\n`;
    }
  }

  md += `### Kraftsituasjon
`;
  if (fyllingsgrad && strom) {
    const fill = fyllingsgrad.value || 0;
    const price = strom.value || 0;
    md += `Fyllingsgrad ${fmt(fyllingsgrad)}, strømpris NO1 ${fmt(strom)}. `;
    if (fill < 50 && price > 50) {
      md += `Lav fyllingsgrad driver høye strømpriser — presser KPI-energikomponenten.\n\n`;
    } else if (fill > 70) {
      md += `God fyllingsgrad gir potensial for lave strømpriser.\n\n`;
    } else {
      md += `Normal kraftsituasjon.\n\n`;
    }
  }

  md += `---

## Mønstre og avvik

### Historiske ekstremer
`;

  const extremes: string[] = [];
  for (const m of metrics) {
    if (m.trend5y !== null && Math.abs(m.trend5y) > 50) {
      extremes.push(`- **${m.name}**: ${pct(m.trend5y)} over 5 år`);
    }
  }
  md += extremes.length ? extremes.join("\n") + "\n" : "Ingen ekstreme bevegelser detektert.\n";

  md += `
### Momentumskifter
`;

  const shifts: string[] = [];
  for (const m of metrics) {
    if (m.trend1y !== null && m.trend5y !== null) {
      const annualFiveYr = m.trend5y / 5;
      if (Math.abs(m.trend1y) > Math.abs(annualFiveYr) * 2.5 && Math.abs(m.trend1y) > 10) {
        shifts.push(`- **${m.name}**: Akselererer (1Å: ${pct(m.trend1y)} vs. 5Å snitt: ${(annualFiveYr).toFixed(1)}%/år)`);
      }
    }
  }
  md += shifts.length ? shifts.join("\n") + "\n" : "Ingen vesentlige momentumskifter.\n";

  md += `
---

## Anbefalte undersøkelser

1. **Arbeidsmarked vs. lønnspress** — Undersøk lønnsutvikling vs. KPI-JAE
2. **Boliglånsbelastning** — Husholdningsgjeld/inntekt ved styringsrente ${fmt(styringsrente || { value: null } as MetricRow)}
3. **Kraftbalanse** — Fyllingsgrad-utvikling mot sesongmønster
4. **Petroleumsinntekter** — Andel av statsbudsjettet vs. oljefondsregel (3%)
5. **NOK vs. handelspartnere** — TWI-utvikling og konkurranseevne

---

## Kilder

- **SSB PxWeb API v2** — Nasjonalregnskap, priser, arbeidsmarked, handel
- **Norges Bank API** — Valuta, renter, pengemengde
- **NVE Magasinstatistikk API** — Fyllingsgrad vannmagasiner
- **Nordpool dataportal** — Strømpris day-ahead
- **FRED (St. Louis Fed)** — Brent crude, Baltic Dry Index

---

*Rapport generert av NORMetrics skill — PAI*
`;

  return md;
}

// ============================================================================
// MAIN
// ============================================================================

async function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      output: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    console.log(`
GenerateAnalysis.ts — Generer norsk økonomirapport

Usage:
  bun run GenerateAnalysis.ts [--output=path/to/rapport.md]

Krever: nor-metrics-current.csv (kjør UpdateSubstrateMetrics.ts først)
`);
    process.exit(0);
  }

  const metrics = loadMetrics();
  console.error(`Leste ${metrics.length} metrics fra Substrate.`);

  const report = generateReport(metrics);

  if (values.output) {
    const dir = values.output.split("/").slice(0, -1).join("/");
    if (dir && !existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(values.output, report, "utf-8");
    console.error(`Rapport lagret: ${values.output}`);
  } else {
    console.log(report);
  }
}

main();
