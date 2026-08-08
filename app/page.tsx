"use client";

import { useEffect, useState } from "react";

type Source = {
  id: string;
  label: string;
  role: string;
  status: "ok" | "delayed" | "down";
  displayValue: string;
  url: string;
};

type XeonData = {
  estr: number;
  referenceDate: string;
  fetchedAt: string;
  agreementCount: number;
  sources: Source[];
  annualGross: number;
  annualNet: number;
  whiteListShare: number;
  effectiveTaxRate: number;
  taxValidFrom: string;
  taxValidTo: string;
  cached?: boolean;
};

const FALLBACK_KEY = "xeon-annual-last-valid-v2";

function percent(value: number, digits = 2) {
  return new Intl.NumberFormat("it-IT", {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

function dateIt(value: string) {
  return new Intl.DateTimeFormat("it-IT", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Europe/Rome",
  }).format(new Date(`${value}T12:00:00Z`));
}

function timeIt(value: string) {
  return new Intl.DateTimeFormat("it-IT", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Rome",
  }).format(new Date(value));
}

export default function Home() {
  const [data, setData] = useState<XeonData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  async function load() {
    setLoading(true);
    setError(false);
    try {
      const response = await fetch("/api/xeon", { cache: "no-store" });
      if (!response.ok) throw new Error("rate unavailable");
      const fresh = (await response.json()) as XeonData;
      setData(fresh);
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(fresh));
    } catch {
      const previous = localStorage.getItem(FALLBACK_KEY);
      if (previous) setData({ ...(JSON.parse(previous) as XeonData), cached: true });
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  return (
    <main>
      <nav className="nav shell" aria-label="Navigazione principale">
        <a className="brand" href="#top" aria-label="XEON oggi">
          <span className="brand-mark">X</span>
          <span>XEON oggi</span>
        </a>
        <div className="nav-right">
          {data && !loading ? (
            <span className={`freshness ${data.cached ? "warn" : ""}`}>
              <i /> {data.cached ? "Ultimo dato salvato" : `Aggiornato ${timeIt(data.fetchedAt)}`}
            </span>
          ) : <span className="freshness"><i /> Connessione…</span>}
          <button className="icon-button" onClick={load} disabled={loading} aria-label="Aggiorna dati">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8.1 8.1 0 0 0-14.9-4M4 4v5h5M4 13a8.1 8.1 0 0 0 14.9 4M20 20v-5h-5" /></svg>
          </button>
        </div>
      </nav>

      <div id="top" className="shell page">
        <header className="hero">
          <div className="eyebrow"><span>LU0290358497</span><b>•</b><span>DBX0AN</span></div>
          <h1>Il rendimento annuo<br /><em>effettivo di XEON.</em></h1>
          <p>Lordo fiscale e netto stimato per un investitore italiano, aggiornati con €STR e quota white list del fondo.</p>
        </header>

        {loading && !data ? (
          <section className="loading-card" aria-live="polite">
            <div className="loader" />
            <div><strong>Verifico tasso e fiscalità</strong><span>Fonti monetarie e documento fiscale DWS</span></div>
          </section>
        ) : data ? (
          <>
            {error && (
              <div className="notice" role="status"><span>!</span> Mostro l’ultimo dato valido salvato su questo dispositivo.</div>
            )}

            <section className="annual-grid" aria-label="Rendimento annuo effettivo XEON">
              <article className="yield-card gross card">
                <div className="card-topline"><span>Equivalente annuo effettivo</span><span className="live-pill"><i /> Lordo fiscale</span></div>
                <strong className="yield-value">{percent(data.annualGross)}</strong>
                <p>Dopo il TER dello 0,10%, prima delle imposte.</p>
              </article>
              <article className="yield-card net card">
                <div className="card-topline"><span>Equivalente annuo effettivo</span><span className="live-pill light"><i /> Netto stimato</span></div>
                <strong className="yield-value">{percent(data.annualNet)}</strong>
                <p>Dopo TER e aliquota fiscale effettiva del {percent(data.effectiveTaxRate, 2)}.</p>
              </article>
            </section>

            <section className="tax-strip" aria-label="Dati usati nel calcolo">
              <div><span>€STR</span><strong>{percent(data.estr / 100, 3)}</strong><small>rif. {dateIt(data.referenceDate)}</small></div>
              <div><span>Quota white list</span><strong>{percent(data.whiteListShare, 2)}</strong><small>DWS · semestre vigente</small></div>
              <div><span>Aliquota effettiva</span><strong>{percent(data.effectiveTaxRate, 2)}</strong><small>12,5% WL · 26% restante</small></div>
              <div><span>Validità fiscale</span><strong>{dateIt(data.taxValidTo)}</strong><small>dal {dateIt(data.taxValidFrom)}</small></div>
            </section>

            <section className="sources-section">
              <div className="section-heading">
                <div><span className="small-label">Fonti</span><h2>Dati verificati e fallback automatici</h2></div>
                <span className="consensus"><i /> {data.agreementCount} fonti €STR concordano</span>
              </div>
              <div className="source-list">
                {data.sources.map((source, index) => (
                  <a className="source-row" href={source.url} target="_blank" rel="noreferrer" key={source.id}>
                    <span className="source-index">{String(index + 1).padStart(2, "0")}</span>
                    <span className="source-name"><strong>{source.label}</strong><small>{source.role}</small></span>
                    <span className={`source-status ${source.status}`}><i /> {source.status === "ok" ? "Operativa" : source.status === "delayed" ? "Fallback" : "Non raggiungibile"}</span>
                    <span className="source-value">{source.displayValue}</span>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18l6-6-6-6" /></svg>
                  </a>
                ))}
              </div>
            </section>
          </>
        ) : (
          <section className="error-card card">
            <span>Dato non disponibile</span><h2>Nessuna fonte risponde.</h2><p>Riprova tra qualche minuto.</p><button onClick={load}>Riprova ora</button>
          </section>
        )}

        <footer>
          <p>Il netto è una stima per persona fisica fiscalmente residente in Italia: l’imposta si applica alla plusvalenza realizzata. Non include commissioni del broker, spread denaro/lettera o tracking difference.</p>
          <div><span>Solo a scopo informativo, non è consulenza finanziaria o fiscale.</span><span>€STR: BCE · Fiscalità: DWS Xtrackers</span></div>
        </footer>
      </div>
    </main>
  );
}
