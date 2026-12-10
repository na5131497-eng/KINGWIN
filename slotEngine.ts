import {
  COLS,
  MAX_STICKY_WILD_REELS,
  MAX_WIN_RUB,
  PAYLINES,
  REGULAR_SYMBOLS,
  ROWS,
  SYMBOLS,
  type RegularSymbolId,
  type SymbolId,
} from './slotConfig';

export interface GridCell {
  uid: string;
  symbol: SymbolId;
  col: number;
  row: number;
  isNew?: boolean;
}

export type SlotGrid = GridCell[][]; // [col][row], 5 columns x 3 rows

export interface WinningLine {
  lineIndex: number;
  symbol: RegularSymbolId | 'wild';
  count: 3 | 4 | 5;
  payout: number;
  cells: Array<{ col: number; row: number }>;
}

export interface EvaluationResult {
  winningLines: WinningLine[];
  winningCellKeys: Set<string>;
  lineWinTotal: number;
  scatterCells: Array<{ col: number; row: number }>;
  scatterWin: number;
  totalWin: number;
}

let uidCounter = 1;
export function nextCellUid(): string {
  uidCounter += 1;
  return `cell_${uidCounter}`;
}

export function cellKey(col: number, row: number): string {
  return `${col}-${row}`;
}

/**
 * Pick a weighted random regular symbol (or optionally scatter if allowed).
 */
export function pickRandomSymbol(allowScatter: boolean, isBonus: boolean): SymbolId {
  const pool: Array<{ id: SymbolId; weight: number }> = REGULAR_SYMBOLS.map((id) => ({
    id,
    weight: SYMBOLS[id].weight,
  }));

  if (allowScatter) {
    // Slightly rarer scatter during bonus re-triggers so bonus stays balanced
    pool.push({ id: 'scatter', weight: isBonus ? 3.2 : 5.2 });
  }

  const totalWeight = pool.reduce((sum, item) => sum + item.weight, 0);
  let r = Math.random() * totalWeight;
  for (const item of pool) {
    r -= item.weight;
    if (r <= 0) return item.id;
  }
  return 'sigil';
}

/**
 * Determine which columns expand into full 3-row Tall Anime Wilds on a spin.
 * - Base game: columns 1, 2, 3 (reels 2, 3, 4) can expand (~17% chance for 1, ~2.5% for 2).
 * - Bonus game: existing Sticky Wild reels always persist; unlocked reels in [1, 2, 3, 4]
 *   have a much higher chance (~38%) of spawning a new Sticky Tall Wild (up to MAX_STICKY_WILD_REELS).
 */
export function rollTallWildReels(
  isBonus: boolean,
  existingStickyReels: number[],
  forceBonusScatterSpin: boolean = false
): { allWildReels: number[]; newlyExpandedReels: number[] } {
  if (forceBonusScatterSpin) {
    return { allWildReels: [], newlyExpandedReels: [] };
  }

  if (!isBonus) {
    const candidateCols = [1, 2, 3];
    const roll = Math.random();
    const newlyExpanded: number[] = [];

    if (roll < 0.028) {
      // Double tall wild in base game!
      const shuffled = [...candidateCols].sort(() => Math.random() - 0.5);
      newlyExpanded.push(shuffled[0], shuffled[1]);
    } else if (roll < 0.195) {
      // Single tall wild in base game (~16.7% chance)
      const chosen = candidateCols[Math.floor(Math.random() * candidateCols.length)];
      newlyExpanded.push(chosen);
    }

    newlyExpanded.sort((a, b) => a - b);
    return { allWildReels: newlyExpanded, newlyExpandedReels: newlyExpanded };
  }

  // Bonus mode: sticky wilds persist + elevated spawn rate for new tall wilds
  const stickySet = new Set(existingStickyReels);
  const newlyExpanded: number[] = [];

  if (stickySet.size < MAX_STICKY_WILD_REELS) {
    const available = [1, 2, 3, 4].filter((col) => !stickySet.has(col));
    if (available.length > 0) {
      const roll = Math.random();
      // Higher probability when fewer sticky wilds are locked so bonus feels thrilling immediately
      const singleThreshold = stickySet.size === 0 ? 0.52 : stickySet.size === 1 ? 0.36 : 0.24;
      const doubleThreshold = stickySet.size === 0 ? 0.09 : 0;

      if (roll < doubleThreshold && available.length >= 2) {
        const shuffled = [...available].sort(() => Math.random() - 0.5);
        const take = Math.min(2, MAX_STICKY_WILD_REELS - stickySet.size);
        for (let i = 0; i < take; i++) {
          stickySet.add(shuffled[i]);
          newlyExpanded.push(shuffled[i]);
        }
      } else if (roll < singleThreshold) {
        const chosen = available[Math.floor(Math.random() * available.length)];
        stickySet.add(chosen);
        newlyExpanded.push(chosen);
      }
    }
  }

  const allWildReels = Array.from(stickySet).sort((a, b) => a - b);
  newlyExpanded.sort((a, b) => a - b);
  return { allWildReels, newlyExpandedReels: newlyExpanded };
}

/**
 * Generate a fresh 3x5 grid for a spin.
 * Columns in wildReels are populated with 'wild' cells across all 3 rows.
 * Only at most 1 scatter can land per column.
 */
export function generateSpinGrid(
  wildReels: number[],
  isBonus: boolean,
  forceThreeScatters: boolean = false
): SlotGrid {
  const wildSet = new Set(wildReels);
  const grid: SlotGrid = [];

  const forcedScatterCols = new Set<number>();
  if (forceThreeScatters) {
    const eligible = [0, 1, 2, 3, 4].filter((c) => !wildSet.has(c));
    const shuffled = [...eligible].sort(() => Math.random() - 0.5);
    shuffled.slice(0, 3).forEach((c) => forcedScatterCols.add(c));
  }

  for (let col = 0; col < COLS; col++) {
    const column: GridCell[] = [];
    const isWildCol = wildSet.has(col);
    let colHasScatter = false;
    const forcedScatterRow = forcedScatterCols.has(col)
      ? Math.floor(Math.random() * ROWS)
      : -1;

    for (let row = 0; row < ROWS; row++) {
      let symbol: SymbolId;
      if (isWildCol) {
        symbol = 'wild';
      } else if (row === forcedScatterRow) {
        symbol = 'scatter';
        colHasScatter = true;
      } else {
        symbol = pickRandomSymbol(!colHasScatter && !forceThreeScatters, isBonus);
        if (symbol === 'scatter') {
          colHasScatter = true;
        }
      }

      column.push({
        uid: nextCellUid(),
        symbol,
        col,
        row,
        isNew: true,
      });
    }
    grid.push(column);
  }

  return grid;
}

/**
 * Create a visually pleasing initial resting grid on first load.
 */
export function createInitialGrid(): SlotGrid {
  const preset: SymbolId[][] = [
    ['grimoire', 'blade', 'crown'],
    ['elixir', 'grimoire', 'chalice'],
    ['blade', 'scatter', 'elixir'],
    ['lantern', 'grimoire', 'blade'],
    ['sigil', 'elixir', 'crown'],
  ];

  return preset.map((colSyms, col) =>
    colSyms.map((symbol, row) => ({
      uid: nextCellUid(),
      symbol,
      col,
      row,
      isNew: false,
    }))
  );
}

/**
 * Evaluate all 20 paylines and scatter payouts cleanly with ZERO multipliers.
 */
export function clampToMaxWin(win: number, alreadyWon: number = 0): number {
  const remaining = Math.max(0, MAX_WIN_RUB - alreadyWon);
  return Math.min(Math.max(0, win), remaining);
}

export function evaluateGrid(
  grid: SlotGrid,
  bet: number,
  includeScatters: boolean,
  alreadyWonInRound: number = 0
): EvaluationResult {
  const winningLines: WinningLine[] = [];
  const winningCellKeys = new Set<string>();
  let lineWinTotal = 0;

  PAYLINES.forEach((lineRows, lineIndex) => {
    const lineSymbols: SymbolId[] = lineRows.map((row, col) => grid[col][row].symbol);

    // Scatters do not participate in left-to-right paylines
    if (lineSymbols[0] === 'scatter') return;

    // Determine target regular symbol (first non-wild from left)
    let targetSymbol: RegularSymbolId | null = null;
    for (let col = 0; col < COLS; col++) {
      const sym = lineSymbols[col];
      if (sym === 'scatter') break;
      if (sym !== 'wild') {
        targetSymbol = sym;
        break;
      }
    }

    // Count consecutive matching symbols from left
    let matchCount = 0;
    for (let col = 0; col < COLS; col++) {
      const sym = lineSymbols[col];
      if (sym === 'scatter') break;
      if (sym === 'wild' || sym === targetSymbol) {
        matchCount += 1;
      } else {
        break;
      }
    }

    if (matchCount >= 3) {
      const resolvedSymbol: RegularSymbolId | 'wild' = targetSymbol ?? 'wild';
      const countKey = Math.min(5, matchCount) as 3 | 4 | 5;
      const rawPayout = SYMBOLS[resolvedSymbol].payouts[countKey] * bet;
      const payout = Math.round(rawPayout);

      if (payout > 0) {
        const cells: Array<{ col: number; row: number }> = [];
        for (let col = 0; col < countKey; col++) {
          const row = lineRows[col];
          cells.push({ col, row });
          winningCellKeys.add(cellKey(col, row));
        }

        winningLines.push({
          lineIndex,
          symbol: resolvedSymbol,
          count: countKey,
          payout,
          cells,
        });
        lineWinTotal += payout;
      }
    }
  });

  const scatterCells: Array<{ col: number; row: number }> = [];
  if (includeScatters) {
    for (let col = 0; col < COLS; col++) {
      for (let row = 0; row < ROWS; row++) {
        if (grid[col][row].symbol === 'scatter') {
          scatterCells.push({ col, row });
        }
      }
    }
  }

  let scatterWin = 0;
  if (scatterCells.length >= 3) {
    const scatterCount = Math.min(5, scatterCells.length) as 3 | 4 | 5;
    scatterWin = Math.round(SYMBOLS.scatter.payouts[scatterCount] * bet);
  }

  const rawTotal = lineWinTotal + scatterWin;
  const cappedTotal = clampToMaxWin(rawTotal, alreadyWonInRound);

  return {
    winningLines,
    winningCellKeys,
    lineWinTotal: Math.min(lineWinTotal, cappedTotal),
    scatterCells,
    scatterWin: Math.min(scatterWin, Math.max(0, cappedTotal - Math.min(lineWinTotal, cappedTotal))),
    totalWin: cappedTotal,
  };
}

/**
 * Apply cascade (tumble) gravity:
 * - Winning regular symbols are removed.
 * - Full-column Tall Wild reels remain untouched in place.
 * - Surviving cells fall downward to fill gaps; fresh symbols drop in from above.
 */
export function applyCascade(
  grid: SlotGrid,
  winningCellKeys: Set<string>,
  activeWildReels: number[],
  isBonus: boolean
): SlotGrid {
  const wildSet = new Set(activeWildReels);
  const nextGrid: SlotGrid = [];

  for (let col = 0; col < COLS; col++) {
    if (wildSet.has(col)) {
      // Tall Wild reel stays completely intact during cascade
      nextGrid.push(
        grid[col].map((cell) => ({
          ...cell,
          isNew: false,
        }))
      );
      continue;
    }

    const surviving: GridCell[] = [];
    for (let row = 0; row < ROWS; row++) {
      if (!winningCellKeys.has(cellKey(col, row))) {
        surviving.push({
          ...grid[col][row],
          isNew: false,
        });
      }
    }

    const missingCount = ROWS - surviving.length;
    const droppedNew: GridCell[] = [];
    // No extra scatters dropped mid-cascade to keep bonus triggers clean on initial drop
    for (let i = 0; i < missingCount; i++) {
      droppedNew.push({
        uid: nextCellUid(),
        symbol: pickRandomSymbol(false, isBonus),
        col,
        row: i,
        isNew: true,
      });
    }

    const merged = [...droppedNew, ...surviving].map((cell, newRow) => ({
      ...cell,
      col,
      row: newRow,
    }));

    nextGrid.push(merged);
  }

  return nextGrid;
}
