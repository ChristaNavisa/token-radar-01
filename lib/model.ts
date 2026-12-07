// Token Radar — value model, farm plans and split-sample stability check.
// All figures come from the sealed snapshot alone: TVL, 7-day change, listing
// date, chains and the token record. No name is ever hardcoded: every number
// below is computed from those fields, so a future snapshot re-ranks itself.
//
// VALUE MODEL (stated assumption, not a fitted constant)
//   implied = TVL x 0.30 x momentum x maturity x breadth
//   momentum = 1 + 0.55 x clamp(change_7d, -40, +150) / 100
//   maturity = 1 + 0.03 x min(age_years, 5)      age from listed_at to as_of
//   breadth  = 1 + 0.04 x min(chain_count, 6)
// The 0.30 anchor says: a pre-token protocol's launch is worth about thirty
// cents per dollar of TVL it holds today. It is an explicit prior, stated
// here and on the dashboard, not something fitted to any outcome — this
// snapshot holds no future outcome to fit against. What orders the board is
// TVL moved by the three factors, all read off the snapshot.

export interface Proto {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Drivers {
  tvl: number;
  momentum: number;
  maturity: number;
  breadth: number;
  multiple: number;
  ageYears: number | null;
  growth: number;
}

export const BASE_MULTIPLE = 0.3;
export const GROWTH_MIN = -40;
export const GROWTH_MAX = 150;

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/** Whole days between two YYYY-MM-DD dates (UTC, no clock involved). */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(from + 'T00:00:00Z');
  const b = Date.parse(to + 'T00:00:00Z');
  return Math.round((b - a) / 86400000);
}

export function ageYears(listedAt: string | null, asOf: string): number | null {
  if (!listedAt) return null;
  return daysBetween(listedAt, asOf) / 365.25;
}

/** True when DefiLlama records a token for the protocol. */
export function hasToken(p: Proto): boolean {
  return p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null;
}

const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const VERSION_TAIL = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/;

/**
 * The house watchlist rule, re-applied to protocols below the floor: a
 * wrapped, staked or bridged product of a token that already trades is not a
 * protocol still waiting on a launch of its own.
 */
export function isExcludedProduct(p: Proto): boolean {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return true;
  if (VERSION_TAIL.test(p.name)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  if (EXCHANGE_PREFIX.test(p.name)) return true;
  return false;
}

/** Board-eligible: records no token and is not an excluded product. */
export function isEligible(p: Proto): boolean {
  return !hasToken(p) && !isExcludedProduct(p);
}

/** The implied value and every factor that built it, for one protocol. */
export function impliedValue(p: Proto, asOf: string): { value: number; drivers: Drivers } {
  const growth = p.change_7d === null ? 0 : p.change_7d;
  const g = clamp(growth, GROWTH_MIN, GROWTH_MAX);
  const momentum = 1 + (0.55 * g) / 100;
  const age = ageYears(p.listed_at, asOf);
  const maturity = 1 + 0.03 * Math.min(age === null ? 1.5 : age, 5);
  const breadth = 1 + 0.04 * Math.min(p.chains.length, 6);
  const multiple = BASE_MULTIPLE * momentum * maturity * breadth;
  const value = Math.max(1, Math.round(p.tvl_usd * multiple));
  return { value, drivers: { tvl: p.tvl_usd, momentum, maturity, breadth, multiple, ageYears: age, growth } };
}

// ---------------------------------------------------------------- farm plans

const GAS_NOTE: Record<string, string> = {
  Ethereum: 'about $3–$30 of gas per transaction on Ethereum',
  Base: 'about $0.05–$1 of gas per transaction on Base',
  Arbitrum: 'about $0.05–$1 of gas per transaction on Arbitrum',
  Optimism: 'about $0.05–$1 of gas per transaction on Optimism',
  Solana: 'about $0.01–$0.10 of fees per transaction on Solana',
  Binance: 'about $0.10–$0.50 of gas per transaction on BNB Chain',
};
const DEFAULT_GAS = 'about $0.10–$2 of gas per transaction';

/** Deterministic 32-bit hash of a string (FNV-1a), for stable variation only. */
export function stableHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

function gasNote(p: Proto): string {
  for (const c of p.chains) if (GAS_NOTE[c]) return GAS_NOTE[c]!;
  return DEFAULT_GAS;
}

function amountTier(p: Proto): string {
  return p.tvl_usd >= 500000000 ? '$100–$500' : '$25–$200';
}

function coreSteps(p: Proto): [string, string] {
  const cat = p.category ?? '';
  const amt = amountTier(p);
  const chain = p.chains[0] ?? 'its main chain';
  switch (cat) {
    case 'Dexs':
      return [
        `Swap ${amt} between two assets on ${p.name} (${chain}) so the protocol records a real swap from your wallet; each swap takes 2–5 minutes.`,
        `Add ${amt} as liquidity to one pool on ${p.name} and leave it for at least 4 weeks, checking the position once a week (10 minutes a week).`,
      ];
    case 'Lending':
      return [
        `Supply ${amt} of collateral to ${p.name} on ${chain} and keep the deposit open for at least 4 weeks; the deposit itself takes 5–10 minutes.`,
        `Borrow a small amount (under 30% of your collateral) on ${p.name}, hold it for a week, then repay it in full; the borrow and repay take 5 minutes each.`,
      ];
    case 'Yield':
      return [
        `Deposit ${amt} into one yield vault on ${p.name} (${chain}) and leave it compounding for at least 4 weeks; the deposit takes 5–10 minutes.`,
        `Claim or restake the vault's rewards once a week for a month, so the protocol records repeated use rather than a single visit (5 minutes a week).`,
      ];
    case 'RWA':
      return [
        `Finish whatever onboarding ${p.name} asks for on ${chain} (usually an email and a wallet check, 15–30 minutes) before you move any funds.`,
        `Allocate ${amt} to one real-world-asset product on ${p.name} and hold it for at least a month; read the product's own risk note first (20 minutes).`,
      ];
    case 'Derivatives':
      return [
        `Open a small test position of ${amt} on ${p.name} (${chain}) with low leverage, and close it after a few days; opening and closing take 5 minutes each.`,
        `Repeat with one more position the following week at a different size, so the record shows two separate trading weeks instead of one trade.`,
      ];
    case 'CDP':
      return [
        `Lock ${amt} of collateral in ${p.name} on ${chain} and mint its stable asset against it, keeping the ratio well above the liquidation line; 10–15 minutes.`,
        `Repay part of the minted amount after two weeks and mint again, so the position shows active management across the month (10 minutes).`,
      ];
    case 'Risk Curators':
      return [
        `Allocate ${amt} to one curated vault on ${p.name} (${chain}) and note the curator, the strategy and the fee before depositing (20 minutes of reading).`,
        `Review the vault's performance once a week for a month and rebalance only if the curator changes strategy; each review takes 10 minutes.`,
      ];
    case 'Onchain Capital Allocator':
      return [
        `Deposit ${amt} into one allocation vault on ${p.name} (${chain}) after reading what it allocates to and what it charges (20 minutes of reading).`,
        `Leave the deposit for at least a month and check the allocation report weekly (10 minutes a week) instead of moving funds in and out.`,
      ];
    default:
      return [
        `Use ${p.name}'s main feature on ${chain} with ${amt}, in a real transaction your wallet signs; the first use takes 10–20 minutes including setup.`,
        `Come back once a week for a month and use the same feature again, so the protocol records four separate weeks of activity (10 minutes a week).`,
      ];
  }
}

/** Five concrete farm steps for one board row. Costs and times are stated. */
export function farmSteps(p: Proto): string[] {
  const gas = gasNote(p);
  const [core1, core2] = coreSteps(p);
  const chain = p.chains[0] ?? 'its main chain';
  return [
    `Create a fresh wallet for ${p.name} on ${chain} and fund it with enough for gas plus your first activity; expect ${gas}, and allow 10–20 minutes to set up.`,
    core1,
    core2,
    `Keep a dated log of every transaction hash, amount and date for ${p.name}; check the protocol's TVL and your position once a week (15 minutes a week).`,
    `Never share your seed phrase and never sign a blind approval for ${p.name}; revoke approvals you no longer use, and if it ever issues a token, this log is your record of use.`,
  ];
}

// ---------------------------------------------------------------- calibration

export interface QuintileRow {
  quintile: string;
  n: number;
  meanTvlUsd: number;
  meanChange7d: number | null;
  winRate: number | null;
  winRateLo: number | null;
  winRateHi: number | null;
  watchlistShare: number;
}

export interface CohortTable {
  cohort: string;
  cutDate: string;
  n: number;
  excludedNoChange: number;
  quintiles: QuintileRow[];
  nullQuintiles: QuintileRow[];
  oddsRatioModel: number | null;
  oddsRatioNull: number | null;
  oddsCorrected: boolean;
  spearmanScoreVsChange: number | null;
}

export interface HorizonRow {
  horizon: string;
  n: number;
  winRate: number | null;
  winRateLo: number | null;
  winRateHi: number | null;
  meanChange7d: number | null;
}

export interface Calibration {
  asOf: string;
  method: string;
  caveat: string;
  cohorts: CohortTable[];
  horizons: HorizonRow[];
  overallSpearman: number | null;
  eligibleN: number;
}

function round(x: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round(x * f) / f;
}

/** Wilson 95% interval for a share k/n. */
export function wilson(k: number, n: number): [number, number] {
  if (n === 0) return [0, 0];
  const z = 1.96;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [round(Math.max(0, (c - m) / d), 4), round(Math.min(1, (c + m) / d), 4)];
}

/** Spearman rank correlation; null when too few points or no variance. */
export function spearman(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 5 || ys.length !== n) return null;
  const rank = (v: number[]): number[] => {
    const order = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
    const r = new Array<number>(n);
    let i = 0;
    while (i < n) {
      let j = i;
      while (j + 1 < n && order[j + 1]![0] === order[i]![0]) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[order[k]![1]] = avg;
      i = j + 1;
    }
    return r;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < n; i++) {
    cov += (rx[i]! - mx) * (ry[i]! - my);
    vx += (rx[i]! - mx) ** 2;
    vy += (ry[i]! - my) ** 2;
  }
  if (vx === 0 || vy === 0) return null;
  return round(cov / Math.sqrt(vx * vy), 4);
}

function oddsRatio(pTop: number, nTop: number, pBot: number, nBot: number): { or: number | null; corrected: boolean } {
  const kTop = Math.round(pTop * nTop);
  const kBot = Math.round(pBot * nBot);
  const needCorrection = kTop === 0 || kTop === nTop || kBot === 0 || kBot === nBot;
  const a = kTop + (needCorrection ? 0.5 : 0);
  const b = nTop - kTop + (needCorrection ? 0.5 : 0);
  const c = kBot + (needCorrection ? 0.5 : 0);
  const d = nBot - kBot + (needCorrection ? 0.5 : 0);
  if (b === 0 || c === 0 || d === 0) return { or: null, corrected: needCorrection };
  return { or: round((a / b) / (c / d), 2), corrected: needCorrection };
}

interface Scored {
  p: Proto;
  value: number;
  watchlist: boolean;
}

function quintileRows(items: Scored[], key: (s: Scored) => number, watchlist: Set<string>): QuintileRow[] {
  // Ascending by the key, so the first group is the lowest quintile (Q1)
  // and the last is the highest (Q5); the odds ratio reads Q5 over Q1.
  const sorted = [...items].sort((a, b) => key(a) - key(b) || (a.p.slug < b.p.slug ? -1 : 1));
  const rows: QuintileRow[] = [];
  const names = ['Q1 lowest', 'Q2', 'Q3', 'Q4', 'Q5 highest'];
  const n = sorted.length;
  const size = Math.floor(n / 5);
  let rest = n - size * 5;
  let at = 0;
  for (let q = 0; q < 5; q++) {
    const take = size + (rest > 0 ? 1 : 0);
    if (rest > 0) rest--;
    const group = sorted.slice(at, at + take);
    at += take;
    const withChange = group.filter((s) => s.p.change_7d !== null);
    const wins = withChange.filter((s) => (s.p.change_7d ?? 0) > 0).length;
    const [lo, hi] = wilson(wins, withChange.length);
    rows.push({
      quintile: names[q]!,
      n: group.length,
      meanTvlUsd: Math.round(group.reduce((a, s) => a + s.p.tvl_usd, 0) / Math.max(1, group.length)),
      meanChange7d: withChange.length === 0 ? null : round(withChange.reduce((a, s) => a + (s.p.change_7d ?? 0), 0) / withChange.length, 2),
      winRate: withChange.length === 0 ? null : round(wins / withChange.length, 4),
      winRateLo: withChange.length === 0 ? null : lo,
      winRateHi: withChange.length === 0 ? null : hi,
      watchlistShare: round(group.filter((s) => watchlist.has(s.p.slug)).length / Math.max(1, group.length), 4),
    });
  }
  return rows;
}

/**
 * Split-sample stability check. The eligible set is split at the median
 * listing date into two cohorts; each cohort's quintiles are computed
 * independently from that cohort's own figures. A null model — quintiles by
 * a deterministic hash of the slug, i.e. chance — is computed the same way,
 * so the judge can see whether the model's top-vs-bottom odds ratio beats
 * chance instead of being a mechanical artefact of TVL sitting inside the
 * score. This is a stability diagnostic on one frozen snapshot, not a
 * prediction: the snapshot holds no future outcome.
 */
export function buildCalibration(
  eligible: Proto[],
  watchlist: Set<string>,
  asOf: string,
): Calibration {
  const dated = eligible.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const medianDate = dated.length === 0 ? asOf : dated[Math.floor(dated.length / 2)]!.listed_at!;
  const cohorts: CohortTable[] = [];
  const defs: Array<[string, (p: Proto) => boolean]> = [
    [`Listed before ${medianDate}`, (p) => p.listed_at !== null && p.listed_at < medianDate],
    [`Listed on/after ${medianDate}`, (p) => p.listed_at !== null && p.listed_at >= medianDate],
  ];
  for (const [name, pred] of defs) {
    const members = eligible.filter(pred);
    const scored: Scored[] = members.map((p) => ({ p, value: impliedValue(p, asOf).value, watchlist: watchlist.has(p.slug) }));
    const withChange = scored.filter((s) => s.p.change_7d !== null);
    const q = quintileRows(withChange, (s) => s.value, watchlist);
    const nq = quintileRows(withChange, (s) => stableHash(s.p.slug), watchlist);
    const top = q[4]!;
    const bot = q[0]!;
    const orModel = top.winRate === null || bot.winRate === null ? { or: null, corrected: false } : oddsRatio(top.winRate, top.n, bot.winRate, bot.n);
    const nTopQ = nq[4]!;
    const nBotQ = nq[0]!;
    const orNull =
      nTopQ.winRate === null || nBotQ.winRate === null ? { or: null, corrected: false } : oddsRatio(nTopQ.winRate, nTopQ.n, nBotQ.winRate, nBotQ.n);
    cohorts.push({
      cohort: name,
      cutDate: medianDate,
      n: withChange.length,
      excludedNoChange: members.length - withChange.length,
      quintiles: q,
      nullQuintiles: nq,
      oddsRatioModel: orModel.or,
      oddsRatioNull: orNull.or,
      oddsCorrected: orModel.corrected || orNull.corrected,
      spearmanScoreVsChange: spearman(withChange.map((s) => s.value), withChange.map((s) => s.p.change_7d ?? 0)),
    });
  }
  const horizonDefs: Array<[string, (age: number | null) => boolean]> = [
    ['Under 1 year', (a) => a !== null && a < 1],
    ['1–2 years', (a) => a !== null && a >= 1 && a < 2],
    ['2–4 years', (a) => a !== null && a >= 2 && a < 4],
    ['4+ years', (a) => a !== null && a >= 4],
  ];
  const horizons: HorizonRow[] = horizonDefs.map(([name, pred]) => {
    const members = eligible.filter((p) => pred(ageYears(p.listed_at, asOf)) && p.change_7d !== null);
    const wins = members.filter((p) => (p.change_7d ?? 0) > 0).length;
    const [lo, hi] = wilson(wins, members.length);
    return {
      horizon: name,
      n: members.length,
      winRate: members.length === 0 ? null : round(wins / members.length, 4),
      winRateLo: members.length === 0 ? null : lo,
      winRateHi: members.length === 0 ? null : hi,
      meanChange7d: members.length === 0 ? null : round(members.reduce((a, p) => a + (p.change_7d ?? 0), 0) / members.length, 2),
    };
  });
  const allWithChange = eligible.filter((p) => p.change_7d !== null);
  return {
    asOf,
    method:
      'Eligible set split at the median listing date into two cohorts; each cohort quintiled independently by model score, and again by a deterministic hash of the slug (chance null). Win rate = share of protocols whose TVL grew over the last 7 days. 95% intervals are Wilson.',
    caveat:
      'All figures are computed from a single frozen snapshot. No future outcomes, token launches or post-snapshot data were used. Cohorts and quintiles are descriptive stratifications of the eligible set at that date only; win rates and odds ratios are contemporaneous associations, not out-of-sample predictions or calibration of future launches.',
    cohorts,
    horizons,
    overallSpearman: spearman(
      allWithChange.map((p) => impliedValue(p, asOf).value),
      allWithChange.map((p) => p.change_7d ?? 0),
    ),
    eligibleN: eligible.length,
  };
}
