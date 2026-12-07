[![Token Radar](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/ChristaNavisa/token-radar-01/rank.svg)](https://make.fun/c/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/ChristaNavisa/token-radar-01/reward.svg)](https://make.fun/c/token-radar-01)

# Token Radar — Build the best token launch radar

A program that reads a sealed DefiLlama snapshot and hands in a web
dashboard ranking the protocols that record no token by what their launch
would be worth, each with the steps to farm it.

## The model

Every row is computed from the snapshot alone — TVL, 7-day change, listing
date, chains and the token record. No name is hardcoded.

```
implied value = TVL × 0.30 × momentum × maturity × breadth
momentum = 1 + 0.55 × clamp(7-day TVL change, −40%, +150%) ÷ 100
maturity = 1 + 0.03 × min(years since DefiLlama started tracking it, 5)
breadth  = 1 + 0.04 × min(chain count, 6)
```

The 0.30 anchor is a stated prior, not a fitted constant: the snapshot holds
no future outcome to fit against. Implied value is this entry's own claim.

## What is new in this round

A split-sample stability check, shown on the dashboard next to the board:
the eligible set is cut at its median listing date into two cohorts, each
quintiled independently by model score — and again by a deterministic hash
of the slug, a chance null — with win rates (share of protocols whose TVL
grew over the last 7 days), Wilson 95% intervals, top-vs-bottom odds ratios
and win rates per age horizon. It is a stability diagnostic on one frozen
snapshot, not a prediction: the snapshot holds no future outcome, and the
dashboard says so in plain words.

## Run it

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path to snapshot.json>
```

`main.ts` writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and
`dossier.json` (via `vendor/makefun-board.ts`) into the output directory.
It runs twice with byte-identical output. Node 22.18 or later, standard
library only, no network.
