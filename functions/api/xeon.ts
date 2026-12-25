import * as XLSX from "xlsx";

type Observation = { id: string; label: string; date: string; value: number; url: string };
type TaxData = { share: number; validFrom: string; validTo: string; url: string; fallback: boolean };
type SourceResult = {
  id: string;
  label: string;
  role: string;
  url: string;
  status: "ok" | "delayed" | "down";
  displayValue: string;
};

const RATE_SOURCES = {
  ecb: { label: "Banca Centrale Europea", url: "https://data.ecb.europa.eu/data/datasets/EST/EST.B.EU000A2X2A25.WT" },
  bundesbank: { label: "Deutsche Bundesbank", url: "https://www.bundesbank.de/en/statistics/money-and-capital-markets/interest-rates-and-yields/money-market-rates-651538" },
  fred: { label: "Federal Reserve · FRED", url: "https://fred.stlouisfed.org/series/ECBESTRVOLWGTTRMDMNRT" },
  estrdev: { label: "€STR.dev", url: "https://www.estr.dev/" },
} as const;

const DWS_TAX_PAGE = "https://etf.dws.com/it-it/informativa-prodotti/etf-documenti/fiscalita-degli-etf/";
const SPREAD_PERCENT = 0.085;
const TER_PERCENT = 0.1;

function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function validObservation(id: keyof typeof RATE_SOURCES, date: string, value: number): Observation {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(value) || value < -5 || value > 20) {
    throw new Error(`Invalid ${id}`);
  }
  return { id, label: RATE_SOURCES[id].label, date, value, url: RATE_SOURCES[id].url };
}

async function fetchResponse(url: string, accept: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(url, {
      headers: { accept, "user-agent": "XEON-oggi/3.0" },
      signal: controller.signal,
      cf: { cacheTtl: 1800, cacheEverything: true },
    } as RequestInit & { cf: { cacheTtl: number; cacheEverything: boolean } });
    if (!response.ok) throw new Error(`${response.status}`);
    return response;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchText(url: string, accept = "text/csv") {
  return (await fetchResponse(url, accept)).text();
}

function recentWindow() {
  const start = new Date();
  start.setUTCDate(start.getUTCDate() - 16);
  return isoDate(start);
}

async function fromEcb() {
  const csv = await fetchText(`https://data-api.ecb.europa.eu/service/data/EST/B.EU000A2X2A25.WT?startPeriod=${recentWindow()}&format=csvdata`);
  const rows = csv.trim().split(/\r?\n/);
  const header = rows[0].split(",");
  const dateIndex = header.indexOf("TIME_PERIOD");
  const valueIndex = header.indexOf("OBS_VALUE");
  const latest = rows.at(-1)!.split(",");
  return validObservation("ecb", latest[dateIndex], Number(latest[valueIndex]));
}

async function fromBundesbank() {
  const csv = await fetchText(`https://api.statistiken.bundesbank.de/rest/data/BBMMB/D.EU000A2X2A25.WT?startPeriod=${recentWindow()}&format=csv&lang=en`);
  const match = [...csv.matchAll(/^(\d{4}-\d{2}-\d{2}),(-?\d+(?:\.\d+)?),?\r?$/gm)].at(-1);
  if (!match) throw new Error("Bundesbank");
  return validObservation("bundesbank", match[1], Number(match[2]));
}

async function fromFred() {
  const csv = await fetchText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=ECBESTRVOLWGTTRMDMNRT&cosd=${recentWindow()}`);
  const match = [...csv.matchAll(/^(\d{4}-\d{2}-\d{2}),(-?\d+(?:\.\d+)?)\r?$/gm)].at(-1);
  if (!match) throw new Error("FRED");
  return validObservation("fred", match[1], Number(match[2]));
}

async function fromEstrDev() {
  const payload = JSON.parse(await fetchText("https://api.estr.dev/latest", "application/json")) as { date: string; value: number };
  return validObservation("estrdev", String(payload.date), Number(payload.value));
}

function xlsxDate(value: unknown) {
  if (value instanceof Date) return isoDate(value);
  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed) return `${parsed.y}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  throw new Error("Invalid XLSX date");
}

async function fromDwsTax(): Promise<TaxData> {
  const html = await fetchText(DWS_TAX_PAGE, "text/html");
  const assets = [...html.matchAll(/download\/asset\/([a-f0-9-]{36})/g)]
    .map((match) => match[1])
    .filter((value, index, all) => all.indexOf(value) === index)
    .slice(0, 3);
  const today = isoDate(new Date());

  for (const asset of assets) {
    try {
      const url = `https://etf.dws.com/download/asset/${asset}`;
      const buffer = await (await fetchResponse(url, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).arrayBuffer();
      // Keep Excel dates as serials: converting them to JS Date first can shift
      // the official validity window by one day because of timezone handling.
      const workbook = XLSX.read(buffer, { type: "array", cellDates: false });
      for (const sheetName of workbook.SheetNames) {
        const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], { header: 1, raw: true });
        const row = rows.find((candidate) => String(candidate[0]).trim() === "LU0290358497");
        if (!row) continue;
        const share = Number(row[2]) / 100;
        const validFrom = xlsxDate(row[4]);
        const validTo = xlsxDate(row[5]);
        if (share >= 0 && share <= 1 && today >= validFrom && today <= validTo) {
          return { share, validFrom, validTo, url, fallback: false };
        }
      }
    } catch {
      // Try the next current DWS document.
    }
  }
  throw new Error("DWS tax data unavailable");
}

export const onRequestGet: PagesFunction = async () => {
  const [rateSettled, taxSettled] = await Promise.all([
    Promise.allSettled([fromEcb(), fromBundesbank(), fromFred(), fromEstrDev()]),
    fromDwsTax()
      .then((value) => ({ status: "fulfilled" as const, value }))
      .catch((reason: unknown) => ({ status: "rejected" as const, reason })),
  ]);

  let observations = rateSettled
    .filter((result): result is PromiseFulfilledResult<Observation> => result.status === "fulfilled")
    .map((result) => result.value);

  const bootstrap = validObservation("ecb", "2026-08-06", 2.185);
  const bootstrapAge = (Date.now() - new Date(`${bootstrap.date}T12:00:00Z`).getTime()) / 86_400_000;
  const usedRateFallback = !observations.length && bootstrapAge >= 0 && bootstrapAge <= 4;
  if (usedRateFallback) observations = [bootstrap];

  if (!observations.length) {
    return Response.json({ error: "No rate source available" }, { status: 503 });
  }

  const taxFallbacks: TaxData[] = [
    {
      share: 0.780798551482254,
      validFrom: "2026-07-01",
      validTo: "2026-12-31",
      url: "https://etf.dws.com/download/asset/8be579fe-ad7d-497a-b256-5d9501823099",
      fallback: true,
    },
    {
      share: 0.7128662824436813,
      validFrom: "2027-01-01",
      validTo: "2027-06-30",
      url: "https://etf.dws.com/download/asset/591aba38-233d-4e41-a3ce-7c82770ce259",
      fallback: true,
    },
  ];
  const today = isoDate(new Date());
  const tax = taxSettled.status === "fulfilled"
    ? taxSettled.value
    : taxFallbacks.find((item) => today >= item.validFrom && today <= item.validTo) ?? null;

  if (!tax) {
    return Response.json({ error: "No current tax data" }, { status: 503 });
  }

  const newestDate = observations.map((item) => item.date).sort().at(-1)!;
  const newest = observations.filter((item) => item.date === newestDate);
  const values = newest.map((item) => item.value).sort((a, b) => a - b);
  const estr = values[Math.floor(values.length / 2)];
  const matching = newest.filter((item) => Math.abs(item.value - estr) <= 0.002);
  const grossDaily = (estr + SPREAD_PERCENT) / 100 / 360;
  const feeDaily = TER_PERCENT / 100 / 365;
  const annualGross = Math.pow((1 + grossDaily) * (1 - feeDaily), 365) - 1;
  const effectiveTaxRate = tax.share * 0.125 + (1 - tax.share) * 0.26;
  const annualNet = annualGross * (1 - effectiveTaxRate);

  const sources: SourceResult[] = (Object.keys(RATE_SOURCES) as Array<keyof typeof RATE_SOURCES>).map((id, index) => {
    const result = rateSettled[index];
    const live = result.status === "fulfilled" ? result.value : undefined;
    const found = !live && usedRateFallback && id === "ecb" ? bootstrap : live;
    return {
      id,
      label: RATE_SOURCES[id].label,
      role: id === "ecb" ? "Tasso primario" : "Fallback €STR",
      url: RATE_SOURCES[id].url,
      status: !found ? "down" : usedRateFallback && !live ? "delayed" : found.date === newestDate ? "ok" : "delayed",
      displayValue: found ? `${found.value.toFixed(3).replace(".", ",")}%` : "—",
    };
  });

  sources.push({
    id: "dws-tax",
    label: "DWS Xtrackers · Fiscalità ETF",
    role: "Quota white list ufficiale",
    url: tax.url,
    status: tax.fallback ? "delayed" : "ok",
    displayValue: `${(tax.share * 100).toFixed(2).replace(".", ",")}%`,
  });

  return Response.json(
    {
      estr,
      referenceDate: newestDate,
      fetchedAt: new Date().toISOString(),
      agreementCount: matching.length,
      sources,
      annualGross,
      annualNet,
      whiteListShare: tax.share,
      effectiveTaxRate,
      taxValidFrom: tax.validFrom,
      taxValidTo: tax.validTo,
      cached: usedRateFallback || tax.fallback,
    },
    {
      headers: {
        "Cache-Control": "public, max-age=0, s-maxage=900, stale-while-revalidate=86400, stale-if-error=604800",
        "Content-Type": "application/json; charset=utf-8",
      },
    },
  );
};
