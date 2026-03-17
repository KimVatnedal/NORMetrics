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

const PROFILE_PATH = join(process.env.HOME || "", ".claude/PAI/USER/PRIVATØKONOMI.md");

// ============================================================================
// PRIVATØKONOMI-PROFIL — leses fra ~/.claude/PAI/USER/PRIVATØKONOMI.md
// Ingen persondata lagres her. Skillfiler er generiske.
// ============================================================================

interface ProfileData {
  loanDebt: number | null;          // Trukket gjeld (kr)
  loanRate: number | null;          // Effektiv rente (%)
  loanMonthlyCost: number | null;   // Siste månedlige rentekostnad (kr)
  loanBank: string | null;          // Bank
  netMonthlyIncome: number | null;  // Nettoinntekt normalemåned (kr)
  annualGross: number | null;       // Årsgrunnlønn (kr)
  hasHytteLoan: boolean;
  hasCarLoan: boolean;
  hasStudentLoan: boolean;
}

function parseNOK(s: string): number | null {
  // Håndterer "1 606 582", "7 147", "42 000" (mellomrom som tusenskilletegn)
  const cleaned = s.replace(/\s/g, "").replace(",", ".");
  const n = parseFloat(cleaned);
  return isNaN(n) ? null : n;
}

function loadProfile(): ProfileData {
  const empty: ProfileData = {
    loanDebt: null, loanRate: null, loanMonthlyCost: null, loanBank: null,
    netMonthlyIncome: null, annualGross: null,
    hasHytteLoan: false, hasCarLoan: false, hasStudentLoan: false,
  };

  if (!existsSync(PROFILE_PATH)) return empty;

  const text = readFileSync(PROFILE_PATH, "utf-8");

  const match = (pattern: RegExp) => text.match(pattern);

  // Trukket gjeld
  const debtM = match(/Trukket gjeld:\*\*\s*([\d\s]+)\s*kr/);
  const loanDebt = debtM ? parseNOK(debtM[1]) : null;

  // Effektiv rente — tar første tall i "~5,3–5,4%" eller "5,34%"
  const rateM = match(/Effektiv rente[^:]*:\*\*\s*~?([\d,]+)/);
  const loanRate = rateM ? parseNOK(rateM[1]) : null;

  // Siste månedlige rentekostnad — foretrekker april-tall (siste), ellers første
  const costM = match(/Månedlige rentekostnader:\*\*\s*[\d\s]+\s*kr[^\/]*\/\s*([\d\s]+)\s*kr/) ||
                match(/Månedlige rentekostnader:\*\*\s*([\d\s]+)\s*kr/);
  const loanMonthlyCost = costM ? parseNOK(costM[1]) : null;

  // Bank
  const bankM = match(/\*\*Bank:\*\*\s*([^\n\r\[]+)/);
  const loanBank = bankM ? bankM[1].trim() : null;

  // Nettoinntekt normalemåned — tar første tall i "~42 000–44 000"
  const netM = match(/Nettoinntekt \(normalemåned\):\*\*\s*~?([\d\s]+)\s*kr/);
  const netMonthlyIncome = netM ? parseNOK(netM[1]) : null;

  // Årsgrunnlønn
  const grossM = match(/Årsgrunnlønn:\*\*\s*([\d\s]+)\s*kr/);
  const annualGross = grossM ? parseNOK(grossM[1]) : null;

  // Booleans
  const hasHytteLoan = !text.includes("Ikke lån på hytte") && /Hyttelån[\s\S]{0,200}Restgjeld/.test(text);
  const hasCarLoan = !text.includes("Ikke lån på bil") && /Billån[\s\S]{0,200}Restgjeld/.test(text);
  const hasStudentLoan = !text.includes("nedbetalt") || /Studielån[\s\S]{0,100}[\d]{4,}/.test(text);

  return { loanDebt, loanRate, loanMonthlyCost, loanBank, netMonthlyIncome, annualGross, hasHytteLoan, hasCarLoan, hasStudentLoan };
}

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
// PRIVATØKONOMI — KONSEKVENSANALYSE
// ============================================================================

function generatePrivatøkonomiSection(metrics: MetricRow[], profile: ProfileData): string {
  const styringsrente = find(metrics, "NB_STYRINGSRENTE");
  const kpi = find(metrics, "14700_12mnd");          // 12-mnd endringstakt, ikke indeksverdi
  const boligNasj = find(metrics, "OmsBorFriSalg_pris");
  const strom = find(metrics, "STROM_NO1", "NORDPOOL_NO1");
  const fyllingsgrad = find(metrics, "NVE_MAGASIN");
  const ledighet = find(metrics, "13760_ledighet");

  // Bruker profildata der tilgjengelig, ellers generiske estimater
  const hasProfile = profile.loanDebt !== null || profile.netMonthlyIncome !== null;
  const profileNote = hasProfile ? "" : " *(generiske estimater — fyll inn ~/.claude/PAI/USER/PRIVATØKONOMI.md)*";

  let md = `## Privatøkonomi — Konsekvensanalyse${profileNote}\n\n`;

  // Boliglån
  const rente = styringsrente?.value ?? null;
  const kpiVal = kpi?.value ?? null;
  if (rente !== null) {
    md += `**Boliglån:** `;

    // Bruk faktisk gjeld og kostnad fra profil hvis tilgjengelig
    const gjeld = profile.loanDebt ?? 3_000_000;
    const faktiskMndKost = profile.loanMonthlyCost;
    const bankStr = profile.loanBank ? ` (${profile.loanBank})` : "";
    const gjeldStr = Math.round(gjeld / 1000) + "k";

    if (faktiskMndKost !== null) {
      md += `Rammelån${bankStr} på ${gjeldStr} kr koster ${faktiskMndKost.toLocaleString("nb-NO")} kr/mnd i renter ved styringsrente ${rente.toFixed(2)}%. `;
    } else {
      const estimertKost = Math.round((gjeld * (rente / 100 + 0.015)) / 12);
      md += `Lån på ${gjeldStr} kr koster ~${estimertKost.toLocaleString("nb-NO")} kr/mnd i renter ved effektiv rente ~${(rente + 1.5).toFixed(1)}%. `;
    }

    if (rente >= 4.0) {
      if (kpiVal && kpiVal > 3.0) {
        md += `Med KPI på ${kpiVal.toFixed(1)}% er kjøpekraften under press — kutt flytende utgifter fremfor å vente på rentekutt.\n\n`;
      } else {
        md += `Renten er trolig nær toppen — hold eksisterende avtale og refinansier ved første kutt.\n\n`;
      }
    } else if (rente < 2.5) {
      md += `Lav rente — gunstig å binde kortsiktig (1–2 år) om stigende rente forventes.\n\n`;
    } else {
      md += `Moderat rentenivå — normal belastning.\n\n`;
    }
  }

  // Strøm og hytte — sjekk profil for Norgespris eller annen fastprisavtale
  const stromVal = strom?.value ?? null;
  if (stromVal !== null) {
    md += `**Strøm (bolig og hytte):** `;
    // Norgespris-deteksjon: les profil for "Norgespris" eller fast pris
    const hasNorgespris = existsSync(PROFILE_PATH) &&
      readFileSync(PROFILE_PATH, "utf-8").includes("Norgespris");

    if (hasNorgespris) {
      const spotDiff = stromVal - 50;
      if (spotDiff > 20) {
        md += `Spotpris ${stromVal.toFixed(0)} øre/kWh, men du har **Norgespris (50 øre/kWh fast)** — du sparer ~${spotDiff.toFixed(0)} øre/kWh inntil forbrukstaket (5 000 kWh/mnd bolig, 1 000 kWh/mnd hytte). Avtalen løper til des. 2026.\n\n`;
      } else {
        md += `Spotpris ${stromVal.toFixed(0)} øre/kWh — Norgespris (50 øre fast) gir begrenset gevinst ved dette prisnivået.\n\n`;
      }
    } else if (stromVal > 100) {
      const totalpris = Math.round(stromVal * 1.8);
      md += `Spotpris ${stromVal.toFixed(0)} øre/kWh — med nettleie og avgifter rundt ${totalpris} øre/kWh totalt. `;
      const fill = fyllingsgrad?.value ?? null;
      if (fill !== null && fill < 45) {
        md += `Fyllingsgraden (${fill.toFixed(1)}%) er under normalt — lite sannsynlig med prisfall. Vurder timespris-abonnement og flytt forbruk til natten.\n\n`;
      } else {
        md += `Fyllingsgraden er OK — prisene kan normalisere seg.\n\n`;
      }
    } else {
      md += `Strømprisene er moderate (${stromVal.toFixed(0)} øre/kWh) — ingen akutt bekymring.\n\n`;
    }
  }

  // Kjøpekraft
  if (kpiVal !== null) {
    md += `**Kjøpekraft:** `;
    const netIncome = profile.netMonthlyIncome;
    const incomeStr = netIncome ? `${netIncome.toLocaleString("nb-NO")} kr/mnd` : "typisk offentlig lønn";
    if (kpiVal > 3.0) {
      md += `KPI på ${kpiVal.toFixed(1)}% spiser av ${incomeStr}. Offentlig sektor-oppgjør gir typisk 4–5% — marginalt reelt. Gjennomgå faste abonnementer og refinansier dyr gjeld.\n\n`;
    } else if (kpiVal < 2.0) {
      md += `Lav inflasjon (${kpiVal.toFixed(1)}%) — kjøpekraften bevares godt. Gunstig å planlegge større kjøp nå.\n\n`;
    } else {
      md += `Moderat inflasjon (${kpiVal.toFixed(1)}%) — normalt press på ${incomeStr}.\n\n`;
    }
  }

  // Jobbsikkerhet
  const ledighetVal = ledighet?.value ?? null;
  if (ledighetVal !== null) {
    md += `**Jobbsikkerhet:** `;
    if (ledighetVal < 4.0) {
      md += `Arbeidsledighet på ${ledighetVal.toFixed(1)}% — svært trygt arbeidsmarked. Offentlig sektor er robuste mot konjunktursvingninger.\n\n`;
    } else if (ledighetVal < 5.5) {
      md += `Arbeidsledigheten er stigende (${ledighetVal.toFixed(1)}%), men offentlig sektor er godt skjermet. Lavere risiko enn privat sektor.\n\n`;
    } else {
      md += `Arbeidsledigheten (${ledighetVal.toFixed(1)}%) er merkbar — selv offentlig sektor kan se budsjettstramninger. Følg kommunale/statlige budsjettmeldinger.\n\n`;
    }
  }

  // Boligpris
  const boligTrend = boligNasj?.trend1y ?? null;
  if (boligTrend !== null) {
    md += `**Boligverdi:** `;
    if (boligTrend > 5) {
      md += `Boligprisene stiger (${pct(boligTrend)} siste år) — nettoverdien på primærbolig og hytte øker. Refinansiering til lavere rente kan bli mer aktuelt.\n\n`;
    } else if (boligTrend < -2) {
      md += `Boligprisene faller (${pct(boligTrend)} siste år) — ikke ideelt om du selger snart. Langsiktig perspektiv er viktigere enn kortsiktige svingninger.\n\n`;
    } else {
      md += `Boligprisene er stabile (${pct(boligTrend)} siste år) — verken press for å selge eller hastverk med refinansiering.\n\n`;
    }
  }

  return md;
}

// ============================================================================
// AKSJEMARKED — OVERORDNET RETNING
// ============================================================================

function generateAksjemarkedSection(metrics: MetricRow[]): string {
  const osebx = find(metrics, "OSEBX");
  const brent = find(metrics, "BRENT_CRUDE");
  const styringsrente = find(metrics, "NB_STYRINGSRENTE");
  const bnp = find(metrics, "KNRMakroHov_BNP");
  const ledighet = find(metrics, "13760_ledighet");

  let md = `## Aksjemarked — Overordnet retning\n\n`;

  const brentVal = brent?.value ?? null;
  const brentTrend = brent?.trend1y ?? null;
  const rente = styringsrente?.value ?? null;
  const bnpTrend = bnp?.trend1y ?? null;
  const osebxTrend = osebx?.trend1y ?? null;
  const ledighetTrend = ledighet?.trend1y ?? null;

  let bullSignals = 0;
  let bearSignals = 0;
  const signals: string[] = [];

  // Oljepris
  if (brentVal !== null) {
    if (brentVal > 80) {
      bullSignals++;
      signals.push(`✅ **Oljepris:** Brent ${brentVal.toFixed(0)} $/fat — støtter energisektoren (>30% av OSEBX)`);
    } else if (brentVal < 60) {
      bearSignals++;
      signals.push(`⚠️ **Oljepris:** Brent ${brentVal.toFixed(0)} $/fat — press på norske energiaksjer og statsfinanser`);
    } else {
      signals.push(`➡️ **Oljepris:** Brent ${brentVal.toFixed(0)} $/fat — nøytralt for Oslo Børs`);
    }
  }

  // Rente
  if (rente !== null) {
    if (rente > 3.5) {
      bearSignals++;
      signals.push(`⚠️ **Rente:** ${rente.toFixed(2)}% — høy kapital-kostnad, særlig for vekstaksjer og eiendom`);
    } else if (rente <= 2.5) {
      bullSignals++;
      signals.push(`✅ **Rente:** ${rente.toFixed(2)}% — gunstig for aksjer generelt`);
    } else {
      signals.push(`➡️ **Rente:** ${rente.toFixed(2)}% — moderat, nøytral effekt`);
    }
  }

  // BNP-vekst
  if (bnpTrend !== null) {
    if (bnpTrend > 2.0) {
      bullSignals++;
      signals.push(`✅ **Vekst:** Fastlands-BNP ${pct(bnpTrend)} — støtter inntjening i konsumsektoren`);
    } else if (bnpTrend < 0) {
      bearSignals++;
      signals.push(`⚠️ **Vekst:** BNP negativ (${pct(bnpTrend)}) — resesjonsrisiko`);
    } else {
      signals.push(`➡️ **Vekst:** Fastlands-BNP ${pct(bnpTrend)} — moderat, nøytral`);
    }
  }

  // Arbeidsledighet (stigende = bearish for forbruk)
  if (ledighetTrend !== null && ledighetTrend > 10) {
    bearSignals++;
    signals.push(`⚠️ **Ledighet:** Stigende (${pct(ledighetTrend)} siste år) — demper privat forbruk`);
  }

  // OSEBX momentum
  if (osebxTrend !== null) {
    if (osebxTrend > 10) {
      signals.push(`📈 **OSEBX momentum:** +${osebxTrend.toFixed(1)}% siste år`);
    } else if (osebxTrend < -10) {
      signals.push(`📉 **OSEBX momentum:** ${osebxTrend.toFixed(1)}% siste år`);
    } else if (osebxTrend !== null) {
      signals.push(`➡️ **OSEBX momentum:** ${pct(osebxTrend)} siste år`);
    }
  }

  md += signals.join("\n") + "\n\n";

  // Retningskonklusjon
  md += `**Overordnet retning: `;
  if (bullSignals > bearSignals + 1) {
    md += `Forsiktig positiv 📈**\n`;
    md += `Makrobildet støtter Oslo Børs, drevet av oljepris og BNP-vekst. Energi- og finansaksjer er mest attraktivt. Høy rente er en motvekt — unngå høy eksponering mot rente-sensitiv eiendom og vekstaksjer.\n`;
  } else if (bearSignals > bullSignals + 1) {
    md += `Forsiktig negativ 📉**\n`;
    md += `Makrobildet er krevende. Defensiv posisjonering foretrekkes — eksport/energi fremfor innenlandsk forbruk og vekstaksjer. Obligasjoner og high-yield ved rentekutt.\n`;
  } else {
    md += `Nøytral ➡️**\n`;
    md += `Motstridende signaler gir ikke klar retning. Hold eksisterende allokering — unngå store rebalanseringer til makrobildet klarner (neste rentemøte / BNP-rapport).\n`;
  }

  md += `\n*Dette er en makrobasert indikasjon basert på nøkkelmetrics — ikke finansiell rådgivning. Konsulter en rådgiver for personlige investeringsbeslutninger.*\n`;

  return md;
}

// ============================================================================
// RAPPORT-GENERERING
// ============================================================================

function generateReport(metrics: MetricRow[]): string {
  const profile = loadProfile();
  const now = new Date().toISOString().replace("T", " ").split(".")[0];

  // Nøkkelmetrics for sammendrag
  const bnp = find(metrics, "KNRMakroHov_BNP");
  const kpi = find(metrics, "14700_12mnd");          // 12-mnd endringstakt
  const kpiJae = find(metrics, "14700_jae");
  const ledighet = find(metrics, "13760_ledighet");
  const styringsrente = find(metrics, "NB_STYRINGSRENTE");
  const eurNok = find(metrics, "NB_EUR_NOK");
  const boligNasj = find(metrics, "OmsBorFriSalg_pris");
  const fyllingsgrad = find(metrics, "NVE_MAGASIN");
  const strom = find(metrics, "STROM_NO1", "NORDPOOL_NO1");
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

  md += `\n---\n\n`;
  md += generatePrivatøkonomiSection(metrics, profile);
  md += `\n---\n\n`;
  md += generateAksjemarkedSection(metrics);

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

const NEXTCLOUD_REPORTS_DIR = "/home/kim/Nextcloud/Areas/FINANS/RAPPORTER-NO";

async function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      output: { type: "string" },
      save: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    console.log(`
GenerateAnalysis.ts — Generer norsk økonomirapport

Usage:
  bun run GenerateAnalysis.ts [--output=path/to/rapport.md] [--save]

Options:
  --output=PATH   Lagre til spesifisert fil (stdout hvis ikke angitt)
  --save          Lagre datert rapport til ${NEXTCLOUD_REPORTS_DIR}/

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
  } else if (values.save) {
    const dateStr = new Date().toISOString().slice(0, 10);
    const outPath = `${NEXTCLOUD_REPORTS_DIR}/${dateStr}-norsk-okonomi.md`;
    if (!existsSync(NEXTCLOUD_REPORTS_DIR)) mkdirSync(NEXTCLOUD_REPORTS_DIR, { recursive: true });
    writeFileSync(outPath, report, "utf-8");
    console.error(`Rapport lagret: ${outPath}`);
  } else {
    console.log(report);
  }
}

main();
