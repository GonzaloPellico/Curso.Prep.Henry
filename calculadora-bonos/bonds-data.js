/**
 * bonds-data.js
 *
 * Definición de instrumentos y generación de flujos de fondos.
 *
 * NOTA: Los flujos de GD30/AL30 son una aproximación basada en el
 * prospecto de reestructuración 2020. Para operaciones reales verificar
 * siempre con el prospecto oficial.
 */

// ── Helpers de fechas ─────────────────────────────────────────────────────────

function d(str) {
  return new Date(str + 'T12:00:00Z');
}

function addMonths(date, n) {
  const r = new Date(date);
  r.setUTCMonth(r.getUTCMonth() + n);
  return r;
}

// ── Generadores de flujos ─────────────────────────────────────────────────────

/**
 * Genera cupones semestrales (bono bullet) + amortización final.
 * @param {number} annualCoupon  — tasa anual (ej: 0.03625 = 3.625%)
 * @param {Date}   maturity
 * @param {number} faceValue     — valor nominal residual (default 100)
 * @param {number} freq          — pagos por año (2 = semestral, 1 = anual)
 */
function bulletFlows(annualCoupon, maturity, faceValue = 100, freq = 2) {
  const flows = [];
  const periodsMonths = 12 / freq;
  let pay = new Date(maturity);
  const dates = [];

  // Generar fechas hacia atrás desde vencimiento
  while (pay > new Date()) {
    dates.unshift(new Date(pay));
    pay = addMonths(pay, -periodsMonths);
  }

  const couponPmt = (annualCoupon / freq) * faceValue;
  for (let i = 0; i < dates.length; i++) {
    const isLast = i === dates.length - 1;
    flows.push({
      date:   dates[i],
      coupon: couponPmt,
      amort:  isLast ? faceValue : 0,
      amount: couponPmt + (isLast ? faceValue : 0),
    });
  }
  return flows;
}

/**
 * Genera los flujos de GD30 / AL30 (step-up + amortizante).
 * Estado desde marzo 2026:
 *   · VN residual ≈ 80 (se amortizaron 5% × 4 en 2024-2025)
 *   · 8 amortizaciones de 10 (Jul 2026 – Jul 2030) + cupones decrecientes
 */
function gd30Flows(residualPrincipal = 80) {
  const flows = [];
  const NOW = new Date('2026-03-11');

  // Definición: [fecha, cupon_anual_%, hay_amort_de_10]
  const schedule = [
    ['2026-07-09', 2.75,  false],
    ['2027-01-09', 2.75,  true ],  // amort → principal cae a 70
    ['2027-07-09', 3.875, true ],  // 60
    ['2028-01-09', 3.875, true ],  // 50
    ['2028-07-09', 3.875, true ],  // 40
    ['2029-01-09', 3.875, true ],  // 30
    ['2029-07-09', 3.875, true ],  // 20
    ['2030-01-09', 3.875, true ],  // 10
    ['2030-07-09', 3.875, true ],  // 0
  ];

  let remaining = residualPrincipal;
  const amortStep = residualPrincipal / 8; // 8 pagos de amortización

  for (const [dateStr, couponRate, hasAmort] of schedule) {
    const date = d(dateStr);
    if (date <= NOW) continue;

    const coupon = (couponRate / 100 / 2) * remaining;
    const amort  = hasAmort ? amortStep : 0;
    flows.push({ date, coupon, amort, amount: coupon + amort });
    if (hasAmort) remaining -= amortStep;
  }
  return flows;
}

/**
 * Genera flujos para GD38 (amortizante desde 2032).
 * Simplificado: bullet hasta 2031, luego 4 amortizaciones.
 */
function gd38Flows() {
  const coupon = 3.5 / 100;
  const flows  = bulletFlows(coupon, d('2038-01-09'), 100, 1); // anual, Jan 9
  return flows;
}

/**
 * Genera flujos para GD41 (amortizante desde ~2036).
 * Simplificado: bullet hasta 2036, luego semiannual amort.
 */
function gd41Flows() {
  const flows = [];
  const schedule = [];
  // Cupones semianuales 4.125% hasta 2035 (sin amort)
  let pay = d('2041-07-09');
  const dates = [];
  while (pay > new Date()) {
    dates.unshift(new Date(pay));
    pay = addMonths(pay, -6);
  }
  let remaining = 100;
  // Amortización: 6 pagos de ~16.67% desde Jul 2036 en adelante
  const amortDates = [
    '2036-07-09','2037-01-09','2037-07-09',
    '2038-01-09','2038-07-09','2039-01-09',
    '2039-07-09','2040-01-09','2040-07-09','2041-07-09'
  ];
  const amortSet = new Set(amortDates);
  const amortStep = 10;

  for (const date of dates) {
    const ds = date.toISOString().slice(0, 10);
    const coupon = (4.125 / 100 / 2) * remaining;
    const amort  = amortSet.has(ds) ? amortStep : 0;
    flows.push({ date, coupon, amort, amount: coupon + amort });
    remaining = Math.max(0, remaining - amort);
  }
  return flows;
}

// ── Definición de instrumentos ─────────────────────────────────────────────────

const LECAPS = [
  { ticker: 'S31M6',  name: 'LECAP Mar 2026',    maturity: d('2026-03-31'), faceValue: 100, currency: 'ARS' },
  { ticker: 'S17A6',  name: 'LECAP Abr 2026',    maturity: d('2026-04-17'), faceValue: 100, currency: 'ARS' },
  { ticker: 'S30A6',  name: 'LECAP Abr 2026 II', maturity: d('2026-04-30'), faceValue: 100, currency: 'ARS' },
  { ticker: 'S29M6',  name: 'LECAP May 2026',    maturity: d('2026-05-29'), faceValue: 100, currency: 'ARS' },
  { ticker: 'S30J6',  name: 'LECAP Jun 2026',    maturity: d('2026-06-30'), faceValue: 100, currency: 'ARS' },
  { ticker: 'S31JL6', name: 'LECAP Jul 2026',    maturity: d('2026-07-31'), faceValue: 100, currency: 'ARS' },
  { ticker: 'S28AG6', name: 'LECAP Ago 2026',    maturity: d('2026-08-28'), faceValue: 100, currency: 'ARS' },
  { ticker: 'S30S6',  name: 'LECAP Sep 2026',    maturity: d('2026-09-30'), faceValue: 100, currency: 'ARS' },
  { ticker: 'S30O6',  name: 'LECAP Oct 2026',    maturity: d('2026-10-30'), faceValue: 100, currency: 'ARS' },
  { ticker: 'S27N6',  name: 'LECAP Nov 2026',    maturity: d('2026-11-27'), faceValue: 100, currency: 'ARS' },
  { ticker: 'S18D6',  name: 'LECAP Dic 2026',    maturity: d('2026-12-18'), faceValue: 100, currency: 'ARS' },
];

const HARD_DOLLAR = [
  {
    ticker:   'GD30',
    name:     'GLOBAL 2030 (GD30)',
    maturity: d('2030-07-09'),
    coupon:   3.875,
    currency: 'USD',
    law:      'NY',
    flows:    () => gd30Flows(80),
  },
  {
    ticker:   'GD35',
    name:     'GLOBAL 2035 (GD35)',
    maturity: d('2035-07-09'),
    coupon:   3.625,
    currency: 'USD',
    law:      'NY',
    flows:    () => bulletFlows(0.03625, d('2035-07-09'), 100, 2),
  },
  {
    ticker:   'GD38',
    name:     'GLOBAL 2038 (GD38)',
    maturity: d('2038-01-09'),
    coupon:   3.5,
    currency: 'USD',
    law:      'NY',
    flows:    () => gd38Flows(),
  },
  {
    ticker:   'GD41',
    name:     'GLOBAL 2041 (GD41)',
    maturity: d('2041-07-09'),
    coupon:   4.125,
    currency: 'USD',
    law:      'NY',
    flows:    () => gd41Flows(),
  },
  {
    ticker:   'GD46',
    name:     'GLOBAL 2046 (GD46)',
    maturity: d('2046-07-09'),
    coupon:   4.625,
    currency: 'USD',
    law:      'NY',
    flows:    () => bulletFlows(0.04625, d('2046-07-09'), 100, 2),
  },
  {
    ticker:   'AL30',
    name:     'BONAR 2030 (AL30)',
    maturity: d('2030-07-09'),
    coupon:   3.875,
    currency: 'USD',
    law:      'ARG',
    flows:    () => gd30Flows(80),
  },
  {
    ticker:   'AL35',
    name:     'BONAR 2035 (AL35)',
    maturity: d('2035-07-09'),
    coupon:   3.625,
    currency: 'USD',
    law:      'ARG',
    flows:    () => bulletFlows(0.03625, d('2035-07-09'), 100, 2),
  },
  {
    ticker:   'AE38',
    name:     'BONAR 2038 (AE38)',
    maturity: d('2038-01-09'),
    coupon:   3.5,
    currency: 'USD',
    law:      'ARG',
    flows:    () => gd38Flows(),
  },
];

const ONS = [
  {
    ticker:   'YCA6O',
    name:     'YPF 2026',
    emisor:   'YPF S.A.',
    maturity: d('2026-07-28'),
    coupon:   8.5,
    currency: 'USD',
    flows:    () => bulletFlows(0.085, d('2026-07-28'), 100, 2),
  },
  {
    ticker:   'YPD26O',
    name:     'YPF 2029',
    emisor:   'YPF S.A.',
    maturity: d('2029-06-27'),
    coupon:   9.0,
    currency: 'USD',
    flows:    () => bulletFlows(0.090, d('2029-06-27'), 100, 2),
  },
  {
    ticker:   'MGC1O',
    name:     'PAMPA 2027',
    emisor:   'Pampa Energía',
    maturity: d('2027-07-21'),
    coupon:   7.375,
    currency: 'USD',
    flows:    () => bulletFlows(0.07375, d('2027-07-21'), 100, 2),
  },
  {
    ticker:   'TLC5O',
    name:     'TELECOM 2026',
    emisor:   'Telecom Argentina',
    maturity: d('2026-08-17'),
    coupon:   8.0,
    currency: 'USD',
    flows:    () => bulletFlows(0.080, d('2026-08-17'), 100, 2),
  },
  {
    ticker:   'IRCFO',
    name:     'IRSA 2028',
    emisor:   'IRSA Propiedades',
    maturity: d('2028-03-22'),
    coupon:   8.75,
    currency: 'USD',
    flows:    () => bulletFlows(0.0875, d('2028-03-22'), 100, 2),
  },
  {
    ticker:   'IRS5O',
    name:     'IRSA CP 2026',
    emisor:   'IRSA CP',
    maturity: d('2026-11-20'),
    coupon:   8.625,
    currency: 'USD',
    flows:    () => bulletFlows(0.08625, d('2026-11-20'), 100, 2),
  },
  {
    ticker:   'MSC3O',
    name:     'MASTELLONE 2026',
    emisor:   'Mastellone Hnos.',
    maturity: d('2026-07-10'),
    coupon:   12.625,
    currency: 'USD',
    flows:    () => bulletFlows(0.12625, d('2026-07-10'), 100, 2),
  },
];

module.exports = { LECAPS, HARD_DOLLAR, ONS };
