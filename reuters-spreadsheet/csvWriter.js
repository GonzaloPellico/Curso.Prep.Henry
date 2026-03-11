/**
 * csvWriter.js
 *
 * Escribe/actualiza el archivo CSV (la "planilla") cada vez que llegan datos nuevos.
 * El CSV puede abrirse en Excel, Google Sheets, LibreOffice Calc, etc.
 */

const fs   = require('fs');
const path = require('path');

const CSV_PATH = path.join(__dirname, 'data', 'quotes.csv');
const HEADER   = 'symbol,name,price,bid,ask,change_pct,volume,high,low,timestamp,source\n';

// Asegurar que existe el directorio data/
if (!fs.existsSync(path.dirname(CSV_PATH))) {
  fs.mkdirSync(path.dirname(CSV_PATH), { recursive: true });
}

/**
 * Escribe un snapshot completo al CSV (sobreescribe el archivo).
 * Ideal para tener siempre los valores más recientes.
 */
function writeSnapshot(quotes) {
  const rows = quotes.map(q => [
    q.symbol,
    `"${q.name}"`,
    q.price    != null ? q.price.toFixed(4)  : 'N/A',
    q.bid      != null ? q.bid.toFixed(4)    : 'N/A',
    q.ask      != null ? q.ask.toFixed(4)    : 'N/A',
    q.change   != null ? q.change.toFixed(2) : 'N/A',
    q.volume   != null ? q.volume            : 'N/A',
    q.high     != null ? q.high.toFixed(4)   : 'N/A',
    q.low      != null ? q.low.toFixed(4)    : 'N/A',
    q.timestamp,
    q.source,
  ].join(','));

  fs.writeFileSync(CSV_PATH, HEADER + rows.join('\n') + '\n', 'utf8');
  console.log(`[csv] Planilla actualizada → ${CSV_PATH}`);
}

/**
 * Agrega una fila al CSV histórico (append).
 * Útil para auditoría o análisis de series de tiempo.
 */
function appendHistory(quotes) {
  const histPath = path.join(__dirname, 'data', 'history.csv');
  const exists   = fs.existsSync(histPath);

  const rows = quotes.map(q => [
    q.symbol,
    q.price    != null ? q.price.toFixed(4)  : 'N/A',
    q.change   != null ? q.change.toFixed(2) : 'N/A',
    q.volume   != null ? q.volume            : 'N/A',
    q.timestamp,
  ].join(','));

  const chunk = (!exists ? 'symbol,price,change_pct,volume,timestamp\n' : '') + rows.join('\n') + '\n';
  fs.appendFileSync(histPath, chunk, 'utf8');
}

module.exports = { writeSnapshot, appendHistory, CSV_PATH };
