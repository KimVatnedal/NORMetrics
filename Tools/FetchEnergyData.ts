#!/usr/bin/env bun
/**
 * FetchEnergyData.ts
 *
 * Henter energi- og kraftdata fra tre kilder:
 * - NVE API: fyllingsgrad vannmagasiner (gratis, ingen nøkkel)
 * - Nordpool: strømpris day-ahead NO1-NO5 (gratis dataportal)
 * - FRED: Brent crude oil + Baltic Dry Index (krever FRED_API_KEY)
 *
 * Usage:
 *   bun run FetchEnergyData.ts [--all] [--json]
 *   bun run FetchEnergyData.ts --source=nve
 *   bun run FetchEnergyData.ts --source=nordpool
 *   bun run FetchEnergyData.ts --source=fred
 */

import { parseArgs } from "util";
import { calculateTrend } from "./FetchSSBTable.ts";
import type { SSBObservation, SSBSeriesData } from "./FetchSSBTable.ts";

const NVE_BASE = "https://biapi.nve.no/magasinstatistikk/api/Magasinstatistikk";
const HVAKOSTR_BASE = "https://www.hvakosterstrommen.no/api/v1/prices";
const FRED_BASE = "https://api.stlouisfed.org/fred/series/observations";

// ============================================================================
// NVE — VANNMAGASINER
// ============================================================================

interface NVEMagasinRow {
  dato_Id: string;
  omrType: string;
  omrnr: number;
  iso_aar: number;
  iso_uke: number;
  fyllingsgrad: number;    // 0-1 decimal
  kapasitet_TWh: number;
  fylling_TWh: number;
}

interface NVEMedianRow {
  omrType: string;
  omrnr: number;
  iso_uke: number;
  medianFyllingsGrad: number;   // 0-1 decimal
  minFyllingsgrad: number;
  maxFyllingsgrad: number;
}

async function fetchNVEReservoir(): Promise<{
  current: SSBSeriesData | null;
  median: SSBSeriesData | null;
}> {
  try {
    // Hent offentlig data (alle uker, alle regioner, nasjonalt = OmrådeNr 0)
    const [currentResp, medianResp] = await Promise.all([
      fetch(`${NVE_BASE}/HentOffentligData`),
      fetch(`${NVE_BASE}/HentOffentligDataMinMaxMedian`),
    ]);

    if (!currentResp.ok) {
      console.error(`NVE feil: ${currentResp.status}`);
      return { current: null, median: null };
    }

    const currentData: NVEMagasinRow[] = await currentResp.json();

    // Filtrer nasjonalt (omrnr 0, omrType 'NO' = hele landet)
    const national = currentData
      .filter((r) => r.omrnr === 0 && r.omrType === "NO")
      .sort((a, b) => a.iso_aar - b.iso_aar || a.iso_uke - b.iso_uke);

    const observations: SSBObservation[] = national.map((r) => {
      return {
        period: `${r.iso_aar}-U${String(r.iso_uke).padStart(2, "0")}`,
        isoDate: r.dato_Id,
        value: Math.round(r.fyllingsgrad * 1000) / 10,  // 0-1 → prosent med 1 desimal
      };
    });

    // Siste 520 uker (~10 år)
    const recentObs = observations.slice(-520);
    const latest = recentObs[recentObs.length - 1] || null;

    const currentSeries: SSBSeriesData = {
      tableId: "NVE_MAGASIN_NASJONAL",
      name: "Fyllingsgrad vannmagasiner (nasjonalt)",
      category: "Kraft og vannmagasiner",
      unit: "Prosent kapasitet",
      frequency: "monthly",
      observations: recentObs,
      latest,
      trends: {
        "10y": calculateTrend(recentObs, 10),
        "5y": calculateTrend(recentObs, 5),
        "2y": calculateTrend(recentObs, 2),
        "1y": calculateTrend(recentObs, 1),
      },
    };

    // Median/historisk normalverdi
    let medianSeries: SSBSeriesData | null = null;
    if (medianResp.ok) {
      const medianData: NVEMedianRow[] = await medianResp.json();
      // Finn median for inneværende uke (kun nasjonalt, omrnr=0)
      const currentWeek = getISOWeek(new Date());
      const currentMedian = medianData.find((r) => r.omrnr === 0 && r.iso_uke === currentWeek);

      if (currentMedian && latest?.value !== null && latest?.value !== undefined) {
        const medianPct = Math.round(currentMedian.medianFyllingsGrad * 1000) / 10;
        const deviation = latest.value - medianPct;
        medianSeries = {
          tableId: "NVE_MAGASIN_VS_MEDIAN",
          name: "Fyllingsgrad vs. historisk median",
          category: "Kraft og vannmagasiner",
          unit: "Prosentpoeng avvik fra median",
          frequency: "monthly",
          observations: [{ period: latest.period, isoDate: latest.isoDate, value: deviation }],
          latest: { period: latest.period, isoDate: latest.isoDate, value: deviation },
          trends: { "10y": null, "5y": null, "2y": null, "1y": null },
        };
      }
    }

    return { current: currentSeries, median: medianSeries };
  } catch (e) {
    console.error("NVE feil:", e);
    return { current: null, median: null };
  }
}

function getISOWeek(date: Date): number {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const week1 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d.getTime() - week1.getTime()) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7);
}

// ============================================================================
// STRØMPRIS — hvakosterstrommen.no (gratis, ingen nøkkel)
// ============================================================================

interface HvaKostrRow {
  NOK_per_kWh: number;
  time_start: string;
}

async function fetchElectricityPrice(
  area: "NO1" | "NO2" | "NO3" | "NO4" | "NO5" = "NO1",
  days: number = 90
): Promise<SSBSeriesData | null> {
  // Bygg liste over datoer å hente (en per dag, maks `days` dager)
  const dates: Date[] = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    dates.push(d);
  }

  const fmt = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return { y, m, day };
  };

  try {
    // Hent alle datoer parallelt (maks 90 kall)
    const results = await Promise.allSettled(
      dates.map(async (d) => {
        const { y, m, day } = fmt(d);
        const url = `${HVAKOSTR_BASE}/${y}/${m}-${day}_${area}.json`;
        const resp = await fetch(url);
        if (!resp.ok) return null;
        const hours: HvaKostrRow[] = await resp.json();
        if (!hours.length) return null;

        // Daglig gjennomsnitt i øre/kWh
        const avg = hours.reduce((sum, h) => sum + h.NOK_per_kWh, 0) / hours.length * 100;
        const isoDate = `${y}-${m}-${day}`;
        return { period: isoDate, isoDate, value: Math.round(avg * 10) / 10 };
      })
    );

    const observations: SSBObservation[] = results
      .filter((r): r is PromiseFulfilledResult<SSBObservation> => r.status === "fulfilled" && r.value !== null)
      .map((r) => r.value);

    if (!observations.length) return null;

    const latest = observations[observations.length - 1] || null;

    return {
      tableId: `STROM_${area}`,
      name: `Strømpris day-ahead ${area} (øre/kWh)`,
      category: "Kraft og vannmagasiner",
      unit: "øre/kWh",
      frequency: "monthly",
      observations,
      latest,
      trends: {
        "10y": calculateTrend(observations, 10),
        "5y": calculateTrend(observations, 5),
        "2y": calculateTrend(observations, 2),
        "1y": calculateTrend(observations, 1),
      },
    };
  } catch (e) {
    console.error(`Strømpris nettverksfeil ${area}:`, e);
    return null;
  }
}

// ============================================================================
// FRED — BRENT CRUDE + BALTIC DRY INDEX
// ============================================================================

async function fetchFREDSeries(
  seriesId: string,
  name: string,
  category: string,
  unit: string,
  years: number = 10
): Promise<SSBSeriesData | null> {
  const apiKey = process.env.FRED_API_KEY;
  if (!apiKey) {
    console.warn(`FRED_API_KEY ikke satt — hopper over ${seriesId}`);
    return null;
  }

  const endDate = new Date().toISOString().split("T")[0];
  const startDate = new Date();
  startDate.setFullYear(startDate.getFullYear() - years);
  const startStr = startDate.toISOString().split("T")[0];

  const url = `${FRED_BASE}?series_id=${seriesId}&api_key=${apiKey}&file_type=json&observation_start=${startStr}&observation_end=${endDate}`;

  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;

    const data = await resp.json();
    if (!data.observations?.length) return null;

    const observations: SSBObservation[] = data.observations
      .filter((o: any) => o.value !== ".")
      .map((o: any) => ({
        period: o.date,
        isoDate: o.date,
        value: parseFloat(o.value),
      }));

    const latest = observations[observations.length - 1] || null;

    return {
      tableId: `FRED_${seriesId}`,
      name,
      category,
      unit,
      frequency: "monthly",
      observations,
      latest,
      trends: {
        "10y": calculateTrend(observations, 10),
        "5y": calculateTrend(observations, 5),
        "2y": calculateTrend(observations, 2),
        "1y": calculateTrend(observations, 1),
      },
    };
  } catch (e) {
    console.error(`FRED feil ${seriesId}:`, e);
    return null;
  }
}

// ============================================================================
// OSEBX — OSLO BØRS (via Yahoo Finance)
// ============================================================================

async function fetchOSEBX(): Promise<SSBSeriesData | null> {
  // Yahoo Finance uoffisielt API for historiske kurser
  const endTs = Math.floor(Date.now() / 1000);
  const startTs = endTs - 10 * 365 * 24 * 3600; // 10 år
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/OSEBX.OL?interval=1mo&period1=${startTs}&period2=${endTs}`;

  try {
    const resp = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    if (!resp.ok) {
      console.warn(`OSEBX fetch feilet: ${resp.status}`);
      return null;
    }

    const data = await resp.json();
    const timestamps: number[] = data.chart?.result?.[0]?.timestamp || [];
    const closes: number[] = data.chart?.result?.[0]?.indicators?.quote?.[0]?.close || [];

    if (!timestamps.length) return null;

    const observations: SSBObservation[] = timestamps.map((ts, i) => {
      const date = new Date(ts * 1000).toISOString().split("T")[0];
      return {
        period: date,
        isoDate: date,
        value: closes[i] ? Math.round(closes[i]) : null,
      };
    }).filter((o) => o.value !== null);

    const latest = observations[observations.length - 1] || null;

    return {
      tableId: "OSEBX",
      name: "Oslo Børs Benchmark Index (OSEBX)",
      category: "Finansmarked",
      unit: "Indekspoeng",
      frequency: "monthly",
      observations,
      latest,
      trends: {
        "10y": calculateTrend(observations, 10),
        "5y": calculateTrend(observations, 5),
        "2y": calculateTrend(observations, 2),
        "1y": calculateTrend(observations, 1),
      },
    };
  } catch (e) {
    console.error("OSEBX feil:", e);
    return null;
  }
}

// ============================================================================
// EKSPORTERTE FUNKSJONER
// ============================================================================

export async function fetchAllEnergyData(): Promise<Record<string, SSBSeriesData | null>> {
  console.error("Henter energi- og markedsdata...");

  const [reservoir, no1Price, brent, bdi, osebx] = await Promise.all([
    fetchNVEReservoir(),
    fetchElectricityPrice("NO1", 400),
    fetchFREDSeries("DCOILBRENTEU", "Brent Crude Oil", "Petroleum", "USD per fat"),
    fetchFREDSeries("DSHIPICDRY", "Baltic Dry Index (BDI)", "Shipping", "Indeks"),
    fetchOSEBX(),
  ]);

  return {
    "NVE_MAGASIN": reservoir.current,
    "NVE_MAGASIN_VS_MEDIAN": reservoir.median,
    "STROM_NO1": no1Price,
    "BRENT_CRUDE": brent,
    "BALTIC_DRY": bdi,
    "OSEBX": osebx,
  };
}

// ============================================================================
// CLI
// ============================================================================

async function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      all: { type: "boolean", default: false },
      source: { type: "string" },
      json: { type: "boolean", default: false },
    },
    allowPositionals: false,
  });

  let results: Record<string, SSBSeriesData | null> = {};

  if (values.all || !values.source) {
    results = await fetchAllEnergyData();
  } else if (values.source === "nve") {
    const r = await fetchNVEReservoir();
    results = { NVE_MAGASIN: r.current, NVE_VS_MEDIAN: r.median };
  } else if (values.source === "nordpool") {
    results = { STROM_NO1: await fetchElectricityPrice("NO1") };
  } else if (values.source === "fred") {
    const [brent, bdi] = await Promise.all([
      fetchFREDSeries("DCOILBRENTEU", "Brent Crude", "Petroleum", "USD per fat"),
      fetchFREDSeries("DSHIPICDRY", "Baltic Dry Index", "Shipping", "Indeks"),
    ]);
    results = { BRENT_CRUDE: brent, BALTIC_DRY: bdi };
  }

  if (values.json) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    for (const [key, series] of Object.entries(results)) {
      if (!series) { console.log(`${key}: N/A`); continue; }
      console.log(`\n${series.name}: ${series.latest?.value ?? "N/A"} ${series.unit} (${series.latest?.period})`);
    }
  }
}

if (import.meta.main) main();
