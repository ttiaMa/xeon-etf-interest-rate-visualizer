# XEON · rendimento annuo effettivo

Dashboard per visualizzare il rendimento annuo effettivo lordo e netto stimato di Xtrackers II EUR Overnight Rate Swap UCITS ETF 1C (XEON, ISIN LU0290358497).

Il progetto è pensato per **Cloudflare Pages**:

- frontend React costruito con Vite;
- API server-side in `functions/api/xeon.ts`, pubblicata automaticamente come `/api/xeon`;
- nessuna variabile d'ambiente o risorsa Cloudflare da configurare;
- fallback multipli per il tasso €STR e fallback fiscale DWS limitato al semestre di validità.

## Deploy automatico da GitHub

Nel progetto Cloudflare Pages usa queste impostazioni:

| Impostazione | Valore |
| --- | --- |
| Framework preset | `Vite` |
| Production branch | `main` |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Root directory | lasciare vuoto |
| Node.js | `20` o successivo |

La cartella `functions/` viene rilevata e distribuita automaticamente da Cloudflare Pages. Non impostare `functions` come directory di output.

Dopo il primo deploy, ogni push su `main` genera una nuova versione del sito.

## Sviluppo locale

```bash
npm install
npm run pages:dev
```

`pages:dev` costruisce il frontend e avvia sia gli asset statici sia la Pages Function con Wrangler. Il solo comando `npm run dev` avvia invece Vite senza emulare `/api/xeon`.

## Deploy manuale

Dopo `npx wrangler login`:

```bash
npm install
npm run deploy
```

## Fonti

- BCE, fonte primaria €STR;
- Deutsche Bundesbank, FRED e €STR.dev come fonti di riserva;
- documento fiscale ufficiale DWS Xtrackers per la quota white list.

Il risultato netto è una stima informativa per una persona fisica fiscalmente residente in Italia e non costituisce consulenza finanziaria o fiscale.
