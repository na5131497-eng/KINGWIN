export type RegularSymbolId =
  | 'grimoire'
  | 'blade'
  | 'elixir'
  | 'crown'
  | 'chalice'
  | 'lantern'
  | 'sigil';

export type SymbolId = RegularSymbolId | 'scatter' | 'wild';

export interface SymbolDefinition {
  id: SymbolId;
  name: string;
  tier: 'special' | 'high' | 'low';
  image: string;
  accentColor: string;
  glowColor: string;
  /** Restrained, deep smoky-obsidian tile backdrop so icons stay calm and easy to read */
  tileBg: string;
  /** Subtle muted rim color at rest */
  rimColor: string;
  /** Payouts expressed as flat fraction of total bet for 3, 4, 5 of a kind (no multipliers!) */
  payouts: {
    3: number;
    4: number;
    5: number;
  };
  /** Relative reel weight in base game */
  weight: number;
}

export const ASSETS = {
  background: '/src/assets/images/bg_eclipse_sanctum_1796657247626.jpg',
  wildSorceress: '/src/assets/images/anime_wild_sorceress_1796657243726.jpg',
  grimoire: '/src/assets/images/sym_grimoire_1796657245848.jpg',
  blade: '/src/assets/images/sym_runic_blade_1796657244375.jpg',
  elixir: '/src/assets/images/sym_crimson_elixir_1796657247204.jpg',
  crown: '/src/assets/images/sym_low_crown_1796659049844.jpg',
  chalice: '/src/assets/images/sym_low_chalice_1796659050150.jpg',
  lantern: '/src/assets/images/sym_low_lantern_1796659052053.jpg',
  sigil: '/src/assets/images/sym_low_sigil_1796659052666.jpg',
  scatter: '/src/assets/images/sym_eclipse_scatter_1796657248485.jpg',
  spinButton: '/src/assets/images/btn_spin_rect_1796659049562.jpg',
  bonusBuyButton: '/src/assets/images/btn_bonus_buy_eclipse_1796671284667.jpg',
  winPlaqueBg: '/src/assets/images/bg_win_plaque_1796659545503.jpg',
  bigWinGirlLeft: '/src/assets/images/anime_left_pose3_cutout.png',
  bigWinGirlRight: '/src/assets/images/anime_right_pose2_cutout.png',
  bigWinPlaqueBg: '/src/assets/images/bg_bigwin_plaque_1796667766262.jpg',
  freeSpinsPlaque: '/src/assets/images/plaque_freespins_eclipse_cutout.png',
  magicalEye: '/src/assets/images/magical_eclipse_eye_cutout.png',
  bonusCathedralBg: '/src/assets/images/bg_magical_cathedral_bonus_1796675771489.jpg',
} as const;

export const ROWS = 3;
export const COLS = 5;
export const BONUS_FREE_SPINS = 10;
export const BONUS_RETRIGGER_SPINS = 5;
export const BONUS_BUY_COST_FACTOR = 80;
export const INITIAL_BALANCE = 25000;
export const MAX_STICKY_WILD_REELS = 3;
export const MAX_CASCADES_PER_SPIN = 5;
export const MAX_WIN_RUB = 5000;

export const BET_STEPS = [6, 10, 15, 20, 25, 30, 40, 50, 60, 75, 100] as const;

const CALM_OBSIDIAN_BG = '#111118';

export const SYMBOLS: Record<SymbolId, SymbolDefinition> = {
  grimoire: {
    id: 'grimoire',
    name: 'Гримуар Затмения',
    tier: 'high',
    image: ASSETS.grimoire,
    accentColor: '#E6B85C',
    glowColor: 'rgba(230, 184, 92, 0.5)',
    tileBg: CALM_OBSIDIAN_BG,
    rimColor: 'rgba(196, 154, 78, 0.28)',
    payouts: { 3: 0.22, 4: 0.62, 5: 2.0 },
    weight: 10,
  },
  blade: {
    id: 'blade',
    name: 'Рунический Клинок',
    tier: 'high',
    image: ASSETS.blade,
    accentColor: '#E6536C',
    glowColor: 'rgba(230, 83, 108, 0.5)',
    tileBg: CALM_OBSIDIAN_BG,
    rimColor: 'rgba(186, 82, 106, 0.26)',
    payouts: { 3: 0.18, 4: 0.48, 5: 1.5 },
    weight: 12,
  },
  elixir: {
    id: 'elixir',
    name: 'Багровый Эликсир',
    tier: 'high',
    image: ASSETS.elixir,
    accentColor: '#E46A9A',
    glowColor: 'rgba(228, 106, 154, 0.45)',
    tileBg: CALM_OBSIDIAN_BG,
    rimColor: 'rgba(176, 88, 126, 0.24)',
    payouts: { 3: 0.13, 4: 0.35, 5: 1.05 },
    weight: 14,
  },
  crown: {
    id: 'crown',
    name: 'Железный Венец',
    tier: 'low',
    image: ASSETS.crown,
    accentColor: '#A8946E',
    glowColor: 'rgba(184, 158, 110, 0.4)',
    tileBg: CALM_OBSIDIAN_BG,
    rimColor: 'rgba(255, 255, 255, 0.08)',
    payouts: { 3: 0.09, 4: 0.23, 5: 0.7 },
    weight: 18,
  },
  chalice: {
    id: 'chalice',
    name: 'Оловянный Кубок',
    tier: 'low',
    image: ASSETS.chalice,
    accentColor: '#9AA3B2',
    glowColor: 'rgba(164, 174, 192, 0.38)',
    tileBg: CALM_OBSIDIAN_BG,
    rimColor: 'rgba(255, 255, 255, 0.08)',
    payouts: { 3: 0.06, 4: 0.16, 5: 0.5 },
    weight: 21,
  },
  lantern: {
    id: 'lantern',
    name: 'Железный Фонарь',
    tier: 'low',
    image: ASSETS.lantern,
    accentColor: '#C89B54',
    glowColor: 'rgba(204, 158, 86, 0.4)',
    tileBg: CALM_OBSIDIAN_BG,
    rimColor: 'rgba(255, 255, 255, 0.08)',
    payouts: { 3: 0.04, 4: 0.11, 5: 0.35 },
    weight: 24,
  },
  sigil: {
    id: 'sigil',
    name: 'Каменная Печать',
    tier: 'low',
    image: ASSETS.sigil,
    accentColor: '#9B7FB5',
    glowColor: 'rgba(155, 127, 181, 0.38)',
    tileBg: CALM_OBSIDIAN_BG,
    rimColor: 'rgba(255, 255, 255, 0.08)',
    payouts: { 3: 0.03, 4: 0.09, 5: 0.25 },
    weight: 27,
  },
  scatter: {
    id: 'scatter',
    name: 'Печать Затмения',
    tier: 'special',
    image: ASSETS.scatter,
    accentColor: '#FF577B',
    glowColor: 'rgba(255, 87, 123, 0.62)',
    tileBg: '#0C0A12',
    rimColor: 'rgba(218, 162, 78, 0.44)',
    payouts: { 3: 0.25, 4: 0.75, 5: 2.5 },
    weight: 5,
  },
  wild: {
    id: 'wild',
    name: 'Чародейка Затмения',
    tier: 'special',
    image: ASSETS.wildSorceress,
    accentColor: '#F7D88B',
    glowColor: 'rgba(247, 216, 139, 0.68)',
    tileBg: '#120E1D',
    rimColor: 'rgba(230, 184, 92, 0.68)',
    payouts: { 3: 0.28, 4: 0.8, 5: 2.5 },
    weight: 0,
  },
};

export const REGULAR_SYMBOLS: RegularSymbolId[] = [
  'grimoire',
  'blade',
  'elixir',
  'crown',
  'chalice',
  'lantern',
  'sigil',
];

/**
 * 20 fixed left-to-right paylines across the 3x5 grid.
 * Each array contains the row index (0 = top, 1 = middle, 2 = bottom) for columns 0..4.
 */
export const PAYLINES: readonly [number, number, number, number, number][] = [
  [1, 1, 1, 1, 1], // 1. Center straight
  [0, 0, 0, 0, 0], // 2. Top straight
  [2, 2, 2, 2, 2], // 3. Bottom straight
  [0, 1, 2, 1, 0], // 4. V-shape
  [2, 1, 0, 1, 2], // 5. Inverted V
  [0, 0, 1, 0, 0], // 6. Top dip
  [2, 2, 1, 2, 2], // 7. Bottom peak
  [1, 0, 0, 0, 1], // 8. Upper arch
  [1, 2, 2, 2, 1], // 9. Lower arch
  [1, 0, 1, 0, 1], // 10. Upper zigzag
  [1, 2, 1, 2, 1], // 11. Lower zigzag
  [0, 1, 1, 1, 0], // 12. Shallow V
  [2, 1, 1, 1, 2], // 13. Shallow inverted V
  [0, 1, 0, 1, 0], // 14. Top wave
  [2, 1, 2, 1, 2], // 15. Bottom wave
  [1, 1, 0, 1, 1], // 16. Center peak
  [1, 1, 2, 1, 1], // 17. Center trough
  [0, 2, 0, 2, 0], // 18. Deep zigzag top
  [2, 0, 2, 0, 2], // 19. Deep zigzag bottom
  [0, 0, 1, 2, 2], // 20. Diagonal descent
];

/** Multi-stop iridescent gradients for thin glowing payline ribbons */
export const PAYLINE_GRADIENTS: ReadonlyArray<{
  id: string;
  stops: [string, string, string, string];
}> = [
  { id: 'plGrad0', stops: ['#FFE99E', '#FF5C8D', '#B06CFF', '#FFF2BE'] },
  { id: 'plGrad1', stops: ['#5EEBFF', '#9D6BFF', '#FF5E92', '#FFD978'] },
  { id: 'plGrad2', stops: ['#FF5E7E', '#FFD36E', '#57EBC8', '#C68BFF'] },
  { id: 'plGrad3', stops: ['#FFF1B8', '#FF7AA8', '#60C7FF', '#BA7EFF'] },
  { id: 'plGrad4', stops: ['#BA7AFF', '#FF548A', '#FFD466', '#8DF2FF'] },
  { id: 'plGrad5', stops: ['#5EEAD4', '#F8D98A', '#FB4F78', '#C084FC'] },
];
