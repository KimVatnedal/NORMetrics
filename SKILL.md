---
name: NORMetrics
description: Norske økonomiske indikatorer fra SSB, Norges Bank, NVE og Nordpool — BNP,
  KPI, arbeidsledighet, boligpriser, styringsrente, petroleum, vannmagasiner og strømpris.
  Trend-analyse og kryss-metrisk analyse. USE WHEN norsk økonomi, NOR metrics, SSB data,
  BNP, KPI inflasjon, arbeidsledighet, boligpriser, styringsrente, Oljefondet, GPFG,
  petroleum, strømpris, vannmagasin, fyllingsgrad, Oslo Børs, OSEBX, shipping, BDI,
  norske tall, how is norway doing, norwegian economy.
---

## Customization

**Before executing, check for user customizations at:**
`~/.claude/PAI/USER/SKILLCUSTOMIZATIONS/NORMetrics/`

If this directory exists, load and apply any PREFERENCES.md, configurations, or resources found there.

**Privatøkonomi-profil (OBLIGATORISK for GetCurrentState og GenerateReport):**
Les `~/.claude/PAI/USER/PRIVATØKONOMI.md` FØR du genererer privatøkonomi-seksjonen.
Bruk faktiske tall derfra direkte i analysen — ikke generiske estimater:
- Trukket gjeld og bank → boliglån-omtale
- Månedlige rentekostnader → faktisk kostnadstall i teksten
- Nettoinntekt → kjøpekraft-referanse
- Hyttelån/billån/studielån-status → inkluder/ekskluder disse seksjonene

`GenerateAnalysis.ts` gjør dette automatisk via `loadProfile()` når kjørt som CLI.
Når du (LLM) genererer rapporten direkte, les filen og bruk verdiene eksplisitt.

## 🚨 MANDATORY: Voice Notification

**Send before any action:**
```bash
curl -s -X POST http://localhost:8888/notify \
  -H "Content-Type: application/json" \
  -d '{"message": "Running the WORKFLOWNAME workflow in NORMetrics to ACTION"}' \
  > /dev/null 2>&1 &
```

# NORMetrics — Norsk Økonomi Analyse

**Formål:** Analyser norske økonomi- og samfunnsmetrics ved hjelp av SSB, Norges Bank, NVE og Nordpool. Gir trendanalyse, kryss-metrisk korrelasjon, mønsterdeteksjon og anbefalinger.

## Datakilder

| Kilde | URL | Auth | Data |
|-------|-----|------|------|
| **SSB PxWeb API v2** | `https://data.ssb.no/api/pxwebapi/v2/` | Ingen | BNP, KPI, arbeid, bolig, handel |
| **Norges Bank API** | `https://data.norges-bank.no/api/data/` | Ingen | Renter, valuta, pengemengde |
| **NVE API** | `https://nvebiapi.nve.no/api/` | Ingen | Vannmagasiner |
| **Nordpool** | `https://dataportal-api.nordpoolgroup.com/api/` | Ingen | Strømpris |
| **FRED** | `https://api.stlouisfed.org/fred/` | FRED_API_KEY | Brent crude, BDI |

## Workflow Routing

```
Running the **WorkflowName** workflow in the **NORMetrics** skill to ACTION...
```

### Available Workflows

| Workflow | Description | Use When |
|----------|-------------|----------|
| **UpdateData** | Hent live data, oppdater Substrate | "oppdater metrics", "refresh data", "hent SSB-data" |
| **GetCurrentState** | Fullstendig økonomianalyse | "norsk økonomi", "NOR metrics", "hvordan går det?" |
| **GenerateReport** | Generer datert rapport og lagre til Nextcloud | "lag rapport", "generer rapport", "lagre rapport", "datert rapport" |

### Report Output

Daterte rapporter lagres til: `/home/kim/Nextcloud/Areas/FINANS/RAPPORTER-NO/`

Format: `YYYY-MM-DD-norsk-okonomi.md`

Kjør via: `bun run ~/.claude/skills/NORMetrics/Tools/GenerateAnalysis.ts --save`

### Report Structure

1. **Sammendrag** — 4-5 kulepunkter med hovedtrender
2. **Privatøkonomi — Konsekvensanalyse** — boliglån, strøm/hytte, kjøpekraft, jobbsikkerhet
3. **Aksjemarked — Overordnet retning** — bull/bear-signaler + retningskonklusjon
4. **Nåsituasjon** — tabell med nøkkelmetrics
5. **Trendanalyse per kategori** — alle kategorier
6. **Kryss-metrisk analyse** — sammenhenger mellom metrics
7. **Mønstre og avvik** — historiske ekstremer og momentumskifter
8. **Kilder** — SSB, Norges Bank, NVE, Nordpool, FRED

## Metric Categories

1. **Nasjonalregnskap** — BNP, Fastlands-BNP, forbruk, investering
2. **Priser og inflasjon** — KPI, KPI-JAE, energikomponent, PPI
3. **Arbeidsmarked** — AKU-ledighet, sysselsetting, lønn, heltid/deltid
4. **Boligmarked** — Boligpris nasjonalt og regionalt, boligkreditt
5. **Pengepolitikk og finansmarked** — Styringsrente, NIBOR, obligasjoner, OSEBX
6. **Penge og kreditt** — M3, foretakskreditt, boligkreditt
7. **Utenrikshandel** — Handelsbalanse, eksport, import, bytteforhold
8. **Petroleum og energi** — Oljeproduksjon, oljepris, petroleumsinntekter
9. **Kraft og vannmagasiner** — Fyllingsgrad, strømpris NO1-NO5
10. **Offentlige finanser** — Statsinntekter, statsutgifter, GPFG
11. **Demografi og husholdninger** — Befolkning, innvandring, sparing, gjeld

## API Keys

- `FRED_API_KEY` — Kun nødvendig for Brent crude og Baltic Dry Index
- Alle andre kilder er åpne (ingen nøkkel)

## Tools

| Tool | Formål |
|------|--------|
| `Tools/FetchSSBTable.ts` | Hent data fra SSB PxWeb API v2 |
| `Tools/FetchNorgesBankData.ts` | Renter og valuta fra Norges Bank |
| `Tools/FetchEnergyData.ts` | Vannmagasiner (NVE), strømpris (Nordpool), Brent/BDI (FRED) |
| `Tools/UpdateSubstrateMetrics.ts` | Orchestrer alle kilder, skriv Substrate-filer |
| `Tools/GenerateAnalysis.ts` | Generer analyserapport fra Substrate-data |
