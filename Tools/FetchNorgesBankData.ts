#!/usr/bin/env bun
/**
 * FetchNorgesBankData.ts
 *
 * Henter renter og valutakurser fra Norges Bank sitt SDMX-JSON API.
 * Ingen API-nøkkel kreves.
 *
 * Usage:
 *   bun run FetchNorgesBankData.ts [--series=EUR_NOK] [--periods=120] [--json]
 *   bun run FetchNorgesBankData.ts --all --json
 */

import { parseArgs } from "util";
import { calculateTrend, periodToIsoDate } from "./FetchSSBTable.ts";
import type { SSBObservation, SSBSeriesData, TrendStat } from "./FetchSSBTable.ts";

const NB_BASE = "https://data.norges-bank.no/api/data";

// ============================================================================
// SERIER
// ============================================================================

interface NBSeriesConfig {
  dataflow: string;   // F.eks. "EXR" eller "IR"
  key: string;        // F.eks. "B.EUR.NOK.SP"
  name: string;
  category: string;
  unit: string;
  frequency: "daily" | "monthly" | "quarterly";
  trendMode?: "pct" | "pp"; // "pp" for rate metrics already expressed as %
}

export const NB_SERIES: Record<string, NBSeriesConfig> = {
  "EUR_NOK": {
    dataflow: "EXR",
    key: "B.EUR.NOK.SP",
    name: "EUR/NOK valutakurs",
    category: "Finansmarked",
    unit: "NOK per EUR",
    frequency: "daily",
  },
  "USD_NOK": {
    dataflow: "EXR",
    key: "B.USD.NOK.SP",
    name: "USD/NOK valutakurs",
    category: "Finansmarked",
    unit: "NOK per USD",
    frequency: "daily",
  },
  "GBP_NOK": {
    dataflow: "EXR",
    key: "B.GBP.NOK.SP",
    name: "GBP/NOK valutakurs",
    category: "Finansmarked",
    unit: "NOK per GBP",
    frequency: "daily",
  },
  "STYRINGSRENTE": {
    dataflow: "IR",
    key: "B.KPRA.SD",
    name: "Norges Bank styringsrente",
    category: "Pengepolitikk",
    unit: "Prosent",
    frequency: "daily",
    trendMode: "pp",
  },
  "NOWA": {
    dataflow: "SHORT_RATES",
    key: "B.NOWA.ON.R",
    name: "NOWA (Norwegian Overnight Weighted Average)",
    category: "Pengepolitikk",
    unit: "Prosent",
    frequency: "daily",
    trendMode: "pp",
  },
  "STATSOBLIGASJON_10Y": {
    dataflow: "GOVT_ZEROCOUPON",
    key: "B.10Y",
    name: "10-årig statsobligasjon (zerokupong)",
    category: "Finansmarked",
    unit: "Prosent",
    frequency: "daily",
    trendMode: "pp",
  },
  "STATSOBLIGASJON_2Y": {
    dataflow: "GOVT_ZEROCOUPON",
    key: "B.2Y",
    name: "2-årig statsobligasjon (zerokupong)",
    category: "Finansmarked",
    unit: "Prosent",
    frequency: "daily",
    trendMode: "pp",
  },
};

// ============================================================================
// SDMX-JSON PARSER
// ============================================================================

interface SDMXResponse {
  data?: {
    dataSets?: Array<{
      series?: Record<string, {
        observations?: Record<string, number[]>;
      }>;
    }>;
    structure?: {
      dimensions?: {
        observation?: Array<{
          id: string;
          values?: Array<{ id: string; name: string }>;
        }>;
      };
    };
  };
}

function parseSDMX(data: SDMXResponse): Array<{ period: string; value: number | null }> {
  const series = data?.data?.dataSets?.[0]?.series;
  const timeDim = data?.data?.structure?.dimensions?.observation?.find(
    (d) => d.id === "TIME_PERIOD"
  );

  if (!series || !timeDim?.values) return [];

  // Første (og eneste) serie
  const seriesKey = Object.keys(series)[0];
  const observations = series[seriesKey]?.observations;
  if (!observations) return [];

  const result: Array<{ period: string; value: number | null }> = [];

  for (const [idx, vals] of Object.entries(observations)) {
    const timeEntry = timeDim.values[parseInt(idx)];
    if (!timeEntry) continue;
    result.push({
      period: timeEntry.id,
      value: vals[0] ?? null,
    });
  }

  return result.sort((a, b) => a.period.localeCompare(b.period));
}

// ============================================================================
// HOVED-FETCH
// ============================================================================

export async function fetchNorgesBankSeries(
  seriesKey: string,
  lastNObservations: number = 2600
): Promise<SSBSeriesData | null> {
  const config = NB_SERIES[seriesKey];
  if (!config) {
    console.error(`Ukjent Norges Bank-serie: ${seriesKey}`);
    return null;
  }

  const url = `${NB_BASE}/${config.dataflow}/${config.key}?format=sdmx-json&lastNObservations=${lastNObservations}`;

  try {
    const resp = await fetch(url);
    if (!resp.ok) {
      console.error(`Norges Bank feil for ${seriesKey}: ${resp.status}`);
      return null;
    }

    const data: SDMXResponse = await resp.json();
    const raw = parseSDMX(data);
    if (!raw.length) return null;

    const observations: SSBObservation[] = raw.map((o) => ({
      period: o.period,
      isoDate: o.period.length === 7 ? `${o.period}-01` : // "2024-01"
               o.period.length === 10 ? o.period :          // "2024-01-15"
               `${o.period}-01-01`,
      value: o.value,
    }));

    const validObs = observations.filter((o) => o.value !== null);
    const latest = validObs[validObs.length - 1] || null;

    return {
      tableId: `NB_${config.dataflow}_${config.key}`,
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
  } catch (e) {
    console.error(`Nettverksfeil Norges Bank ${seriesKey}:`, e);
    return null;
  }
}

// ============================================================================
// CLI
// ============================================================================

async function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      series: { type: "string" },
      all: { type: "boolean", default: false },
      periods: { type: "string", default: "2600" },
      json: { type: "boolean", default: false },
    },
    allowPositionals: true,
  });

  const keys = values.all ? Object.keys(NB_SERIES) : values.series ? [values.series] : [];

  if (!keys.length) {
    console.error("Bruk --series=EUR_NOK eller --all");
    console.error("Tilgjengelig:", Object.keys(NB_SERIES).join(", "));
    process.exit(1);
  }

  for (const key of keys) {
    const result = await fetchNorgesBankSeries(key, parseInt(values.periods!));
    if (!result) continue;

    if (values.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`\n${result.name}: ${result.latest?.value ?? "N/A"} (${result.latest?.period})`);
      for (const [p, t] of Object.entries(result.trends)) {
        if (t) console.log(`  ${p}: ${t.pctChange.toFixed(1)}% ${t.direction}`);
      }
    }
    await new Promise((r) => setTimeout(r, 300));
  }
}

if (import.meta.main) main();
