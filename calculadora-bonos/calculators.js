/**
 * calculators.js
 *
 * Matemática financiera para:
 *  · LECAP  — TEM / TNA / TEA desde precio
 *  · Bonos  — TIR (YTM), Duración Macaulay, Duración Modificada, DV01
 */

const MS_DAY  = 24 * 60 * 60 * 1000;
const MS_YEAR = 365.25 * MS_DAY;
const DAYS_PER_MONTH = 30.4375;

// ── LECAP ─────────────────────────────────────────────────────────────────────

/**
 * Calcula métricas de una LECAP desde precio.
 * @param {number} price         — precio como % del VN (ej: 96.50)
 * @param {Date}   maturityDate  — fecha de vencimiento
 * @param {Date}   settlement    — fecha de liquidación (default: hoy)
 * @returns {{ days, months, tem, tna, tea, totalReturn }}
 */
function calcLecap(price, maturityDate, settlement = new Date()) {
  const days = Math.max(0, Math.round((maturityDate - settlement) / MS_DAY));
  if (days === 0 || price <= 0) {
    return { days: 0, months: 0, tem: 0, tna: 0, tea: 0, totalReturn: 0 };
  }

  const months     = days / DAYS_PER_MONTH;
  const tem        = Math.pow(100 / price, 1 / months) - 1;
  const tna        = tem * 12;
  const tea        = Math.pow(1 + tem, 12) - 1;
  const totalReturn = (100 / price - 1);

  return { days, months, tem, tna, tea, totalReturn };
}

/**
 * Calcula el precio de una LECAP dado el TEM.
 */
function lecapPriceFromTEM(tem, maturityDate, settlement = new Date()) {
  const days   = Math.max(0, Math.round((maturityDate - settlement) / MS_DAY));
  const months = days / DAYS_PER_MONTH;
  return 100 / Math.pow(1 + tem, months);
}

// ── Bonos (TIR / Duración) ────────────────────────────────────────────────────

/**
 * Precio teórico de un bono dado el YTM.
 */
function bondPrice(cashFlows, ytm, settlement = new Date()) {
  return cashFlows
    .filter(cf => cf.date > settlement)
    .reduce((pv, cf) => {
      const t = (cf.date - settlement) / MS_YEAR;
      return pv + cf.amount / Math.pow(1 + ytm, t);
    }, 0);
}

/**
 * TIR (Yield to Maturity) por Newton-Raphson.
 * @param {Array}  cashFlows — [{ date: Date, amount: number }]
 * @param {number} dirtyPrice — precio sucio (incluye interés corrido)
 * @param {Date}   settlement
 * @returns {number} yield anual (decimal, ej: 0.12 = 12%)
 */
function calcYTM(cashFlows, dirtyPrice, settlement = new Date()) {
  const futureCFs = cashFlows
    .filter(cf => cf.date > settlement)
    .map(cf => ({ t: (cf.date - settlement) / MS_YEAR, amount: cf.amount }));

  if (futureCFs.length === 0) return 0;

  let r = 0.10; // semilla inicial 10%

  for (let i = 0; i < 300; i++) {
    let pv = 0, dpv = 0;
    for (const cf of futureCFs) {
      const disc = Math.pow(1 + r, cf.t);
      pv  +=  cf.amount / disc;
      dpv += -cf.t * cf.amount / (disc * (1 + r));
    }

    const diff = pv - dirtyPrice;
    if (Math.abs(diff) < 1e-8) break;
    if (Math.abs(dpv) < 1e-14) break;

    r -= diff / dpv;
    if (r < -0.9999) r = -0.9999;
    if (r > 20)      r = 20;
  }

  return r;
}

/**
 * Duración Macaulay, Duración Modificada y DV01.
 */
function calcDuration(cashFlows, dirtyPrice, ytm, settlement = new Date()) {
  const futureCFs = cashFlows
    .filter(cf => cf.date > settlement)
    .map(cf => ({ t: (cf.date - settlement) / MS_YEAR, amount: cf.amount }));

  if (futureCFs.length === 0) return { macaulay: 0, modified: 0, dv01: 0 };

  let macaulay = 0;
  let totalPV  = 0;

  for (const cf of futureCFs) {
    const pv = cf.amount / Math.pow(1 + ytm, cf.t);
    macaulay += cf.t * pv;
    totalPV  += pv;
  }

  if (totalPV === 0) return { macaulay: 0, modified: 0, dv01: 0 };

  macaulay /= totalPV;
  const modified = macaulay / (1 + ytm);
  const dv01     = dirtyPrice * modified / 10000; // variación por 1bp

  return { macaulay, modified, dv01 };
}

/**
 * Interés corrido (accrued interest).
 * Convención: actual/actual.
 */
function calcAccrued(annualCoupon, faceValue, lastCouponDate, nextCouponDate, settlement = new Date()) {
  if (!lastCouponDate || !nextCouponDate) return 0;
  const daysSince  = Math.max(0, (settlement - lastCouponDate) / MS_DAY);
  const periodDays = Math.max(1, (nextCouponDate - lastCouponDate) / MS_DAY);
  const halfCoupon = (annualCoupon / 2) * faceValue;
  return halfCoupon * (daysSince / periodDays);
}

/**
 * Conveniencia: calcula todo junto.
 * @param {Array}  cashFlows
 * @param {number} cleanPrice  — precio limpio (sin interés corrido)
 * @param {number} annualCoupon — tasa cupón anual (decimal)
 * @param {number} faceValue
 * @param {Date}   settlement
 */
function calcBond(cashFlows, cleanPrice, annualCoupon, faceValue = 100, settlement = new Date()) {
  if (!cashFlows || cashFlows.length === 0) return null;

  // Ordenar por fecha
  const sorted = [...cashFlows].sort((a, b) => a.date - b.date);
  const future = sorted.filter(cf => cf.date > settlement);
  if (future.length === 0) return null;

  // Interés corrido: período previo al primer cupón futuro
  const nextCoupon = future[0].date;
  const prevCoupons = sorted.filter(cf => cf.date <= settlement);
  const lastCoupon  = prevCoupons.length > 0
    ? prevCoupons[prevCoupons.length - 1].date
    : new Date(nextCoupon.getTime() - 182 * MS_DAY);

  const accrued    = calcAccrued(annualCoupon, faceValue, lastCoupon, nextCoupon, settlement);
  const dirtyPrice = cleanPrice + accrued;
  const ytm        = calcYTM(future, dirtyPrice, settlement);
  const dur        = calcDuration(future, dirtyPrice, ytm, settlement);
  const paridad    = (cleanPrice / faceValue) * 100;
  const currentYield = future[0].coupon ? (future[0].coupon * 2 / cleanPrice) * 100 : 0;

  return {
    cleanPrice,
    dirtyPrice:      Math.round(dirtyPrice * 1000) / 1000,
    accrued:         Math.round(accrued * 1000) / 1000,
    ytm:             ytm,
    ytmPct:          Math.round(ytm * 10000) / 100,  // en %
    macaulay:        Math.round(dur.macaulay * 1000) / 1000,
    modified:        Math.round(dur.modified * 1000) / 1000,
    dv01:            Math.round(dur.dv01 * 10000) / 10000,
    paridad:         Math.round(paridad * 100) / 100,
    currentYield:    Math.round(currentYield * 100) / 100,
  };
}

module.exports = { calcLecap, lecapPriceFromTEM, calcYTM, calcDuration, calcAccrued, calcBond };
