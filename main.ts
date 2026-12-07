// Token Radar — entrypoint. Reads the sealed snapshot, ranks every
// pre-token protocol by the value model in lib/model.ts, and writes the
// board, the dashboard data, the dashboard, the screenshots and the dossier
// into the output directory. Deterministic: same snapshot in, same bytes out
// (no clock, no randomness, fixed sort orders everywhere).
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';
import { buildCalibration, farmSteps, impliedValue, isEligible, type Proto } from './lib/model.ts';

const ROOT = dirname(fileURLToPath(import.meta.url));

function argValue(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1]! : fallback;
}

function main(): void {
  const inputPath = argValue('--input', '/input/snapshot.json');
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const snapshot = JSON.parse(readFileSync(inputPath, 'utf8')) as {
    as_of: string;
    source: string;
    floor_usd: number;
    protocols: Proto[];
    watchlist: string[];
  };
  const asOf = snapshot.as_of;
  const watchlist = new Set(snapshot.watchlist);

  // The board: every protocol that records no token and is not a wrapped,
  // staked or bridged product of one that trades. The watchlist is the
  // floor, never the ceiling: 40 of these rows are on it, the rest are the
  // early ones below the floor.
  const eligible = snapshot.protocols.filter(isEligible);
  const scored = eligible
    .map((p) => ({ p, ...impliedValue(p, asOf) }))
    .sort((a, b) => b.value - a.value || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const rows = scored.map((s, i) => ({
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_years: s.drivers.ageYears === null ? null : Math.round(s.drivers.ageYears * 100) / 100,
    on_watchlist: watchlist.has(s.p.slug),
    rank: i + 1,
    implied_value_usd: s.value,
    multiple: Math.round(s.drivers.multiple * 1000) / 1000,
    momentum: Math.round(s.drivers.momentum * 1000) / 1000,
    maturity: Math.round(s.drivers.maturity * 1000) / 1000,
    breadth: Math.round(s.drivers.breadth * 1000) / 1000,
    farm_steps: farmSteps(s.p),
  }));

  const calibration = buildCalibration(eligible, watchlist, asOf);
  const hasTokenCount = snapshot.protocols.filter(
    (p) => p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null,
  ).length;
  const separation = {
    snapshotProtocols: snapshot.protocols.length,
    recordsToken: hasTokenCount,
    recordsNoToken: snapshot.protocols.length - hasTokenCount,
    boardRows: rows.length,
    watchlistTotal: snapshot.watchlist.length,
    watchlistOnBoard: rows.filter((r) => r.on_watchlist).length,
    belowFloorOnBoard: rows.filter((r) => !r.on_watchlist).length,
  };

  const board = {
    title: 'Token Radar — pre-token protocols ranked by implied launch value',
    as_of: asOf,
    source: snapshot.source,
    model: {
      formula: 'implied_value_usd = tvl_usd x 0.30 x momentum x maturity x breadth',
      momentum: '1 + 0.55 x clamp(change_7d, -40, +150) / 100',
      maturity: '1 + 0.03 x min(age_years since listed_at, 5); age null counts as 1.5 years',
      breadth: '1 + 0.04 x min(chain_count, 6)',
      base_multiple: 0.3,
      note: 'The 0.30 anchor is a stated prior, not a fitted constant: this snapshot holds no future outcome to fit against. Implied value is this entry\u2019s own claim, never make.fun\u2019s.',
    },
    separation,
    calibration,
    rows,
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'board.json'), JSON.stringify(board, null, 2) + '\n', 'utf8');

  // Dashboard data, beside the page (the page loads ../data.js). The same
  // rows and calibration the board carries, so screenshots and code agree.
  const dataJs = `window.RADAR_DATA = ${JSON.stringify(board, null, 2)};\n`;
  writeFileSync(join(outDir, 'data.js'), dataJs, 'utf8');

  cpSync(join(ROOT, 'dashboard'), join(outDir, 'dashboard'), { recursive: true });
  const shots = join(ROOT, 'screenshots');
  mkdirSync(join(outDir, 'screenshots'), { recursive: true });
  if (existsSync(shots)) cpSync(shots, join(outDir, 'screenshots'), { recursive: true });

  writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, { text_max_bytes: 65536 }));
  console.log(
    `token-radar: ${rows.length} rows, watchlist ${separation.watchlistOnBoard}/${separation.watchlistTotal}, ` +
      `cohorts ${calibration.cohorts.map((c) => `${c.cohort.split(' ')[0]} n=${c.n} OR=${c.oddsRatioModel} null OR=${c.oddsRatioNull}`).join(' | ')}, wrote ${outDir}`,
  );
}

main();
