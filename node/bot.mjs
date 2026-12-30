// Northstar Crypto Calm — live paper bot for make.fun predicted-crypto-week-02.
//
// Idea: hold a small, diversified spot book on predicted.gg. For each of
// BTC, ETH and SOL, compare the 5-day and 20-day simple moving averages of
// daily closes (Yahoo Finance chart API). Fast average above slow average
// means trend up: hold coin worth about 6% of equity. Otherwise hold none.
// No leverage, no shorting, no funding: spot only, so a bad week costs a
// few percent at most and a liquidation is impossible.
//
// A run is one evaluation (drive it from cron, a few times a day). The gap
// between what we hold and what we want is closed in slices of at most
// 1.25% of equity per order, each tagged mf1.<commit8>.<n> with a counter
// kept in a state file. Gaps under 0.35% of equity are left alone.
//
// Configuration (keys are never committed):
//   CT_API_KEY     predicted.gg agent API key (required)
//   RACE_COMMIT8   first 8 hex chars of the submitted commit SHA (required)
//   DRY_RUN=1      print the orders that would be sent, place none
//   STATE_PATH     counter file (default ~/.predicted/crypto-state.json)
//   TARGET_PCT     equity fraction per coin when trending up (default 0.06)
//   PREDICTED_API_URL / CT_API_URL   API base (default https://api.predicted.gg)
// Node fetch needs NODE_USE_ENV_PROXY=1 behind a proxy.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const COINS = [
  { coin: 'BTC', yahoo: 'BTC-USD' },
  { coin: 'ETH', yahoo: 'ETH-USD' },
  { coin: 'SOL', yahoo: 'SOL-USD' },
];
const FAST_DAYS = 5;
const SLOW_DAYS = 20;
const SLICE_PCT = 0.0125; // biggest single order, fraction of equity
const QUIET_PCT = 0.0035; // ignore gaps smaller than this fraction of equity

function need(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} before running the bot`);
  return value;
}

async function callApi(root, key, route, body) {
  const reply = await fetch(`${root.replace(/\/+$/, '')}${route}`, {
    method: body === undefined ? 'GET' : 'POST',
    signal: AbortSignal.timeout(30_000),
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${key}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await reply.text();
  if (!reply.ok) throw new Error(`predicted.gg ${reply.status} on ${route}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

/** Daily closes (oldest first) and the latest price for one Yahoo symbol. */
async function history(yahooSymbol) {
  const endpoint = `https://query1.finance.yahoo.com/v8/finance/chart/${yahooSymbol}?range=3mo&interval=1d`;
  const reply = await fetch(endpoint, {
    headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!reply.ok) throw new Error(`Yahoo ${reply.status} for ${yahooSymbol}`);
  const doc = await reply.json();
  const outcome = doc?.chart?.result?.[0];
  const closes = (outcome?.indicators?.quote?.[0]?.close ?? []).filter(
    (c) => typeof c === 'number' && Number.isFinite(c) && c > 0,
  );
  const latest = Number(outcome?.meta?.regularMarketPrice);
  if (closes.length < SLOW_DAYS + 1) {
    throw new Error(`only ${closes.length} closes for ${yahooSymbol}, need ${SLOW_DAYS + 1}`);
  }
  return { closes, price: Number.isFinite(latest) && latest > 0 ? latest : closes.at(-1) };
}

const average = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;

/** +1 when the fast average sits above the slow one, else -1. */
function trend(closes) {
  const fast = average(closes.slice(-FAST_DAYS));
  const slow = average(closes.slice(-SLOW_DAYS));
  return { up: fast >= slow, fast, slow, gapPct: (fast / slow - 1) * 100 };
}

function loadSeq(path) {
  try {
    const saved = JSON.parse(readFileSync(path, 'utf8')).counter;
    if (Number.isInteger(saved) && saved > 0) return saved;
  } catch { /* no state yet */ }
  return Math.floor(Date.now() / 1000); // clock seed: a lost file never reuses an id
}

function saveSeq(path, seq) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify({ counter: seq })}\n`, { mode: 0o600 });
}

async function run() {
  const root = process.env.PREDICTED_API_URL?.trim() || process.env.CT_API_URL?.trim() || 'https://api.predicted.gg';
  const key = need('CT_API_KEY');
  const commit8 = need('RACE_COMMIT8').toLowerCase();
  if (!/^[0-9a-f]{8}$/.test(commit8)) throw new Error('RACE_COMMIT8 must be the first 8 hex chars of the submitted commit');
  const dry = process.env.DRY_RUN === '1';
  const targetPct = Math.min(0.1, Math.max(0.01, Number(process.env.TARGET_PCT ?? '0.06') || 0.06));
  const statePath = process.env.STATE_PATH?.trim() || join(homedir(), '.predicted', 'crypto-state.json');
  let seq = loadSeq(statePath);

  const [account, held] = await Promise.all([
    callApi(root, key, '/v1/account'),
    callApi(root, key, '/v1/positions'),
  ]);
  const equity = Number(account.equity);
  if (!Number.isFinite(equity) || equity <= 0) throw new Error('predicted.gg account equity is not readable');
  const heldBySymbol = new Map((held.items ?? []).map((p) => [String(p.symbol), Number(p.qty ?? 0)]));
  const sliceCap = equity * SLICE_PCT;
  console.log(`[${new Date().toISOString()}] equity=$${equity.toFixed(2)} target=${(targetPct * 100).toFixed(1)}%/coin sliceCap=$${sliceCap.toFixed(2)} dry=${dry} commit8=${commit8}`);

  let sent = 0;
  for (const { coin, yahoo } of COINS) {
    const symbol = `${coin}-USD`;
    let data;
    try {
      data = await history(yahoo);
    } catch (err) {
      console.error(`${symbol}: price history failed (${err.message}); skipping`);
      continue;
    }
    const { up, gapPct } = trend(data.closes);
    const wanted = up ? targetPct * equity : 0;
    const have = (heldBySymbol.get(symbol) ?? 0) * data.price;
    let gap = wanted - have;
    console.log(`${symbol}: price=$${data.price} sma${FAST_DAYS}/${SLOW_DAYS} gap=${gapPct.toFixed(2)}% trend=${up ? 'up' : 'down'} have=$${have.toFixed(2)} want=$${wanted.toFixed(2)} diff=$${gap.toFixed(2)}`);
    while (Math.abs(gap) >= equity * QUIET_PCT) {
      const slice = Math.sign(gap) * Math.min(Math.abs(gap), sliceCap);
      seq += 1;
      const tag = `mf1.${commit8}.${seq}`;
      const payload = slice > 0
        ? { client_order_id: tag, symbol, asset_class: 'crypto', side: 'buy', type: 'market', notional: slice.toFixed(2), time_in_force: 'gtc' }
        : { client_order_id: tag, symbol, asset_class: 'crypto', side: 'sell', type: 'market', qty: (Math.abs(slice) / data.price).toFixed(6), time_in_force: 'gtc' };
      if (dry) {
        console.log(`DRY_RUN would send ${JSON.stringify(payload)}`);
      } else {
        saveSeq(statePath, seq); // store the id before sending so it is never reused
        try {
          const ack = await callApi(root, key, '/v1/orders', payload);
          console.log(`sent ${payload.side} ${symbol} tag=${tag} order=${ack.receipt?.order_id ?? ack.order?.id ?? ''}`);
          sent += 1;
        } catch (err) {
          console.error(`${symbol} order ${tag} refused: ${err.message}`);
          break; // leave the rest of the gap for the next scheduled run
        }
      }
      gap -= slice;
    }
    if (Math.abs(gap) < equity * QUIET_PCT) console.log(`${symbol}: gap inside quiet band, no order`);
  }
  console.log(`finished: ${dry ? 'dry run, nothing sent' : `${sent} order(s) sent`}, counter=${seq}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  run().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
