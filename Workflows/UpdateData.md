# UpdateData Workflow

**Skill:** NORMetrics
**Formål:** Hent live data fra alle kilder og oppdater Substrate NOR-Common-Metrics dataset

## Dataflyt

```
SSB PxWeb API v2      ─┐
Norges Bank API        ├──→ UpdateSubstrateMetrics.ts
NVE Magasinstatistikk  │          ↓
Nordpool dataportal    │   NOR-Common-Metrics.md
FRED (Brent, BDI)     ─┘   nor-metrics-current.csv
                            nor-metrics-historical.csv
                                   ↓
                          GetCurrentState workflow
```

## Kjøring

```bash
bun ~/.claude/skills/NORMetrics/Tools/UpdateSubstrateMetrics.ts
```

### Valg

```bash
# Kun én kategori
bun ~/.claude/skills/NORMetrics/Tools/UpdateSubstrateMetrics.ts --category=Priser

# Dry-run (ikke skriv til fil)
bun ~/.claude/skills/NORMetrics/Tools/UpdateSubstrateMetrics.ts --dry-run
```

## Datakilder

| Kilde | API | Metrics | Auth |
|-------|-----|---------|------|
| **SSB** | data.ssb.no/api/pxwebapi/v2 | BNP, KPI, arbeid, bolig, handel | Ingen |
| **Norges Bank** | data.norges-bank.no/api/data | Renter, valuta | Ingen |
| **NVE** | nvebiapi.nve.no/api | Fyllingsgrad | Ingen |
| **Nordpool** | dataportal-api.nordpoolgroup.com | Strømpris | Ingen |
| **FRED** | api.stlouisfed.org/fred | Brent crude, BDI | FRED_API_KEY |

## Miljøvariabler

```bash
export FRED_API_KEY="din_nøkkel"    # Kun for Brent crude og BDI
export PROJECTS_DIR="/path/to/Projects"  # Standard: ~/Documents/Projects
```

## Oppdateringsfrekvens anbefalt

| Frekvens | Metrics |
|----------|---------|
| Daglig | Valuta (EUR/NOK, USD/NOK), OSEBX, Brent crude |
| Ukentlig | Fyllingsgrad vannmagasiner, strømpris |
| Månedlig | KPI, arbeidsledighet, handelsbalanse |
| Kvartalsvis | BNP, boligpriser, husholdningsdata |

## Trigger-fraser

- "Oppdater norske metrics"
- "Refresh NOR data"
- "Hent SSB-data"
- "Oppdater NORMetrics"
- "Pull latest NOR metrics"

## Feilhåndtering

- SSB-tabell finner ikke variabelkode → logger feil, fortsetter med andre
- Nordpool utilgjengelig → hopper over, markerer strømpris som N/A
- FRED_API_KEY mangler → Brent/BDI hoppes over, alt annet hentes
- Rate limit SSB (30/min) → 600ms delay mellom kall
