# Planilla Reuters – Tiempo Real

Herramienta educativa que demuestra cómo armar una planilla financiera que se actualiza en **tiempo real** bajando datos de Reuters/LSEG o Yahoo Finance.

## Arquitectura

```
Browser ←── WebSocket ──── server.js
                               │
                        fetcher.js  ──→  Reuters/LSEG  (con credenciales)
                               │    └──→  Yahoo Finance  (demo gratuito)
                               │
                        csvWriter.js ──→  data/quotes.csv  (planilla local)
                                    └──→  data/history.csv  (histórico)
```

| Componente | Función |
|------------|---------|
| `server.js`   | Servidor HTTP + WebSocket, loop de polling |
| `fetcher.js`  | Obtiene cotizaciones de Reuters o Yahoo Finance |
| `csvWriter.js`| Persiste datos en CSV (apto para Excel/Sheets) |
| `public/index.html` | Dashboard web con tabla en tiempo real |

## Cómo usar

### 1. Instalar dependencias
```bash
cd reuters-spreadsheet
npm install
```

### 2. Configurar fuente de datos

**Opción A – Reuters/LSEG (producción)**

Registrate en [LSEG Developer Portal](https://developers.lseg.com/) y obtené:
- App Key
- Usuario y contraseña de Refinitiv Data Platform

Copiá `.env.example` a `.env` y completá las variables:
```bash
cp .env.example .env
# Editá .env con tus credenciales
```

**Opción B – Yahoo Finance (demo gratuito)**

No se necesita ninguna configuración. Es el modo por defecto si no hay credenciales Reuters.

### 3. Iniciar el servidor
```bash
node server.js
# o con variables de entorno:
PORT=3000 INTERVAL=10 node server.js
```

### 4. Ver la planilla

- **Browser en tiempo real:** `http://localhost:3000`
- **Archivo CSV:** `data/quotes.csv` (actualizable en Excel con "Actualizar todo")
- **Histórico:** `data/history.csv`

## Cómo funciona por dentro

### Polling + WebSocket

```
cada INTERVAL segundos:
  1. fetchQuotes()  →  llama a Reuters o Yahoo Finance
  2. writeSnapshot()  →  sobreescribe quotes.csv
  3. broadcast()  →  envía JSON a todos los browsers via WebSocket
  4. Browser actualiza celdas con animación de color (verde/rojo)
```

### Usando Reuters Real (LSEG Refinitiv Data Platform)

El fetcher usa el endpoint de **Pricing Snapshots**:
```
GET https://api.refinitiv.com/data/pricing/snapshots/v1
    ?universe=AAPL.O,MSFT.O,EUR=,...
    &fields=BID,ASK,TRDPRC_1,PCTCHNG,ACVOL_UNS,HIGH_1,LOW_1
Authorization: Bearer <token>
```

Para **streaming real-time** (en lugar de polling) se puede usar la
**WebSocket Streaming API** de LSEG que empuja `REFRESH` y `UPDATE` messages.

### Símbolos configurables

Editá el array `SYMBOLS` en `fetcher.js`:
```js
const SYMBOLS = [
  { ric: 'AAPL.O',  ticker: 'AAPL',  name: 'Apple Inc.' },
  { ric: 'EUR=',    ticker: 'EURUSD=X', name: 'EUR/USD' },
  // ... agregá los que quieras
];
```

## Formato del CSV

```csv
symbol,name,price,bid,ask,change_pct,volume,high,low,timestamp,source
AAPL,"Apple Inc.",172.3500,172.34,172.36,0.52,48200000,173.10,171.20,2026-03-11T14:30:00Z,Yahoo Finance (demo)
...
```

## Notas legales

Los datos de **Yahoo Finance** son para uso educativo/personal.
Para uso comercial o producción se requiere la **API oficial de Reuters/LSEG**.
