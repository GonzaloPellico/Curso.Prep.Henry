/**
 * fetcher.js
 *
 * Estrategia de precios:
 *  1. BYMA Open API  — gratuita, sin key, mercado argentino
 *  2. Yahoo Finance  — fallback con tickers .BA
 *  3. Demo simulado  — precios realistas con leve ruido aleatorio
 */

const fetch = require('node-fetch');
const { LECAPS, HARD_DOLLAR, ONS } = require('./bonds-data');

// ── BYMA Free API ──────────────────────────────────────────────────────────────

const BYMA_BASE = 'https://open.bymadata.com.ar/vanoms-be-core/rest/api/bymadata/free';

async function fetchBYMA() {
  const headers = { 'Content-Type': 'application/json' };

  const [billsRes, bondsRes] = await Promise.all([
    fetch(`${BYMA_BASE}/government-securities-bills-trades`, { headers, timeout: 8000 }),
    fetch(`${BYMA_BASE}/securities-bonds`,                   { headers, timeout: 8000 }),
  ]);

  if (!billsRes.ok || !bondsRes.ok) throw new Error('BYMA response no OK');

  const bills = await billsRes.json();
  const bonds = await bondsRes.json();

  const map = {};
  const toArr = x => (Array.isArray(x) ? x : (x?.data ?? []));

  for (const item of [...toArr(bills), ...toArr(bonds)]) {
    const sym = item.symbol || item.ticker || item.id;
    if (!sym) continue;
    map[sym.toUpperCase()] = {
      price:         parseFloat(item.trade ?? item.price ?? item.px ?? 0),
      bid:           parseFloat(item.px_bid ?? 0),
      ask:           parseFloat(item.px_ask ?? 0),
      changePercent: parseFloat(item.var ?? item.changePercent ?? 0),
      volume:        parseFloat(item.qty ?? item.volume ?? 0),
    };
  }

  return map;
}

// ── Yahoo Finance ──────────────────────────────────────────────────────────────

async function fetchYahoo(tickers) {
  const map = {};
  await Promise.all(tickers.map(async ticker => {
    try {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&range=1d`;
      const res = await fetch(url, { timeout: 8000 });
      if (!res.ok) return;
      const json = await res.json();
      const meta = json?.chart?.result?.[0]?.meta;
      if (!meta) return;
      map[ticker.toUpperCase()] = {
        price:         parseFloat(meta.regularMarketPrice ?? 0),
        changePercent: parseFloat(meta.regularMarketChangePercent ?? 0),
        bid:           0,
        ask:           0,
        volume:        parseFloat(meta.regularMarketVolume ?? 0),
      };
    } catch { /* ignore individual failures */ }
  }));
  return map;
}

// ── Demo / Simulación ─────────────────────────────────────────────────────────
// Precios de referencia realistas para marzo 2026

const DEMO_BASE = {
  // LECAPs — precio como % del VN (100)
  S31M6:  99.10, S17A6:  98.60, S30A6:  98.20,
  S29M6:  97.50, S30J6:  96.70, S31JL6: 95.80,
  S28AG6: 94.90, S30S6:  93.80, S30O6:  92.60,
  S27N6:  91.30, S18D6:  89.90,
  // Bonos Hard Dollar — precio en USD (sobre VN original 100)
  GD30:   70.20, GD35:   63.80, GD38:   60.50,
  GD41:   58.90, GD46:   57.40,
  AL30:   67.50, AL35:   61.20, AE38:   57.80,
  // ONs — precio en USD
  YCA6O:  98.50, YPD26O: 99.10, MGC1O:  97.30,
  TLC5O:  96.80, IRCFO:  95.20, IRS5O:  97.60,
  MSC3O:  98.20,
};

function simulated(prev) {
  const result = {};
  for (const [sym, base] of Object.entries(DEMO_BASE)) {
    const prevPrice = prev?.[sym]?.price ?? base;
    // Random walk ±0.15%
    const delta = prevPrice * (Math.random() * 0.003 - 0.0015);
    const price = Math.round((prevPrice + delta) * 100) / 100;
    const changePercent = Math.round((price / base - 1) * 10000) / 100;
    result[sym] = { price, changePercent, bid: price - 0.05, ask: price + 0.05, volume: 0 };
  }
  return result;
}

// ── Orquestador principal ──────────────────────────────────────────────────────

async function fetchAllPrices(prevData) {
  const prevPriceMap = {};
  if (prevData) {
    for (const cat of Object.values(prevData)) {
      for (const item of cat) {
        if (item.ticker) prevPriceMap[item.ticker] = { price: item.price };
      }
    }
  }

  let priceMap = {};
  let source   = 'demo';

  // 1. Intentar BYMA
  try {
    priceMap = await fetchBYMA();
    if (Object.keys(priceMap).length > 5) {
      source = 'byma';
    } else {
      throw new Error('datos insuficientes');
    }
  } catch (e1) {
    console.log('[fetcher] BYMA no disponible:', e1.message);
    // 2. Intentar Yahoo Finance
    try {
      const yahooTickers = [
        ...LECAPS.map(b => b.ticker + '.BA'),
        ...HARD_DOLLAR.map(b => b.ticker + 'D.BA'),
        ...ONS.map(b => b.ticker + '.BA'),
      ];
      priceMap = await fetchYahoo(yahooTickers);
      // normalize keys (remove .BA suffix)
      const normalized = {};
      for (const [k, v] of Object.entries(priceMap)) {
        normalized[k.replace(/D?\.BA$/, '')] = v;
      }
      priceMap = normalized;
      if (Object.keys(priceMap).length > 3) {
        source = 'yahoo';
      } else {
        throw new Error('datos insuficientes');
      }
    } catch (e2) {
      console.log('[fetcher] Yahoo Finance no disponible:', e2.message);
      // 3. Demo simulado
      priceMap = simulated(prevPriceMap);
      source   = 'demo';
    }
  }

  // Armar respuesta estructurada
  const enrich = (bonds) => bonds.map(bond => {
    const q      = priceMap[bond.ticker] ?? {};
    const price  = q.price || DEMO_BASE[bond.ticker] || 0;
    const prev   = prevPriceMap[bond.ticker]?.price ?? price;
    const trend  = price > prev ? 'up' : price < prev ? 'down' : 'neutral';
    return {
      ...bond,
      price,
      bid:           q.bid ?? (price - 0.05),
      ask:           q.ask ?? (price + 0.05),
      changePercent: q.changePercent ?? 0,
      volume:        q.volume ?? 0,
      trend,
    };
  });

  return {
    source,
    data: {
      lecaps:     enrich(LECAPS),
      hardDollar: enrich(HARD_DOLLAR),
      ons:        enrich(ONS),
    },
  };
}

module.exports = { fetchAllPrices };
