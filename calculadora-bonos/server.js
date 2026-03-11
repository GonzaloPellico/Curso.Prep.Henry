/**
 * server.js
 *
 * Servidor principal:
 *  - HTTP  → sirve la calculadora en http://localhost:3001
 *  - WebSocket → pushea precios en tiempo real al browser
 *  - Polling → consulta BYMA / Yahoo Finance / demo cada INTERVAL segundos
 */

const express   = require('express');
const http      = require('http');
const WebSocket = require('ws');
const path      = require('path');
const { fetchAllPrices } = require('./fetcher');

const PORT     = process.env.PORT     || 3001;
const INTERVAL = parseInt(process.env.INTERVAL || '30'); // segundos

const app    = express();
const server = http.createServer(app);
const wss    = new WebSocket.Server({ server });

app.use(express.static(path.join(__dirname, 'public')));

// Endpoint REST — último snapshot
app.get('/api/prices', (req, res) => {
  res.json({ data: lastData, updatedAt: lastUpdate, source: lastSource });
});

// ── WebSocket ──────────────────────────────────────────────────────────────────

let lastData   = null;
let lastUpdate = null;
let lastSource = 'demo';

function broadcast(payload) {
  const msg = JSON.stringify(payload);
  wss.clients.forEach(c => {
    if (c.readyState === WebSocket.OPEN) c.send(msg);
  });
}

wss.on('connection', ws => {
  console.log('[ws] cliente conectado');
  if (lastData) {
    ws.send(JSON.stringify({ type: 'snapshot', data: lastData, updatedAt: lastUpdate, source: lastSource }));
  }
  ws.on('close', () => console.log('[ws] cliente desconectado'));
  ws.on('error', err => console.error('[ws] error:', err.message));
});

// ── Loop de actualización ──────────────────────────────────────────────────────

async function update() {
  try {
    const { data, source } = await fetchAllPrices(lastData);
    lastData   = data;
    lastUpdate = new Date().toISOString();
    lastSource = source;

    broadcast({ type: 'update', data, updatedAt: lastUpdate, source });
    console.log(`[${new Date().toLocaleTimeString('es-AR')}] ${source.toUpperCase()} — precios actualizados`);
  } catch (err) {
    console.error('[update] error:', err.message);
    broadcast({ type: 'error', message: err.message });
  }
}

// ── Arranque ───────────────────────────────────────────────────────────────────

server.listen(PORT, async () => {
  console.log(`
┌─────────────────────────────────────────────────────┐
│  Calculadora de Bonos AR                            │
│  http://localhost:${PORT}                              │
│  Actualización cada ${INTERVAL}s                          │
│  Fuentes: BYMA → Yahoo Finance → Demo               │
└─────────────────────────────────────────────────────┘
`);
  await update();
  setInterval(update, INTERVAL * 1000);
});
