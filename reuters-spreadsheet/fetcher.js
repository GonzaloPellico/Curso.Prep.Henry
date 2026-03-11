/**
 * fetcher.js
 *
 * Módulo de obtención de datos financieros.
 *
 * Soporta dos fuentes:
 *  1. Reuters / LSEG Refinitiv (requiere API key de Refinitiv Data Platform)
 *  2. Yahoo Finance (fallback gratuito, sin API key)
 *
 * Para usar Reuters real:
 *   - Obtené credenciales en: https://developers.lseg.com/
 *   - Seteá las variables de entorno REUTERS_APP_KEY, REUTERS_USERNAME, REUTERS_PASSWORD
 */

const fetch = require('node-fetch');

// ─── Configuración ────────────────────────────────────────────────────────────

const REUTERS_CONFIG = {
  appKey:   process.env.REUTERS_APP_KEY   || null,
  username: process.env.REUTERS_USERNAME  || null,
  password: process.env.REUTERS_PASSWORD  || null,
  // Endpoint de Refinitiv Data Platform (RDP)
  authUrl:  'https://api.refinitiv.com/auth/oauth2/v1/token',
  dataUrl:  'https://api.refinitiv.com/data/pricing/snapshots/v1',
};

// Símbolos a seguir (RIC codes para Reuters, tickers para Yahoo)
const SYMBOLS = [
  { ric: 'AAPL.O',  ticker: 'AAPL',  name: 'Apple Inc.' },
  { ric: 'MSFT.O',  ticker: 'MSFT',  name: 'Microsoft Corp.' },
  { ric: 'GOOGL.O', ticker: 'GOOGL', name: 'Alphabet Inc.' },
  { ric: 'AMZN.O',  ticker: 'AMZN',  name: 'Amazon.com Inc.' },
  { ric: 'TSLA.O',  ticker: 'TSLA',  name: 'Tesla Inc.' },
  { ric: 'BTC=',    ticker: 'BTC-USD', name: 'Bitcoin USD' },
  { ric: 'EUR=',    ticker: 'EURUSD=X', name: 'EUR/USD' },
  { ric: 'GC=F',    ticker: 'GC=F',  name: 'Gold Futures' },
];

// ─── Autenticación Reuters / LSEG ─────────────────────────────────────────────

let reutersToken = null;
let tokenExpiry  = 0;

async function getReutersToken() {
  if (reutersToken && Date.now() < tokenExpiry) return reutersToken;

  const body = new URLSearchParams({
    grant_type: 'password',
    username:   REUTERS_CONFIG.username,
    password:   REUTERS_CONFIG.password,
    client_id:  REUTERS_CONFIG.appKey,
    scope:      'trapi',
    takeExclusiveSignOnControl: 'true',
  });

  const res = await fetch(REUTERS_CONFIG.authUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) throw new Error(`Reuters auth failed: ${res.status}`);
  const data = await res.json();

  reutersToken = data.access_token;
  tokenExpiry  = Date.now() + (data.expires_in - 60) * 1000;
  return reutersToken;
}

// ─── Fetch Reuters (Refinitiv Data Platform) ──────────────────────────────────

async function fetchFromReuters() {
  const token = await getReutersToken();
  const rics  = SYMBOLS.map(s => s.ric).join(',');

  const url = `${REUTERS_CONFIG.dataUrl}?universe=${rics}&fields=BID,ASK,TRDPRC_1,PCTCHNG,ACVOL_UNS,HIGH_1,LOW_1`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) throw new Error(`Reuters data failed: ${res.status}`);
  const json = await res.json();

  // Mapear respuesta RDP al formato interno
  return json.universe.map((item, i) => ({
    symbol:    SYMBOLS[i].ticker,
    name:      SYMBOLS[i].name,
    price:     item.data.TRDPRC_1  || item.data.BID || null,
    bid:       item.data.BID       || null,
    ask:       item.data.ASK       || null,
    change:    item.data.PCTCHNG   || null,
    volume:    item.data.ACVOL_UNS || null,
    high:      item.data.HIGH_1    || null,
    low:       item.data.LOW_1     || null,
    timestamp: new Date().toISOString(),
    source:    'Reuters/LSEG',
  }));
}

// ─── Fetch Yahoo Finance (fallback gratuito) ───────────────────────────────────

async function fetchFromYahoo() {
  const tickers = SYMBOLS.map(s => s.ticker).join(',');
  const url = `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${tickers}&fields=regularMarketPrice,regularMarketChange,regularMarketChangePercent,regularMarketVolume,regularMarketDayHigh,regularMarketDayLow,bid,ask`;

  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0',
      Accept: 'application/json',
    },
  });

  if (!res.ok) throw new Error(`Yahoo Finance failed: ${res.status}`);
  const json = await res.json();
  const quotes = json.quoteResponse?.result || [];

  return SYMBOLS.map(sym => {
    const q = quotes.find(q => q.symbol === sym.ticker) || {};
    return {
      symbol:    sym.ticker,
      name:      q.shortName || sym.name,
      price:     q.regularMarketPrice     ?? null,
      bid:       q.bid                    ?? null,
      ask:       q.ask                    ?? null,
      change:    q.regularMarketChangePercent ?? null,
      volume:    q.regularMarketVolume    ?? null,
      high:      q.regularMarketDayHigh   ?? null,
      low:       q.regularMarketDayLow    ?? null,
      timestamp: new Date().toISOString(),
      source:    'Yahoo Finance (demo)',
    };
  });
}

// ─── Función principal ─────────────────────────────────────────────────────────

async function fetchQuotes() {
  const useReuters = REUTERS_CONFIG.appKey && REUTERS_CONFIG.username && REUTERS_CONFIG.password;

  if (useReuters) {
    console.log('[fetcher] Usando Reuters/LSEG Refinitiv...');
    return fetchFromReuters();
  } else {
    console.log('[fetcher] Usando Yahoo Finance (demo mode)...');
    return fetchFromYahoo();
  }
}

module.exports = { fetchQuotes, SYMBOLS };
