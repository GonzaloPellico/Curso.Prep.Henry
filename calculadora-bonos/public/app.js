/**
 * app.js — BondCalc AR Frontend
 *
 * · WebSocket para precios en tiempo real
 * · Renders de tablas con flash en cambios de precio
 * · Calculadoras de LECAP, Hard Dollar y ONs
 * · Calculadora manual genérica
 */

'use strict';

// ── Datos recibidos del servidor ──────────────────────────────────────────────
let liveData   = null;
let prevPrices = {};

// ── Utilidades ────────────────────────────────────────────────────────────────

const fmt = {
  pct:   (v, d = 2) => v != null ? v.toFixed(d) + '%' : '—',
  num:   (v, d = 2) => v != null ? v.toFixed(d)       : '—',
  usd:   (v)        => v != null ? 'USD ' + v.toFixed(2) : '—',
  days:  (v)        => v != null ? v + 'd'              : '—',
};

function today() {
  return new Date().toISOString().slice(0, 10);
}

function parseDate(str) {
  if (!str) return new Date();
  return new Date(str + 'T12:00:00Z');
}

// ── Cálculos financieros (replicados en browser) ──────────────────────────────

const MS_DAY    = 86400000;
const MS_YEAR   = 365.25 * MS_DAY;
const DAYS_MONTH = 30.4375;

function calcLecap(price, maturityDate, settlement = new Date()) {
  const days = Math.max(0, Math.round((maturityDate - settlement) / MS_DAY));
  if (days === 0 || price <= 0) return null;
  const months     = days / DAYS_MONTH;
  const tem        = Math.pow(100 / price, 1 / months) - 1;
  const tna        = tem * 12;
  const tea        = Math.pow(1 + tem, 12) - 1;
  const totalReturn = (100 / price - 1);
  return { days, months, tem, tna, tea, totalReturn };
}

function calcLecapFromDays(price, days) {
  if (days <= 0 || price <= 0) return null;
  const months     = days / DAYS_MONTH;
  const tem        = Math.pow(100 / price, 1 / months) - 1;
  return { days, months, tem, tna: tem * 12, tea: Math.pow(1 + tem, 12) - 1, totalReturn: 100/price - 1 };
}

// Genera flujos para bono bullet genérico (browser)
function makeBulletFlows(annualCoupon, maturityDate, faceValue, freq, settlement) {
  const flows    = [];
  const months   = 12 / freq;
  let   pay      = new Date(maturityDate);
  const dates    = [];

  while (pay > settlement) {
    dates.unshift(new Date(pay));
    pay = new Date(pay);
    pay.setUTCMonth(pay.getUTCMonth() - months);
  }

  const cpmt = (annualCoupon / freq) * faceValue;
  dates.forEach((d, i) => {
    const isLast = i === dates.length - 1;
    flows.push({ date: d, amount: cpmt + (isLast ? faceValue : 0) });
  });
  return flows;
}

function ytmNewton(flows, dirtyPrice, settlement) {
  const cfs = flows
    .filter(c => c.date > settlement)
    .map(c => ({ t: (c.date - settlement) / MS_YEAR, a: c.amount }));

  if (!cfs.length) return 0;

  let r = 0.10;
  for (let i = 0; i < 300; i++) {
    let pv = 0, dpv = 0;
    for (const c of cfs) {
      const disc = Math.pow(1 + r, c.t);
      pv  +=  c.a / disc;
      dpv += -c.t * c.a / (disc * (1 + r));
    }
    const diff = pv - dirtyPrice;
    if (Math.abs(diff) < 1e-8) break;
    if (Math.abs(dpv) < 1e-14) break;
    r -= diff / dpv;
    if (r < -0.9999) r = -0.9999;
    if (r > 20) r = 20;
  }
  return r;
}

function durationCalc(flows, dirtyPrice, ytm, settlement) {
  const cfs = flows
    .filter(c => c.date > settlement)
    .map(c => ({ t: (c.date - settlement) / MS_YEAR, a: c.amount }));

  let mac = 0, tpv = 0;
  for (const c of cfs) {
    const pv = c.a / Math.pow(1 + ytm, c.t);
    mac += c.t * pv;
    tpv += pv;
  }
  if (!tpv) return { mac: 0, mod: 0, dv01: 0 };
  mac /= tpv;
  const mod  = mac / (1 + ytm);
  const dv01 = dirtyPrice * mod / 10000;
  return { mac, mod, dv01 };
}

// ── Render: LECAPs ────────────────────────────────────────────────────────────

function renderLecaps(bonds) {
  const tbody = document.getElementById('tbody-lecaps');
  if (!bonds || !bonds.length) { tbody.innerHTML = '<tr><td colspan="9" class="empty-state">Sin datos</td></tr>'; return; }

  const now = new Date();
  tbody.innerHTML = bonds.map(b => {
    const mat   = new Date(b.maturity);
    const days  = Math.max(0, Math.round((mat - now) / MS_DAY));
    const calc  = b.price > 0 ? calcLecap(b.price, mat, now) : null;
    const prev  = prevPrices[b.ticker];
    const trend = prev == null ? 'neutral' : b.price > prev ? 'up' : b.price < prev ? 'down' : 'neutral';
    prevPrices[b.ticker] = b.price;

    const chgClass = b.changePercent > 0 ? 'up' : b.changePercent < 0 ? 'down' : 'neutral';
    const chgSign  = b.changePercent > 0 ? '+' : '';

    return `<tr class="${trend !== 'neutral' ? 'flash-' + trend : ''}" data-ticker="${b.ticker}">
      <td class="ticker-cell">${b.ticker}</td>
      <td style="color:var(--text-muted);font-size:12px">${b.name}</td>
      <td class="mat-cell">${mat.toLocaleDateString('es-AR', {day:'2-digit',month:'short',year:'2-digit'})}</td>
      <td class="num days-cell">${days > 0 ? days : '—'}</td>
      <td class="num price-cell ${trend}"><span class="mono">${b.price > 0 ? b.price.toFixed(2) : '—'}</span></td>
      <td class="num yield-cell">${calc ? fmt.pct(calc.tem * 100, 2) : '—'}</td>
      <td class="num yield-cell">${calc ? fmt.pct(calc.tna * 100, 2) : '—'}</td>
      <td class="num yield-cell">${calc ? fmt.pct(calc.tea * 100, 2) : '—'}</td>
      <td class="num"><span class="change-cell ${chgClass}">${chgSign}${b.changePercent.toFixed(2)}%</span></td>
    </tr>`;
  }).join('');

  // Populate select
  const sel = document.getElementById('lc-select');
  sel.innerHTML = '<option value="">— seleccionar —</option>' +
    bonds.map(b => `<option value="${b.ticker}">${b.ticker} · ${b.name}</option>`).join('');
}

// ── Render: Hard Dollar ───────────────────────────────────────────────────────

function renderHardDollar(bonds) {
  const tbody = document.getElementById('tbody-hd');
  if (!bonds || !bonds.length) { tbody.innerHTML = '<tr><td colspan="9" class="empty-state">Sin datos</td></tr>'; return; }

  const now = new Date();
  tbody.innerHTML = bonds.map(b => {
    const mat   = new Date(b.maturity);
    const flows = makeBulletFlows(b.coupon / 100, mat, 100, 2, now);
    const ytm   = b.price > 0 ? ytmNewton(flows, b.price, now) : 0;
    const dur   = b.price > 0 ? durationCalc(flows, b.price, ytm, now) : { mod: 0 };
    const paridad = b.price > 0 ? (b.price).toFixed(1) : '—';
    const trend = prevPrices[b.ticker] == null ? 'neutral'
                : b.price > prevPrices[b.ticker] ? 'up'
                : b.price < prevPrices[b.ticker] ? 'down' : 'neutral';
    prevPrices[b.ticker] = b.price;

    const chgClass = b.changePercent > 0 ? 'up' : b.changePercent < 0 ? 'down' : 'neutral';
    const chgSign  = b.changePercent > 0 ? '+' : '';
    const law      = b.law || 'NY';
    const lawCls   = law === 'NY' ? 'ny' : 'arg';

    return `<tr class="${trend !== 'neutral' ? 'flash-' + trend : ''}" data-ticker="${b.ticker}">
      <td><span class="ticker-cell">${b.ticker}</span></td>
      <td style="font-size:12px;color:var(--text-muted)">
        ${b.name} <span class="law-badge ${lawCls}">${law}</span>
      </td>
      <td class="mat-cell">${mat.toLocaleDateString('es-AR', {month:'short',year:'numeric'})}</td>
      <td class="num" style="font-family:var(--font-mono);color:var(--text-muted)">${b.coupon?.toFixed(3)}%</td>
      <td class="num price-cell ${trend}">${b.price > 0 ? b.price.toFixed(2) : '—'}</td>
      <td class="num" style="font-family:var(--font-mono)">${paridad}</td>
      <td class="num yield-cell">${ytm ? fmt.pct(ytm * 100, 2) : '—'}</td>
      <td class="num" style="font-family:var(--font-mono)">${dur.mod ? dur.mod.toFixed(2) : '—'}</td>
      <td class="num"><span class="change-cell ${chgClass}">${chgSign}${b.changePercent.toFixed(2)}%</span></td>
    </tr>`;
  }).join('');

  const sel = document.getElementById('hd-select');
  sel.innerHTML = '<option value="">— seleccionar —</option>' +
    bonds.map(b => `<option value="${b.ticker}">${b.ticker} · ${b.name}</option>`).join('');
}

// ── Render: ONs ───────────────────────────────────────────────────────────────

function renderONs(bonds) {
  const tbody = document.getElementById('tbody-ons');
  if (!bonds || !bonds.length) { tbody.innerHTML = '<tr><td colspan="9" class="empty-state">Sin datos</td></tr>'; return; }

  const now = new Date();
  tbody.innerHTML = bonds.map(b => {
    const mat   = new Date(b.maturity);
    const flows = makeBulletFlows(b.coupon / 100, mat, 100, 2, now);
    const ytm   = b.price > 0 ? ytmNewton(flows, b.price, now) : 0;
    const dur   = b.price > 0 ? durationCalc(flows, b.price, ytm, now) : { mod: 0 };
    const trend = prevPrices[b.ticker] == null ? 'neutral'
                : b.price > prevPrices[b.ticker] ? 'up'
                : b.price < prevPrices[b.ticker] ? 'down' : 'neutral';
    prevPrices[b.ticker] = b.price;

    const chgClass = b.changePercent > 0 ? 'up' : b.changePercent < 0 ? 'down' : 'neutral';
    const chgSign  = b.changePercent > 0 ? '+' : '';

    return `<tr class="${trend !== 'neutral' ? 'flash-' + trend : ''}" data-ticker="${b.ticker}">
      <td><span class="ticker-cell">${b.ticker}</span></td>
      <td style="font-size:12px;color:var(--text-muted)">${b.emisor || b.name}</td>
      <td class="mat-cell">${mat.toLocaleDateString('es-AR', {month:'short',year:'numeric'})}</td>
      <td class="num" style="font-family:var(--font-mono);color:var(--text-muted)">${b.coupon?.toFixed(3)}%</td>
      <td class="num price-cell ${trend}">${b.price > 0 ? b.price.toFixed(2) : '—'}</td>
      <td class="num" style="font-family:var(--font-mono)">${b.price > 0 ? b.price.toFixed(1) : '—'}</td>
      <td class="num yield-cell">${ytm ? fmt.pct(ytm * 100, 2) : '—'}</td>
      <td class="num" style="font-family:var(--font-mono)">${dur.mod ? dur.mod.toFixed(2) : '—'}</td>
      <td class="num"><span class="change-cell ${chgClass}">${chgSign}${b.changePercent.toFixed(2)}%</span></td>
    </tr>`;
  }).join('');

  const sel = document.getElementById('on-select');
  sel.innerHTML = '<option value="">— seleccionar —</option>' +
    bonds.map(b => `<option value="${b.ticker}">${b.ticker} · ${(b.emisor || b.name)}</option>`).join('');
}

// ── Calculadoras ──────────────────────────────────────────────────────────────

function showResultsLecap(el, price, days) {
  const calc = calcLecapFromDays(price, days);
  if (!calc) { el.innerHTML = '<p style="color:var(--down);font-size:13px">Datos inválidos</p>'; return; }

  el.innerHTML = `
    <div class="results-grid">
      <div class="result-item">
        <span class="result-label">TEM</span>
        <span class="result-value accent">${fmt.pct(calc.tem * 100, 3)}</span>
      </div>
      <div class="result-item">
        <span class="result-label">TNA</span>
        <span class="result-value accent">${fmt.pct(calc.tna * 100, 2)}</span>
      </div>
      <div class="result-item">
        <span class="result-label">TEA</span>
        <span class="result-value accent">${fmt.pct(calc.tea * 100, 2)}</span>
      </div>
      <div class="result-item">
        <span class="result-label">Rendimiento total</span>
        <span class="result-value up">${fmt.pct(calc.totalReturn * 100, 2)}</span>
      </div>
    </div>
    <div class="result-meta">
      <span class="result-meta-item">Días: <strong>${calc.days}</strong></span>
      <span class="result-meta-item">Meses: <strong>${calc.months.toFixed(1)}</strong></span>
      <span class="result-meta-item">Precio: <strong>${price.toFixed(2)}%</strong></span>
    </div>`;
}

function showResultsBond(el, price, annualCoupon, maturityDate, freq, settlement) {
  const flows = makeBulletFlows(annualCoupon / 100, maturityDate, 100, freq, settlement);
  if (!flows.length) { el.innerHTML = '<p style="color:var(--down);font-size:13px">No hay flujos futuros</p>'; return; }

  const ytm  = ytmNewton(flows, price, settlement);
  const dur  = durationCalc(flows, price, ytm, settlement);
  const days = Math.round((maturityDate - settlement) / MS_DAY);
  const paridad = price.toFixed(1);
  const yld = (ytm * 100).toFixed(2);

  el.innerHTML = `
    <div class="results-grid">
      <div class="result-item">
        <span class="result-label">TIR (YTM)</span>
        <span class="result-value accent">${yld}%</span>
      </div>
      <div class="result-item">
        <span class="result-label">Dur. Macaulay</span>
        <span class="result-value">${dur.mac.toFixed(2)}a</span>
      </div>
      <div class="result-item">
        <span class="result-label">Dur. Modificada</span>
        <span class="result-value">${dur.mod.toFixed(2)}</span>
      </div>
      <div class="result-item">
        <span class="result-label">DV01</span>
        <span class="result-value">${dur.dv01.toFixed(4)}</span>
      </div>
    </div>
    <div class="result-meta">
      <span class="result-meta-item">Precio: <strong>${price.toFixed(2)}</strong></span>
      <span class="result-meta-item">Paridad: <strong>${paridad}%</strong></span>
      <span class="result-meta-item">Días: <strong>${days}</strong></span>
      <span class="result-meta-item">Cupón: <strong>${(annualCoupon).toFixed(3)}%</strong></span>
      <span class="result-meta-item">Spread +100bp → precio: <strong>${(price - dur.dv01 * 100).toFixed(2)}</strong></span>
    </div>`;
}

// ── Event handlers — LECAPs ───────────────────────────────────────────────────

document.getElementById('lc-select').addEventListener('change', e => {
  const ticker = e.target.value;
  if (!ticker || !liveData) return;
  const bond = liveData.lecaps.find(b => b.ticker === ticker);
  if (bond) {
    document.getElementById('lc-price').value = bond.price.toFixed(2);
  }
});

document.getElementById('btn-calc-lc').addEventListener('click', () => {
  const price    = parseFloat(document.getElementById('lc-price').value);
  const ticker   = document.getElementById('lc-select').value;
  const dateVal  = document.getElementById('lc-date').value || today();
  const settlement = parseDate(dateVal);
  const el       = document.getElementById('res-lecap');

  let days = 0;
  if (ticker && liveData) {
    const bond = liveData.lecaps.find(b => b.ticker === ticker);
    if (bond) {
      const mat = new Date(bond.maturity);
      days = Math.max(0, Math.round((mat - settlement) / MS_DAY));
    }
  }

  if (!price || price <= 0) { el.innerHTML = '<p style="color:var(--down);font-size:13px">Ingresá un precio válido</p>'; return; }
  if (!days)                 { el.innerHTML = '<p style="color:var(--down);font-size:13px">Seleccioná una LECAP</p>'; return; }

  showResultsLecap(el, price, days);
});

// ── Event handlers — Hard Dollar ──────────────────────────────────────────────

document.getElementById('hd-select').addEventListener('change', e => {
  const ticker = e.target.value;
  if (!ticker || !liveData) return;
  const bond = liveData.hardDollar.find(b => b.ticker === ticker);
  if (bond) document.getElementById('hd-price').value = bond.price.toFixed(2);
});

document.getElementById('btn-calc-hd').addEventListener('click', () => {
  const price   = parseFloat(document.getElementById('hd-price').value);
  const ticker  = document.getElementById('hd-select').value;
  const dateVal = document.getElementById('hd-date').value || today();
  const settlement = parseDate(dateVal);
  const el      = document.getElementById('res-hd');

  if (!price || price <= 0) { el.innerHTML = '<p style="color:var(--down);font-size:13px">Ingresá un precio válido</p>'; return; }
  if (!ticker)               { el.innerHTML = '<p style="color:var(--down);font-size:13px">Seleccioná un bono</p>'; return; }

  const bond = liveData?.hardDollar.find(b => b.ticker === ticker);
  if (!bond) { el.innerHTML = '<p style="color:var(--down);font-size:13px">Bono no encontrado</p>'; return; }

  showResultsBond(el, price, bond.coupon, new Date(bond.maturity), 2, settlement);
});

// ── Event handlers — ONs ──────────────────────────────────────────────────────

document.getElementById('on-select').addEventListener('change', e => {
  const ticker = e.target.value;
  if (!ticker || !liveData) return;
  const bond = liveData.ons.find(b => b.ticker === ticker);
  if (bond) document.getElementById('on-price').value = bond.price.toFixed(2);
});

document.getElementById('btn-calc-on').addEventListener('click', () => {
  const price   = parseFloat(document.getElementById('on-price').value);
  const ticker  = document.getElementById('on-select').value;
  const dateVal = document.getElementById('on-date').value || today();
  const settlement = parseDate(dateVal);
  const el      = document.getElementById('res-on');

  if (!price || price <= 0) { el.innerHTML = '<p style="color:var(--down);font-size:13px">Ingresá un precio válido</p>'; return; }
  if (!ticker)               { el.innerHTML = '<p style="color:var(--down);font-size:13px">Seleccioná una ON</p>'; return; }

  const bond = liveData?.ons.find(b => b.ticker === ticker);
  if (!bond) { el.innerHTML = '<p style="color:var(--down);font-size:13px">ON no encontrada</p>'; return; }

  showResultsBond(el, price, bond.coupon, new Date(bond.maturity), 2, settlement);
});

// ── Calculadora Manual ────────────────────────────────────────────────────────

document.getElementById('btn-m-lc').addEventListener('click', () => {
  const price = parseFloat(document.getElementById('m-lc-price').value);
  const days  = parseInt(document.getElementById('m-lc-days').value);
  const el    = document.getElementById('res-m-lc');
  if (!price || !days) { el.innerHTML = '<p style="color:var(--down);font-size:13px">Completá precio y días</p>'; return; }
  showResultsLecap(el, price, days);
});

document.getElementById('btn-m-bd').addEventListener('click', () => {
  const price  = parseFloat(document.getElementById('m-bd-price').value);
  const coupon = parseFloat(document.getElementById('m-bd-coupon').value);
  const years  = parseFloat(document.getElementById('m-bd-years').value);
  const freq   = parseInt(document.getElementById('m-bd-freq').value);
  const el     = document.getElementById('res-m-bd');

  if (!price || !coupon || !years) { el.innerHTML = '<p style="color:var(--down);font-size:13px">Completá todos los campos</p>'; return; }

  const settlement = new Date();
  const maturity   = new Date(settlement.getTime() + years * MS_YEAR);
  showResultsBond(el, price, coupon, maturity, freq, settlement);
});

// ── Tabs ──────────────────────────────────────────────────────────────────────

document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll('.tab').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === tab);
      b.setAttribute('aria-selected', b.dataset.tab === tab);
    });
    document.querySelectorAll('.panel').forEach(p => {
      p.classList.toggle('active', p.id === 'panel-' + tab);
    });
  });
});

// ── Tema claro / oscuro ───────────────────────────────────────────────────────

const themeBtn  = document.getElementById('themeBtn');
const htmlEl    = document.documentElement;
let   isDark    = true;

themeBtn.addEventListener('click', () => {
  isDark = !isDark;
  htmlEl.setAttribute('data-theme', isDark ? 'dark' : 'light');
  themeBtn.title = isDark ? 'Modo claro' : 'Modo oscuro';
});

// ── Estado conexión ───────────────────────────────────────────────────────────

function setStatus(state, label, source = '') {
  const dot = document.getElementById('statusDot');
  const lbl = document.getElementById('statusLabel');
  const src = document.getElementById('statusSource');
  dot.className  = 'status-indicator ' + state;
  lbl.textContent = label;
  src.textContent = source ? source.toUpperCase() : '';
}

function updateClock(isoStr) {
  const el = document.getElementById('updateClock');
  if (!isoStr) return;
  const d = new Date(isoStr);
  el.textContent = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

// ── WebSocket ─────────────────────────────────────────────────────────────────

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws    = new WebSocket(`${proto}://${location.host}`);

  setStatus('connecting', 'Conectando…');

  ws.onopen = () => {
    setStatus('connected', 'En línea');
    console.log('[ws] conectado');
  };

  ws.onmessage = ({ data }) => {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }

    if (msg.type === 'snapshot' || msg.type === 'update') {
      liveData = msg.data;
      updateClock(msg.updatedAt);
      setStatus('connected', 'En línea', msg.source);
      renderLecaps(liveData.lecaps);
      renderHardDollar(liveData.hardDollar);
      renderONs(liveData.ons);
    }

    if (msg.type === 'error') {
      setStatus('connected', 'Error parcial', 'demo');
    }
  };

  ws.onclose = () => {
    setStatus('disconnected', 'Desconectado — reconectando…');
    setTimeout(connect, 4000);
  };

  ws.onerror = () => {
    setStatus('disconnected', 'Error de conexión');
  };
}

// ── Inicialización ────────────────────────────────────────────────────────────

// Setear fecha de hoy en los inputs de fecha
document.querySelectorAll('input[type="date"]').forEach(el => {
  el.value = today();
  el.max   = new Date(Date.now() + 365 * 2 * MS_DAY).toISOString().slice(0,10);
});

// Intentar REST primero, luego abrir WS
fetch('/api/prices')
  .then(r => r.json())
  .then(({ data, updatedAt, source }) => {
    if (data) {
      liveData = data;
      updateClock(updatedAt);
      setStatus('connected', 'En línea', source);
      renderLecaps(data.lecaps);
      renderHardDollar(data.hardDollar);
      renderONs(data.ons);
    }
  })
  .catch(() => {})
  .finally(() => connect());
