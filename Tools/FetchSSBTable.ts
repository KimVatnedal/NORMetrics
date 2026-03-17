#!/usr/bin/env bun
/**
 * FetchSSBTable.ts
 *
 * Fetcher data fra SSB (Statistisk sentralbyrå) via PxWeb API v2.
 * Støtter json-stat2 format, per-tabell variabelmapping, og trendberegning.
 *
 * Usage:
 *   bun run FetchSSBTable.ts <tableId> [--periods=120] [--json]
 *   bun run FetchSSBTable.ts 14700 --periods=60
 *   bun run FetchSSBTable.ts --list
 *
 * Ingen API-nøkkel kreves. Rate limit: 30 queries/min.
 */

import { parseArgs } from "util";

const SSB_BASE = "https://data.ssb.no/api/pxwebapi/v2/tables";

// ============================================================================
// TYPER
// ============================================================================

interface SSBVariableFilter {
  code: string;
  values: string[];
  filter?: "item" | "top" | "from" | "range";
  filterValue?: string; // for top(N) -> "120"
}

interface SSBTableConfig {
  tableId: string;
  name: string;
  category: string;
  unit: string;
  frequency: "monthly" | "quarterly" | "annual";
  variables: SSBVariableFilter[];
  valueVariable: string; // hvilken variabel som er verdien (ContentsCode el.l.)
  timeVariable: string;  // vanligvis "Tid" eller "Kvartal"
  defaultPeriods: number;
  trendMode?: "pct" | "pp"; // "pp" for metrics already expressed as % (rates, ratios)
}

export interface SSBObservation {
  period: string;
  isoDate: string; // konvertert til ISO for trendberegning
  value: number | null;
}

export interface SSBSeriesData {
  tableId: string;
  name: string;
  category: string;
  unit: string;
  frequency: string;
  observations: SSBObservation[];
  latest: SSBObservation | null;
  trends: {
    "10y": TrendStat | null;
    "5y": TrendStat | null;
    "2y": TrendStat | null;
    "1y": TrendStat | null;
  };
}

export interface TrendStat {
  start: number;
  end: number;
  change: number;
  pctChange: number;
  direction: "↑" | "↓" | "→";
  trendUnit: "pct" | "pp";  // "pct" = relative %, "pp" = absolute percentage points
}

// ============================================================================
// TABELL-KONFIGURASJONER — alle norske SSB-tabeller
// ============================================================================

export const TABLE_CONFIGS: Record<string, SSBTableConfig> = {

  // --- NASJONALREGNSKAP ---

  "KNRMakroHov_BNP": {
    tableId: "09190",
    name: "BNP Fastlands-Norge (kvartal, SA, faste 2023-priser)",
    category: "Nasjonalregnskap",
    unit: "Millioner NOK (faste 2023-priser)",
    frequency: "quarterly",
    variables: [
      { code: "Makrost", values: ["bnpb.nr23_9fn"], filter: "item" },
      { code: "ContentsCode", values: ["FastePriserSesJust"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "40" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 40,
  },

  "KNRMakroHov_BNP_total": {
    tableId: "09190",
    name: "BNP Total (kvartal, SA, faste 2023-priser)",
    category: "Nasjonalregnskap",
    unit: "Millioner NOK (faste 2023-priser)",
    frequency: "quarterly",
    variables: [
      { code: "Makrost", values: ["bnpb.nr23_9"], filter: "item" },
      { code: "ContentsCode", values: ["FastePriserSesJust"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "40" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 40,
  },

  "KNRMakroHov_privat_forbruk": {
    tableId: "09190",
    name: "Privat konsum (kvartal, SA, faste 2023-priser)",
    category: "Nasjonalregnskap",
    unit: "Millioner NOK (faste 2023-priser)",
    frequency: "quarterly",
    variables: [
      { code: "Makrost", values: ["koh.nrpriv"], filter: "item" },
      { code: "ContentsCode", values: ["FastePriserSesJust"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "40" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 40,
  },

  // --- PRISER OG INFLASJON ---

  "14700_total": {
    tableId: "14700",
    name: "KPI Totalindeks (2025=100)",
    category: "Priser",
    unit: "Indeks (2025=100)",
    frequency: "monthly",
    variables: [
      { code: "VareTjenesteGrp", values: ["00"], filter: "item" },  // 00 = I alt
      { code: "ContentsCode", values: ["KpiIndMnd"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "120" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 120,
  },

  "14700_12mnd": {
    tableId: "14700",
    name: "KPI 12-måneders endring",
    category: "Priser",
    unit: "Prosent",
    frequency: "monthly",
    trendMode: "pp",
    variables: [
      { code: "VareTjenesteGrp", values: ["00"], filter: "item" },
      { code: "ContentsCode", values: ["Tolvmanedersendring"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "120" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 120,
  },

  "14700_energi": {
    tableId: "14700",
    name: "KPI Elektrisitet og brensel (12-mnd endring)",
    category: "Priser",
    unit: "Prosent",
    frequency: "monthly",
    trendMode: "pp",
    variables: [
      { code: "VareTjenesteGrp", values: ["04.5"], filter: "item" }, // Elektrisitet og brensel
      { code: "ContentsCode", values: ["Tolvmanedersendring"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "120" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 120,
  },

  // --- ARBEIDSMARKED ---

  "13760_ledighet": {
    tableId: "13760",
    name: "AKU Arbeidsledighetsrate (SA)",
    category: "Arbeidsmarked",
    unit: "Prosent av arbeidsstyrken",
    frequency: "monthly",
    trendMode: "pp",
    variables: [
      { code: "Kjonn", values: ["0"], filter: "item" },         // Begge kjønn
      { code: "Alder", values: ["15-74"], filter: "item" },
      { code: "Justering", values: ["S"], filter: "item" },     // Sesongjustert
      { code: "ContentsCode", values: ["ArbledProsArbstyrk"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "120" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 120,
  },

  "13760_sysselsatte": {
    tableId: "13760",
    name: "AKU Sysselsatte (1000 personer, SA)",
    category: "Arbeidsmarked",
    unit: "1000 personer",
    frequency: "monthly",
    variables: [
      { code: "Kjonn", values: ["0"], filter: "item" },
      { code: "Alder", values: ["15-74"], filter: "item" },
      { code: "Justering", values: ["S"], filter: "item" },
      { code: "ContentsCode", values: ["Sysselsatte"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "120" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 120,
  },

  "13760_arbeidsstyrke": {
    tableId: "13760",
    name: "AKU Arbeidsstyrkeprosent (SA)",
    category: "Arbeidsmarked",
    unit: "Prosent av befolkning",
    frequency: "monthly",
    trendMode: "pp",
    variables: [
      { code: "Kjonn", values: ["0"], filter: "item" },
      { code: "Alder", values: ["15-74"], filter: "item" },
      { code: "Justering", values: ["S"], filter: "item" },
      { code: "ContentsCode", values: ["ArbStyrkProsBefolkn"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "120" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 120,
  },

  // --- BOLIGMARKED ---

  "OmsBorFriSalg_pris": {
    tableId: "07221",
    name: "Boligprisindeks (hele landet, SA, 2015=100)",
    category: "Boligmarked",
    unit: "Indeks (2015=100)",
    frequency: "quarterly",
    variables: [
      { code: "Region", values: ["TOTAL"], filter: "item" },
      { code: "Boligtype", values: ["00"], filter: "item" },
      { code: "ContentsCode", values: ["SesJustBoligindeks"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "40" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 40,
  },

  "OmsBorFriSalg_oslo": {
    tableId: "07221",
    name: "Boligprisindeks Oslo med Bærum (SA, 2015=100)",
    category: "Boligmarked",
    unit: "Indeks (2015=100)",
    frequency: "quarterly",
    variables: [
      { code: "Region", values: ["001"], filter: "item" },
      { code: "Boligtype", values: ["00"], filter: "item" },
      { code: "ContentsCode", values: ["SesJustBoligindeks"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "40" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 40,
  },

  "OmsBorFriSalg_bergen": {
    tableId: "07221",
    name: "Boligprisindeks Bergen (SA, 2015=100)",
    category: "Boligmarked",
    unit: "Indeks (2015=100)",
    frequency: "quarterly",
    variables: [
      { code: "Region", values: ["003"], filter: "item" },
      { code: "Boligtype", values: ["00"], filter: "item" },
      { code: "ContentsCode", values: ["SesJustBoligindeks"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "40" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 40,
  },

  "OmsBorFriSalg_trondheim": {
    tableId: "07221",
    name: "Boligprisindeks Trondheim (SA, 2015=100)",
    category: "Boligmarked",
    unit: "Indeks (2015=100)",
    frequency: "quarterly",
    variables: [
      { code: "Region", values: ["004"], filter: "item" },
      { code: "Boligtype", values: ["00"], filter: "item" },
      { code: "ContentsCode", values: ["SesJustBoligindeks"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "40" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 40,
  },

  "OmsBorFriSalg_stavanger": {
    tableId: "07221",
    name: "Boligprisindeks Stavanger (SA, 2015=100)",
    category: "Boligmarked",
    unit: "Indeks (2015=100)",
    frequency: "quarterly",
    variables: [
      { code: "Region", values: ["002"], filter: "item" },
      { code: "Boligtype", values: ["00"], filter: "item" },
      { code: "ContentsCode", values: ["SesJustBoligindeks"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "40" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 40,
  },

  // --- UTENRIKSHANDEL ---

  "08801_balanse": {
    tableId: "08803",
    name: "Handelsbalanse varer (alle land)",
    category: "Utenrikshandel",
    unit: "Millioner NOK",
    frequency: "monthly",
    variables: [
      { code: "HovedVareStrommer", values: ["Hbtot"], filter: "item" },
      { code: "Land", values: ["00"], filter: "item" },
      { code: "ContentsCode", values: ["Verdi"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "120" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 120,
  },

  "08801_eksport": {
    tableId: "08803",
    name: "Vareeksport totalt (alle land)",
    category: "Utenrikshandel",
    unit: "Millioner NOK",
    frequency: "monthly",
    variables: [
      { code: "HovedVareStrommer", values: ["Etot"], filter: "item" },
      { code: "Land", values: ["00"], filter: "item" },
      { code: "ContentsCode", values: ["Verdi"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "120" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 120,
  },

  "08801_import": {
    tableId: "08803",
    name: "Vareimport totalt (alle land)",
    category: "Utenrikshandel",
    unit: "Millioner NOK",
    frequency: "monthly",
    variables: [
      { code: "HovedVareStrommer", values: ["Itot"], filter: "item" },
      { code: "Land", values: ["00"], filter: "item" },
      { code: "ContentsCode", values: ["Verdi"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "120" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 120,
  },

  // --- PENGE OG KREDITT ---

  "10748_boligkreditt": {
    tableId: "10748",
    name: "Renter nye boliglån, flytende (husholdninger)",
    category: "Penge og kreditt",
    unit: "Prosent",
    frequency: "monthly",
    trendMode: "pp",
    variables: [
      { code: "Utlanstype", values: ["04"], filter: "item" },
      { code: "Sektor", values: ["04b"], filter: "item" },
      { code: "Rentebinding", values: ["08"], filter: "item" },
      { code: "ContentsCode", values: ["RenterNyeBolig"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "120" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 120,
  },

  // --- DEMOGRAFI ---

  "10211_befolkning": {
    tableId: "11342",
    name: "Folkemengde (hele landet, 1. januar)",
    category: "Demografi",
    unit: "Antall personer",
    frequency: "annual",
    variables: [
      { code: "Region", values: ["0"], filter: "item" },
      { code: "ContentsCode", values: ["Folkemengde"], filter: "item" },
      { code: "Tid", values: [], filter: "top", filterValue: "20" },
    ],
    valueVariable: "ContentsCode",
    timeVariable: "Tid",
    defaultPeriods: 20,
  },
};

// ============================================================================
// JSON-STAT2 PARSER
// ============================================================================

interface JsonStat2Response {
  dataset?: {
    dimension: {
      id: string[];
      size: number[];
      [key: string]: any;
    };
    value: (number | null)[];
  };
  // Noen ganger er dataene direkte på rot
  dimension?: {
    id: string[];
    size: number[];
    [key: string]: any;
  };
  value?: (number | null)[];
}

function parseJsonStat2(
  data: JsonStat2Response,
  timeVariable: string
): Array<{ period: string; value: number | null }> {
  // json-stat2: id/size er på rotnivå, ikke inne i dimension
  const root = (data as any);
  const dim = root.dimension || root.dataset?.dimension;
  const ids: string[] = root.id || root.dataset?.id || [];
  const sizes: number[] = root.size || root.dataset?.size || [];
  const values: (number | null)[] = root.value || root.dataset?.value || [];

  if (!dim || !values.length || !ids.length) return [];

  // Finn tidsdimensjonens nøkkel
  const timeDimKey = ids.find(
    (id: string) => id === timeVariable || id === "Tid" || id === "Kvartal"
  );
  if (!timeDimKey || !dim[timeDimKey]) return [];

  const timeCat = dim[timeDimKey].category;
  if (!timeCat?.index) return [];

  // Bygg: posisjon i values-array → periode-kode
  // Stride for tidsdimensjonen = produkt av alle dimensjoner ETTER tid
  const timeIdx = ids.indexOf(timeDimKey);
  const timeSize = sizes[timeIdx] || Object.keys(timeCat.index).length;

  // Stride = 1 hvis tid er siste dimensjon (vanligste tilfelle)
  let stride = 1;
  for (let i = timeIdx + 1; i < ids.length; i++) {
    stride *= sizes[i] || 1;
  }

  // Offset fra dimensjoner FØR tid (alle filtrert til 1 verdi)
  // Når alle andre dimensjoner er filtrert til 1, er offset = 0
  const prefix = ids.slice(0, timeIdx).reduce((acc, _, i) => acc * (sizes[i] || 1), 1);

  // Bygg periode → index mapping
  const periodByIdx: Record<number, string> = {};
  for (const [period, idx] of Object.entries(timeCat.index as Record<string, number>)) {
    periodByIdx[idx as number] = period;
  }

  const result: Array<{ period: string; value: number | null }> = [];
  for (let t = 0; t < timeSize; t++) {
    const period = periodByIdx[t] || String(t);
    // Flat index: for enkle spørringer med én verdi per tidspunkt
    const flatIdx = (prefix === 0 ? 0 : prefix - 1) + t * stride;
    const safeIdx = t < values.length ? t : flatIdx;
    const v = values[safeIdx];
    result.push({ period, value: v !== null && v !== undefined ? Number(v) : null });
  }

  return result;
}

// ============================================================================
// PERIODE → ISO-DATO KONVERTERING
// ============================================================================

export function periodToIsoDate(period: string, frequency: string): string {
  // Månedlig: "2024M01" → "2024-01-01"
  const monthMatch = period.match(/^(\d{4})M(\d{2})$/);
  if (monthMatch) return `${monthMatch[1]}-${monthMatch[2]}-01`;

  // Kvartalsvis: "2024K1" eller "2024Q1" → "2024-01-01"
  const quarterMatch = period.match(/^(\d{4})[KQ](\d)$/);
  if (quarterMatch) {
    const month = String((parseInt(quarterMatch[2]) - 1) * 3 + 1).padStart(2, "0");
    return `${quarterMatch[1]}-${month}-01`;
  }

  // Årlig: "2024" → "2024-01-01"
  if (/^\d{4}$/.test(period)) return `${period}-01-01`;

  return period;
}

// ============================================================================
// TRENDBEREGNING
// ============================================================================

export function calculateTrend(
  observations: SSBObservation[],
  years: number,
  mode: "pct" | "pp" = "pct"
): TrendStat | null {
  const cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - years);

  const filtered = observations.filter(
    (o) => o.value !== null && new Date(o.isoDate) >= cutoff
  );
  if (filtered.length < 2) return null;

  // Require the oldest observation to actually reach back to the requested window.
  // Allow 1 month of tolerance. Without this check, series with limited history
  // (e.g. only 90 days of electricity prices) would show the same trend for all
  // periods (1y, 2y, 5y, 10y), which is misleading.
  const oldestDate = new Date(filtered[0].isoDate);
  const coverageLimit = new Date(cutoff);
  coverageLimit.setMonth(coverageLimit.getMonth() + 1);
  if (oldestDate > coverageLimit) return null;

  const start = filtered[0].value!;
  const end = filtered[filtered.length - 1].value!;
  const change = end - start;

  // pp mode: store absolute change (in percentage points) in pctChange field
  // pct mode: store relative % change
  const pctChange = mode === "pp" ? change : (change / Math.abs(start)) * 100;

  let direction: "↑" | "↓" | "→";
  if (mode === "pp") {
    // threshold: 0.1pp is negligible
    if (Math.abs(pctChange) < 0.1) direction = "→";
    else if (pctChange > 0) direction = "↑";
    else direction = "↓";
  } else {
    if (Math.abs(pctChange) < 1.5) direction = "→";
    else if (pctChange > 0) direction = "↑";
    else direction = "↓";
  }

  return { start, end, change, pctChange, direction, trendUnit: mode };
}

// ============================================================================
// HOVED-FETCH FUNKSJON
// ============================================================================

export async function fetchSSBTable(
  configKey: string,
  periodsOverride?: number
): Promise<SSBSeriesData | null> {
  const config = TABLE_CONFIGS[configKey];
  if (!config) {
    console.error(`Ukjent tabell-konfig: ${configKey}`);
    return null;
  }

  const periods = periodsOverride || config.defaultPeriods;
  const url = `${SSB_BASE}/${config.tableId}/data?lang=no&outputFormat=json-stat2`;

  // Bygg query-params for GET
  const params = new URLSearchParams();
  for (const v of config.variables) {
    if (v.filter === "top" && v.filterValue) {
      params.append(`valueCodes[${v.code}]`, `top(${v.filterValue || periods})`);
    } else if (v.filter === "item") {
      params.append(`valueCodes[${v.code}]`, v.values.join(","));
    } else if (v.values.length > 0) {
      params.append(`valueCodes[${v.code}]`, v.values.join(","));
    }
  }

  const fullUrl = `${url}&${params.toString()}`;

  try {
    const response = await fetch(fullUrl);
    if (!response.ok) {
      // Fallback til POST ved URL-lengde problemer
      const postUrl = `${SSB_BASE}/${config.tableId}/data?lang=no&outputFormat=json-stat2`;
      const body = {
        query: config.variables.map((v) => ({
          code: v.code,
          selection: {
            filter: v.filter === "top" ? "top" : "item",
            values: v.filter === "top" ? [v.filterValue || String(periods)] : v.values,
          },
        })),
        response: { format: "json-stat2" },
      };
      const postResp = await fetch(postUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!postResp.ok) {
        console.error(`SSB feil for ${configKey} (${config.tableId}): ${postResp.status}`);
        return null;
      }
      const data: JsonStat2Response = await postResp.json();
      return buildSeriesData(config, data);
    }

    const data: JsonStat2Response = await response.json();
    return buildSeriesData(config, data);
  } catch (e) {
    console.error(`Nettverksfeil for ${configKey}:`, e);
    return null;
  }
}

function buildSeriesData(
  config: SSBTableConfig,
  data: JsonStat2Response
): SSBSeriesData | null {
  const raw = parseJsonStat2(data, config.timeVariable);
  if (!raw.length) return null;

  const observations: SSBObservation[] = raw.map((o) => ({
    period: o.period,
    isoDate: periodToIsoDate(o.period, config.frequency),
    value: o.value,
  }));

  const validObs = observations.filter((o) => o.value !== null);
  const latest = validObs[validObs.length - 1] || null;

  return {
    tableId: config.tableId,
    name: config.name,
    category: config.category,
    unit: config.unit,
    frequency: config.frequency,
    observations,
    latest,
    trends: {
      "10y": calculateTrend(observations, 10, config.trendMode),
      "5y": calculateTrend(observations, 5, config.trendMode),
      "2y": calculateTrend(observations, 2, config.trendMode),
      "1y": calculateTrend(observations, 1, config.trendMode),
    },
  };
}

// ============================================================================
// CLI
// ============================================================================

async function main() {
  const { values, positionals } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      periods: { type: "string", default: undefined },
      json: { type: "boolean", default: false },
      list: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: true,
  });

  if (values.help) {
    console.log(`
FetchSSBTable.ts — Hent data fra SSB PxWeb API v2

Usage:
  bun run FetchSSBTable.ts <configKey> [--periods=N] [--json]
  bun run FetchSSBTable.ts --list

Examples:
  bun run FetchSSBTable.ts 14700_total
  bun run FetchSSBTable.ts 13760_ledighet --periods=60 --json
`);
    process.exit(0);
  }

  if (values.list) {
    console.log("Tilgjengelige tabell-konfigurasjoner:\n");
    for (const [key, cfg] of Object.entries(TABLE_CONFIGS)) {
      console.log(`  ${key.padEnd(35)} ${cfg.name} [${cfg.category}]`);
    }
    process.exit(0);
  }

  if (!positionals.length) {
    console.error("Feil: Angi en konfig-nøkkel eller bruk --list");
    process.exit(1);
  }

  for (const key of positionals) {
    console.error(`Henter ${key}...`);
    const result = await fetchSSBTable(key, values.periods ? parseInt(values.periods) : undefined);
    if (!result) continue;

    if (values.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`\n${"═".repeat(60)}`);
      console.log(`${result.name} (${result.tableId})`);
      console.log(`Kategori: ${result.category} | Enhet: ${result.unit}`);
      if (result.latest) {
        console.log(`Siste: ${result.latest.value} (${result.latest.period})`);
      }
      console.log(`\nTrender:`);
      for (const [p, t] of Object.entries(result.trends)) {
        if (t) console.log(`  ${p}: ${t.start.toFixed(2)} → ${t.end.toFixed(2)} (${t.pctChange.toFixed(1)}% ${t.direction})`);
      }
    }
    await new Promise((r) => setTimeout(r, 500)); // rate limiting
  }
}

if (import.meta.main) main();
