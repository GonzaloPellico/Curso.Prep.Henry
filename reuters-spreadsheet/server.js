/**
 * server.js
 *
 * Servidor principal:
 *  - HTTP  → sirve la planilla HTML en tiempo real (puerto 3000)
 *  - WebSocket → pushea actualizaciones al browser sin que el usuario refresque
 *  - Polling loop → consulta Reuters/Yahoo cada INTERVAL segundos
 *  - CSV   → actualiza el archivo local quotes.csv en cada ciclo
 *
 * Uso:
 *   node server.js
 *   Abrir http://localhost:3000
 */

const express    = require('express');
const http       = require('http');
const WebSocket  = require('ws');
const path       = require('path');

const { fetchQuotes }              = require('./fetcher');
const { writeSnapshot, appendHistory } = require('./csvWriter');

// ─── Configuración ─────────────────────────────────────────────────────────────

const PORT     = process.env.PORT     || 3000;
const INTERVAL = process.env.INTERVAL || 15;   // segundos entre actualizaciones

// ─── App & HTTP server ─────────────────────────────────────────────────────────

const app    = express();
const server = http.createServer(app);

app.use(express.static(path.join(__dirname, 'public')));

// Endpoint REST para obtener el último snapshot
app.get('/api/quotes', (req, res) => {
  res.json({ quotes: lastQuotes, updatedAt: lastUpdate });
});

// ─── WebSocket server ──────────────────────────────────────────────────────────

const wss = new WebSocket.Server({ server });

wss.on('connection', (ws) => {
  console.log('[ws] Cliente conectado');

  // Enviar el último snapshot inmediatamente al conectarse
  if (lastQuotes.length > 0) {
    ws.send(JSON.stringify({ type: 'snapshot', quotes: lastQuotes, updatedAt: lastUpdate }));
  }

  ws.on('close', () => console.log('[ws] Cliente desconectado'));
});

function broadcast(data) {
  const msg = JSON.stringify(data);
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) client.send(msg);
  });
}

// ─── Estado compartido ─────────────────────────────────────────────────────────

let lastQuotes = [];
let lastUpdate = null;
let prevPrices = {};   // para detectar variaciones de precio

// ─── Loop de actualización ─────────────────────────────────────────────────────

async function update() {
  try {
    const quotes = await fetchQuotes();

    // Marcar qué símbolos subieron / bajaron vs la actualización anterior
    const enriched = quotes.map(q => {
      const prev   = prevPrices[q.symbol];
      const trend  = prev == null ? 'neutral'
                   : q.price > prev ? 'up'
                   : q.price < prev ? 'down'
                   : 'neutral';
      prevPrices[q.symbol] = q.price;
      return { ...q, trend };
    });

    lastQuotes = enriched;
    lastUpdate = new Date().toISOString();

    // Persistir CSV
    writeSnapshot(enriched);
    appendHistory(enriched);

    // Push a todos los browsers conectados
    broadcast({ type: 'update', quotes: enriched, updatedAt: lastUpdate });

    console.log(`[server] ${quotes.length} cotizaciones actualizadas a las ${lastUpdate}`);
  } catch (err) {
    console.error('[server] Error al obtener datos:', err.message);
    broadcast({ type: 'error', message: err.message });
  }
}

// ─── Arranque ──────────────────────────────────────────────────────────────────

server.listen(PORT, async () => {
  console.log(`\n┌─────────────────────────────────────────────────┐`);
  console.log(`│  Reuters Real-Time Spreadsheet                  │`);
  console.log(`│  http://localhost:${PORT}                          │`);
  console.log(`│  Intervalo de actualización: ${INTERVAL}s              │`);
  console.log(`└─────────────────────────────────────────────────┘\n`);

  // Primera actualización inmediata
  await update();

  // Polling periódico
  setInterval(update, INTERVAL * 1000);
});
