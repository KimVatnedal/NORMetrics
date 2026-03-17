# GetCurrentState Workflow

**Skill:** NORMetrics
**Formål:** Generer fullstendig norsk økonomirapport med trendanalyse

## Oversikt

Leser fra Substrate NOR-Common-Metrics dataset og produserer en strukturert analyserapport med 10Å/5Å/2Å/1Å trender, kryss-metrisk analyse, og anbefalte undersøkelsesområder.

**Viktig:** Kjør UpdateData-workflow først for å sikre oppdaterte tall.

## Kjøring

```bash
# Generer til stdout
bun ~/.claude/skills/NORMetrics/Tools/GenerateAnalysis.ts

# Lagre til fil
bun ~/.claude/skills/NORMetrics/Tools/GenerateAnalysis.ts \
  --output=~/.claude/History/research/$(date +%Y-%m)/$(date +%Y-%m-%d)_NOR-Economic-State.md
```

## Rapport-struktur

```markdown
# Norsk Økonomi — Statusrapport

## Sammendrag
[5-8 nøkkelpunkter: inflasjon, ledighet, BNP, rente, valuta, kraft]

## Nåsituasjon
[Snapshot-tabell med alle kategorier]

## Trendanalyse per kategori
### Nasjonalregnskap    [BNP, Fastlands-BNP, konsum]
### Priser             [KPI, KPI-JAE, energikomponent]
### Arbeidsmarked      [Ledighet, sysselsetting, lønn]
### Boligmarked        [Nasjonal + regional: Oslo, Bergen, etc.]
### Pengepolitikk      [Styringsrente, NOWA, obligasjoner]
### Finansmarked       [OSEBX, EUR/NOK, USD/NOK]
### Utenrikshandel     [Handelsbalanse, eksport, import]
### Petroleum          [Oljepris, produksjon]
### Kraft og vannmagasiner  [Fyllingsgrad, strømpris NO1]
### Shipping           [Baltic Dry Index]

## Kryss-metrisk analyse
- Oljepris ↔ NOK
- Styringsrente ↔ Boligpriser
- KPI-JAE ↔ Pengepolitikk
- Fyllingsgrad ↔ Strømpris

## Mønstre og avvik
[Historiske ekstremer, momentumskifter]

## Anbefalte undersøkelser
```

## Trigger-fraser

- "Hvordan går det med norsk økonomi?"
- "Norsk økonomi oversikt"
- "NOR metrics rapport"
- "Get current state NOR"
- "Hva er status på norsk økonomi?"
- "How is Norway doing economically?"

## Direkte analyse (uten Substrate)

Hvis Substrate-data ikke er tilgjengelig, kan AI-en kjøre UpdateData + GenerateAnalysis i sekvens:

```bash
bun ~/.claude/skills/NORMetrics/Tools/UpdateSubstrateMetrics.ts && \
bun ~/.claude/skills/NORMetrics/Tools/GenerateAnalysis.ts
```

## Lagring av rapport

```
~/.claude/History/research/{YYYY-MM}/{YYYY-MM-DD}_NOR-Economic-State.md
```
