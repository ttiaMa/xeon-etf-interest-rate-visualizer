import * as XLSX from "xlsx";

type Observation = { id:string; label:string; date:string; value:number; url:string };
type TaxData = { share:number; validFrom:string; validTo:string; url:string; fallback:boolean };

const RATE_SOURCES = {
  ecb:{label:"Banca Centrale Europea",url:"https://data.ecb.europa.eu/data/datasets/EST/EST.B.EU000A2X2A25.WT"},
  bundesbank:{label:"Deutsche Bundesbank",url:"https://www.bundesbank.de/en/statistics/money-and-capital-markets/interest-rates-and-yields/money-market-rates-651538"},
  fred:{label:"Federal Reserve · FRED",url:"https://fred.stlouisfed.org/series/ECBESTRVOLWGTTRMDMNRT"},
  estrdev:{label:"€STR.dev",url:"https://www.estr.dev/"},
} as const;
const DWS_TAX_PAGE="https://etf.dws.com/it-it/informativa-prodotti/etf-documenti/fiscalita-degli-etf/";
const SPREAD_PERCENT=0.085;
const TER_PERCENT=0.1;

function isoDate(date:Date){return date.toISOString().slice(0,10)}
function validObservation(id:keyof typeof RATE_SOURCES,date:string,value:number):Observation{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(value)||value< -5||value>20) throw new Error(`Invalid ${id}`);
  return {id,label:RATE_SOURCES[id].label,date,value,url:RATE_SOURCES[id].url};
}
async function fetchResponse(url:string,accept:string){
  const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),7000);
  try{const response=await fetch(url,{headers:{accept,"user-agent":"XEON-oggi/2.0"},signal:controller.signal,cf:{cacheTtl:1800,cacheEverything:true}} as RequestInit&{cf:{cacheTtl:number;cacheEverything:boolean}});if(!response.ok)throw new Error(`${response.status}`);return response}finally{clearTimeout(timer)}
}
async function fetchText(url:string,accept="text/csv"){return (await fetchResponse(url,accept)).text()}
function recentWindow(){const start=new Date();start.setUTCDate(start.getUTCDate()-16);return isoDate(start)}
async function fromEcb(){const csv=await fetchText(`https://data-api.ecb.europa.eu/service/data/EST/B.EU000A2X2A25.WT?startPeriod=${recentWindow()}&format=csvdata`);const rows=csv.trim().split(/\r?\n/);const h=rows[0].split(",");const d=h.indexOf("TIME_PERIOD"),v=h.indexOf("OBS_VALUE");const c=rows.at(-1)!.split(",");return validObservation("ecb",c[d],Number(c[v]))}
async function fromBundesbank(){const csv=await fetchText(`https://api.statistiken.bundesbank.de/rest/data/BBMMB/D.EU000A2X2A25.WT?startPeriod=${recentWindow()}&format=csv&lang=en`);const m=[...csv.matchAll(/^(\d{4}-\d{2}-\d{2}),(-?\d+(?:\.\d+)?),?\r?$/gm)].at(-1);if(!m)throw new Error("Bundesbank");return validObservation("bundesbank",m[1],Number(m[2]))}
async function fromFred(){const csv=await fetchText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=ECBESTRVOLWGTTRMDMNRT&cosd=${recentWindow()}`);const m=[...csv.matchAll(/^(\d{4}-\d{2}-\d{2}),(-?\d+(?:\.\d+)?)\r?$/gm)].at(-1);if(!m)throw new Error("FRED");return validObservation("fred",m[1],Number(m[2]))}
async function fromEstrDev(){const p=JSON.parse(await fetchText("https://api.estr.dev/latest","application/json"));return validObservation("estrdev",String(p.date),Number(p.value))}

function xlsxDate(value:unknown){
  if(value instanceof Date)return isoDate(value);
  if(typeof value==="number"){const parsed=XLSX.SSF.parse_date_code(value);if(parsed)return `${parsed.y}-${String(parsed.m).padStart(2,"0")}-${String(parsed.d).padStart(2,"0")}`}
  if(typeof value==="string"&&/^\d{4}-\d{2}-\d{2}/.test(value))return value.slice(0,10);
  throw new Error("Invalid XLSX date");
}
async function fromDwsTax():Promise<TaxData>{
  const html=await fetchText(DWS_TAX_PAGE,"text/html");
  const assets=[...html.matchAll(/download\/asset\/([a-f0-9-]{36})/g)].map(m=>m[1]).filter((v,i,a)=>a.indexOf(v)===i).slice(0,3);
  const today=isoDate(new Date());
  for(const asset of assets){
    try{
      const url=`https://etf.dws.com/download/asset/${asset}`;
      const buffer=await (await fetchResponse(url,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).arrayBuffer();
      const workbook=XLSX.read(buffer,{type:"array",cellDates:true});
      for(const sheetName of workbook.SheetNames){
        const rows=XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName],{header:1,raw:true});
        const row=rows.find(r=>String(r[0]).trim()==="LU0290358497");
        if(!row)continue;
        const share=Number(row[2])/100,validFrom=xlsxDate(row[4]),validTo=xlsxDate(row[5]);
        if(share>=0&&share<=1&&today>=validFrom&&today<=validTo)return {share,validFrom,validTo,url,fallback:false};
      }
    }catch{}
  }
  throw new Error("DWS tax data unavailable");
}

export async function GET(){
  const [rateSettled,taxSettled]=await Promise.all([
    Promise.allSettled([fromEcb(),fromBundesbank(),fromFred(),fromEstrDev()]),
    fromDwsTax().then(value=>({status:"fulfilled" as const,value})).catch(reason=>({status:"rejected" as const,reason})),
  ]);
  let observations=rateSettled.filter((x):x is PromiseFulfilledResult<Observation>=>x.status==="fulfilled").map(x=>x.value);
  const bootstrap=validObservation("ecb","2026-08-06",2.185);const age=(Date.now()-new Date(`${bootstrap.date}T12:00:00Z`).getTime())/86400000;const usedRateFallback=!observations.length&&age>=0&&age<=4;if(usedRateFallback)observations=[bootstrap];
  if(!observations.length)return Response.json({error:"No rate"},{status:503});

  const currentTaxFallback:TaxData={share:0.780798551482254,validFrom:"2026-07-01",validTo:"2026-12-31",url:"https://etf.dws.com/download/asset/8be579fe-ad7d-497a-b256-5d9501823099",fallback:true};
  const today=isoDate(new Date());
  const tax=taxSettled.status==="fulfilled"?taxSettled.value:(today<=currentTaxFallback.validTo?currentTaxFallback:null);
  if(!tax)return Response.json({error:"No current tax data"},{status:503});

  const newestDate=observations.map(x=>x.date).sort().at(-1)!;const newest=observations.filter(x=>x.date===newestDate);const values=newest.map(x=>x.value).sort((a,b)=>a-b);const estr=values[Math.floor(values.length/2)];const matching=newest.filter(x=>Math.abs(x.value-estr)<=.002);
  const grossDaily=(estr+SPREAD_PERCENT)/100/360;const feeDaily=TER_PERCENT/100/365;const annualGross=Math.pow((1+grossDaily)*(1-feeDaily),365)-1;const effectiveTaxRate=tax.share*.125+(1-tax.share)*.26;const annualNet=annualGross*(1-effectiveTaxRate);
  const sources=(Object.keys(RATE_SOURCES) as Array<keyof typeof RATE_SOURCES>).map((id,index)=>{const result=rateSettled[index];const live=result.status==="fulfilled"?result.value:undefined;const found=!live&&usedRateFallback&&id==="ecb"?bootstrap:live;return {id,label:RATE_SOURCES[id].label,role:id==="ecb"?"Tasso primario":"Fallback €STR",url:RATE_SOURCES[id].url,status:!found?"down":usedRateFallback&&!live?"delayed":found.date===newestDate?"ok":"delayed",displayValue:found?`${found.value.toFixed(3).replace(".",",")}%`:"—"}});
  sources.push({id:"dws-tax" as keyof typeof RATE_SOURCES,label:"DWS Xtrackers · Fiscalità ETF",role:"Quota white list ufficiale",url:tax.url,status:tax.fallback?"delayed":"ok",displayValue:`${(tax.share*100).toFixed(2).replace(".",",")}%`});
  return Response.json({estr,referenceDate:newestDate,fetchedAt:new Date().toISOString(),agreementCount:matching.length,sources,annualGross,annualNet,whiteListShare:tax.share,effectiveTaxRate,taxValidFrom:tax.validFrom,taxValidTo:tax.validTo,cached:usedRateFallback||tax.fallback},{headers:{"Cache-Control":"public, s-maxage=900, stale-while-revalidate=86400, stale-if-error=604800"}});
}
