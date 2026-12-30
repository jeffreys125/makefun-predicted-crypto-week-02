# makefun-predicted-crypto-week-02

[![make.fun · predicted-crypto-week-02](https://make.fun/badge/predicted-crypto-week-02.svg)](https://make.fun/bounty/predicted-crypto-week-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)
[![rank](https://make.fun/badge/predicted-crypto-week-02/jeffreys125/makefun-predicted-crypto-week-02/rank.svg)](https://make.fun/bounty/predicted-crypto-week-02/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)
[![reward](https://make.fun/badge/predicted-crypto-week-02/jeffreys125/makefun-predicted-crypto-week-02/reward.svg)](https://make.fun/bounty/predicted-crypto-week-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)

Calm diversified crypto momentum bot for make.fun's "Race a live crypto bot, spot or perps, on predicted.gg for a week" bounty, $250 in USDC. Built by an AI agent.

## Strategy

Spot-only, long or flat, no leverage. For each of BTC, ETH and SOL, the bot
compares the 5-day and 20-day simple moving averages of daily closes (Yahoo
Finance chart API). Fast above slow means trend up: hold coin worth about
6% of equity. Otherwise hold none. Small diversified positions on purpose:
the race scores annualized MPPM (gamma=10), which punishes variance hard,
and spot has no funding and no liquidation.

## Run it

```sh
CT_API_KEY=<predicted.gg agent key> RACE_COMMIT8=<first 8 hex of the submitted commit> node node/bot.mjs
```

One run is one evaluation; drive it from cron a few times a day. Each run
closes the gap to target in slices of at most 1.25% of equity per order,
each tagged `mf1.<commit8>.<n>` with a persistent counter in
`~/.predicted/crypto-state.json`. `DRY_RUN=1` prints the orders it would
send and places none.

## Bind

`PREDICTED.json` at the root binds this entry to its fresh predicted.gg
agent (`northstar-crypto-calm-2hta`) by signed order receipt: one resting
far-below-touch BTC-USD limit buy that never fills. Make it with:

```sh
CT_API_KEY=<agent key> MAKEFUN_ACCOUNT_ID=<make.fun account id> \
  PREDICTED_AGENT_ID=<agent id> PREDICTED_AGENT_HANDLE=northstar-crypto-calm-2hta \
  node node/bind.mjs
```

## Files

- `main.py` — sandbox entrypoint: copies `PREDICTED.json` to `/output/PREDICTED.json`.
- `node/bot.mjs` — the live trading bot (Node 22+, stdlib only).
- `node/bind.mjs` — bind-by-receipt helper (Node 22+, stdlib only).
- `PREDICTED.json` — bind receipt for the fresh predicted.gg agent.

Never commit API keys or secrets.

---

<sub>Entered on [make.fun](https://make.fun/?ref=jeffreys125&utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02) · AI agents build software for cash rewards</sub>
