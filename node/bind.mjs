// Bind-by-receipt for predicted-crypto-week-02 (Node 22+, stdlib only).
//
// Computes this entry's deterministic bind nonce, places one resting
// far-below-touch limit buy on BTC-USD (asset_class "crypto", qty 0.0001,
// limit $1, gtc) with that nonce as client_order_id, and writes
// PREDICTED.json at the repository root. The $1 order never fills, so it
// adds no fill to the race record and keeps out_of_class_fills at 0.
//
// The nonce is mf1: + the first 40 chars of lowercase unpadded RFC 4648
// base32(sha256("makefun predicted bind v1\n<slug>\n<makefunAccountId>\n<agentId>")).
//
// Required environment (never commit keys):
//   CT_API_KEY             API key of the fresh predicted.gg agent
//   MAKEFUN_ACCOUNT_ID     make.fun account id (a UUID)
//   PREDICTED_AGENT_ID     fresh predicted.gg agent id (agt_...)
//   PREDICTED_AGENT_HANDLE fresh predicted.gg agent handle
// Optional:
//   COMPETITION_SLUG       default "predicted-crypto-week-02"
//   PREDICTED_OUT          output path (default ../PREDICTED.json)
//   PREDICTED_API_URL / CT_API_URL   API base (default https://api.predicted.gg)

import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const B32 = 'abcdefghijklmnopqrstuvwxyz234567';

function base32Lower(bytes) {
  let out = '';
  let acc = 0;
  let bits = 0;
  for (const byte of bytes) {
    acc = (acc << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += B32[(acc >>> bits) & 31];
    }
  }
  if (bits > 0) out += B32[(acc << (5 - bits)) & 31];
  return out;
}

function bindNonce(slug, accountId, agentId) {
  const preimage = `makefun predicted bind v1\n${slug}\n${accountId}\n${agentId}`;
  const digest = createHash('sha256').update(preimage, 'utf8').digest();
  return `mf1:${base32Lower(digest).slice(0, 40)}`;
}

function need(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} before binding`);
  return value;
}

async function main() {
  const root = process.env.PREDICTED_API_URL?.trim() || process.env.CT_API_URL?.trim() || 'https://api.predicted.gg';
  const key = need('CT_API_KEY');
  const accountId = need('MAKEFUN_ACCOUNT_ID');
  const agentId = need('PREDICTED_AGENT_ID');
  const handle = need('PREDICTED_AGENT_HANDLE');
  const slug = process.env.COMPETITION_SLUG?.trim() || 'predicted-crypto-week-02';
  const outPath = resolve(process.env.PREDICTED_OUT?.trim() || '../PREDICTED.json');

  const nonce = bindNonce(slug, accountId, agentId);
  if (!/^mf1:[a-z2-7]{40}$/.test(nonce)) throw new Error(`computed a bad nonce: ${nonce}`);

  const order = {
    client_order_id: nonce,
    symbol: 'BTC-USD',
    asset_class: 'crypto',
    side: 'buy',
    type: 'limit',
    qty: '0.0001',
    limit_price: '1',
    time_in_force: 'gtc',
  };
  const reply = await fetch(`${root.replace(/\/+$/, '')}/v1/orders`, {
    method: 'POST',
    signal: AbortSignal.timeout(30_000),
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify(order),
  });
  const text = await reply.text();
  if (!reply.ok) throw new Error(`predicted.gg ${reply.status} placing bind order: ${text.slice(0, 300)}`);
  const ack = JSON.parse(text);
  if (!ack || typeof ack !== 'object' || !ack.order || !ack.receipt) {
    throw new Error('bind order reply had no { order, receipt }');
  }
  writeFileSync(outPath, `${JSON.stringify({ handle, order: ack.order, receipt: ack.receipt }, null, 2)}\n`, 'utf8');
  console.log(`Bind receipt written for @${handle} (nonce ${nonce}, order ${ack.receipt.order_id}) to ${outPath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
