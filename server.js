<!-- ONEX NY v10 -->
<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
<meta name="theme-color" content="#09080e">
<title>ONEX — Dark Fantasy Casino</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Cinzel:wght@700;900&family=Inter:wght@400;500;600;700;800&display=swap');

  :root {
    --bg-abyss: #09080e;
    --bg-card: #13111c;
    --bg-elevated: #1c182a;
    --border-rune: rgba(212, 168, 83, 0.28);
    --border-subtle: rgba(155, 114, 242, 0.16);
    --gold: #e5b85c;
    --gold-bright: #ffd982;
    --gold-dark: #9e7324;
    --crimson: #be123c;
    --crimson-glow: rgba(220, 38, 75, 0.42);
    --arcane: #8b5cf6;
    --arcane-glow: rgba(139, 92, 246, 0.35);
    --emerald: #22c55e;
    --text-main: #f3effa;
    --text-muted: #968eab;
    --safe-top: env(safe-area-inset-top, 0px);
    --safe-bottom: env(safe-area-inset-bottom, 0px);
    --ease-smooth: cubic-bezier(0.22, 1, 0.36, 1);
  }

  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    -webkit-tap-highlight-color: transparent;
  }

  html, body {
    width: 100%;
    min-height: 100%;
    background-color: #050408;
    color: var(--text-main);
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
    overflow-x: clip;
    scroll-behavior: smooth;
  }

  body {
    display: flex;
    justify-content: center;
  }

  .app-shell {
    width: 100%;
    max-width: 440px;
    min-height: 100dvh;
    background: var(--bg-abyss);
    position: relative;
    padding-top: calc(64px + var(--safe-top));
    padding-bottom: calc(96px + var(--safe-bottom));
    overflow-x: clip;
    transition: max-width 0.25s ease;
  }

  @media (min-width: 480px) {
    .app-shell {
      border-left: 1px solid rgba(212, 168, 83, 0.14);
      border-right: 1px solid rgba(212, 168, 83, 0.14);
      box-shadow: 0 0 70px rgba(0, 0, 0, 0.9);
    }
  }

  /* Horizontal track arrows for PC & touch */
  .track-outer {
    position: relative;
  }
  .track-arrow {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: rgba(13, 10, 22, 0.88);
    border: 1px solid var(--border-rune);
    color: var(--gold-bright);
    font-size: 18px;
    font-weight: 800;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    z-index: 8;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.7);
    transition: transform 0.14s ease, background 0.14s ease;
  }
  .track-arrow:hover {
    background: rgba(28, 24, 42, 0.98);
    transform: translateY(-50%) scale(1.06);
  }
  .track-arrow.prev { left: 6px; }
  .track-arrow.next { right: 6px; }

  .page-view {
    display: none;
    animation: fadeInView 0.28s var(--ease-smooth);
  }
  .page-view.active {
    display: block;
  }
  @keyframes fadeInView {
    from { opacity: 0; transform: translateY(10px); }
    to { opacity: 1; transform: translateY(0); }
  }

  /* ===== SMOOTH ACCORDION ENGINE ===== */
  .acc-body {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows 0.32s var(--ease-smooth), opacity 0.26s ease;
    opacity: 0;
  }
  .acc-item.open .acc-body {
    grid-template-rows: 1fr;
    opacity: 1;
  }
  .acc-inner {
    overflow: hidden;
  }
  .acc-chev {
    color: var(--gold);
    transition: transform 0.3s var(--ease-smooth);
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .acc-item.open .acc-chev {
    transform: rotate(180deg);
  }

  /* ===== FIXED TOP HOTBAR ===== */
  .top-hotbar {
    position: fixed;
    top: 0;
    left: 50%;
    transform: translateX(-50%);
    width: 100%;
    max-width: 440px;
    height: calc(58px + var(--safe-top));
    padding: var(--safe-top) 14px 0;
    background: rgba(11, 9, 18, 0.94);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    border-bottom: 1px solid var(--border-rune);
    display: flex;
    align-items: center;
    justify-content: space-between;
    z-index: 1000;
  }

  .top-left { display: flex; align-items: center; gap: 10px; min-width: 0; }

  .badge-count {
    position: absolute; top: -4px; right: -4px;
    background: linear-gradient(135deg, #e11d48, #9f1239);
    color: #fff; font-size: 10px; font-weight: 800;
    min-width: 17px; height: 17px; border-radius: 99px;
    display: flex; align-items: center; justify-content: center;
    padding: 0 4px; border: 1.5px solid var(--bg-abyss);
  }

  /* ===== STYLIZED DARK FANTASY TEXT LOGO ===== */
  .brand-logo { display: flex; align-items: center; gap: 8px; text-decoration: none; cursor: pointer; }
  .brand-name {
    font-family: 'Cinzel', serif; font-weight: 900; font-size: 22px; letter-spacing: 2px;
    background: linear-gradient(180deg, #fff6db 0%, #e5b85c 52%, #a6731e 100%);
    -webkit-background-clip: text; -webkit-text-fill-color: transparent;
    filter: drop-shadow(0 2px 10px rgba(229, 184, 92, 0.3)); line-height: 1;
  }

  .wallet-pill {
    display: flex; align-items: center;
    background: linear-gradient(135deg, rgba(38, 28, 62, 0.96) 0%, rgba(18, 14, 30, 0.98) 100%);
    border: 1.5px solid rgba(253, 224, 71, 0.52);
    border-radius: 13px;
    padding: 3px 4px 3px 10px;
    gap: 8px;
    flex-shrink: 0;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.55), inset 0 0 14px rgba(229, 184, 92, 0.14);
  }
  .balance-val {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 13.5px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.2px;
    background: linear-gradient(180deg, #ffffff 0%, #fde68a 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    white-space: nowrap;
  }
  .balance-coin-ico {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 17px;
    height: 17px;
    border-radius: 50%;
    background: radial-gradient(circle at 30% 30%, #fef08a, #d97706 75%);
    color: #1a0f02;
    font-size: 10px;
    font-weight: 900;
    -webkit-text-fill-color: #1a0f02;
    box-shadow: 0 0 8px rgba(250, 204, 21, 0.55);
    flex-shrink: 0;
  }

  .deposit-plus {
    width: 30px; height: 30px; border-radius: 9px; border: 1px solid rgba(254, 240, 138, 0.55);
    background: linear-gradient(135deg, #f59e0b 0%, #d97706 55%, #b45309 100%);
    box-shadow: 0 0 14px rgba(245, 158, 11, 0.5);
    color: #fff; font-size: 19px; font-weight: 800;
    display: flex; align-items: center; justify-content: center;
    cursor: pointer; transition: transform 0.15s ease;
  }
  .deposit-plus:active { transform: scale(0.92); }

  /* ===== SWIPE ROWS ===== */
  .swipe-row {
    display: flex; gap: 12px; overflow-x: auto;
    scroll-snap-type: x mandatory; -webkit-overflow-scrolling: touch;
    padding: 0 14px; scrollbar-width: none;
  }
  .swipe-row::-webkit-scrollbar { display: none; }

  /* ===== HERO BANNERS ===== */
  .hero-card {
    flex: 0 0 88%; scroll-snap-align: start; border-radius: 18px; overflow: hidden;
    border: 1px solid var(--border-rune); background: var(--bg-card);
    display: flex; flex-direction: column; box-shadow: 0 10px 26px rgba(0, 0, 0, 0.65);
  }
  .hero-art-wrap { width: 100%; aspect-ratio: 4 / 3; position: relative; overflow: hidden; background: #100c18; }
  .hero-art-wrap img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .hero-tag {
    position: absolute; top: 12px; left: 12px; font-size: 10px; font-weight: 800;
    text-transform: uppercase; letter-spacing: 0.9px; color: var(--gold-bright);
    background: rgba(11, 9, 18, 0.84); backdrop-filter: blur(6px);
    border: 1px solid rgba(229, 184, 92, 0.45); padding: 4px 10px; border-radius: 99px;
  }
  .hero-body {
    padding: 14px 14px 15px; display: flex; flex-direction: column; gap: 8px;
    background: linear-gradient(180deg, #14111f 0%, #0f0d17 100%); flex: 1;
  }
  .hero-title { font-family: 'Cinzel', serif; font-size: 17px; font-weight: 900; line-height: 1.25; color: #fff; }
  .hero-sub { font-size: 12px; color: var(--text-muted); line-height: 1.4; }

  .hero-btn {
    margin-top: auto; width: 100%; padding: 12px; border-radius: 12px;
    border: 1px solid rgba(255, 224, 150, 0.4);
    background: linear-gradient(135deg, #9f1239 0%, #be123c 55%, #881337 100%);
    color: #fff7e6; font-weight: 700; font-size: 14px; cursor: pointer;
    box-shadow: 0 4px 16px var(--crimson-glow); transition: transform 0.16s ease, opacity 0.2s ease;
  }
  .hero-btn:active { transform: scale(0.97); }
  .hero-btn.gold-btn {
    background: linear-gradient(135deg, #b45309 0%, #d97706 55%, #92400e 100%);
    box-shadow: 0 4px 16px rgba(217, 119, 6, 0.4);
  }
  .hero-btn.green-btn {
    background: linear-gradient(135deg, #15803d 0%, #16a34a 55%, #166534 100%);
    border-color: rgba(134, 239, 172, 0.4);
    box-shadow: 0 4px 16px rgba(34, 197, 94, 0.35);
  }
  .hero-btn.dark-btn {
    background: var(--bg-elevated); border-color: var(--border-rune);
    color: var(--gold-bright); box-shadow: none;
  }
  .hero-btn.disabled-btn {
    background: #231e33; border-color: var(--border-subtle);
    color: var(--text-muted); box-shadow: none; cursor: default;
  }

  /* ===== SECONDARY PROMO ===== */
  .promo-strip {
    margin: 14px 14px 0; border-radius: 16px; padding: 16px;
    border: 1px solid var(--border-rune); position: relative; overflow: hidden;
    min-height: 132px; display: flex; align-items: center; justify-content: space-between;
    background: #140f20; cursor: pointer; box-shadow: 0 8px 22px rgba(0, 0, 0, 0.55);
  }
  .promo-strip img.strip-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: right center; z-index: 0; }
  .promo-strip::after {
    content: ""; position: absolute; inset: 0;
    background: linear-gradient(90deg, rgba(10, 8, 17, 0.94) 0%, rgba(10, 8, 17, 0.78) 52%, rgba(10, 8, 17, 0.12) 100%);
    z-index: 1;
  }
  .promo-strip-text { position: relative; z-index: 2; max-width: 68%; }
  .promo-strip-text h3 { font-family: 'Cinzel', serif; font-size: 16px; font-weight: 900; color: var(--gold-bright); margin-bottom: 4px; text-shadow: 0 2px 8px rgba(0, 0, 0, 0.9); }
  .promo-strip-text p { font-size: 12px; color: #e2daf0; margin-bottom: 11px; line-height: 1.35; }
  .btn-small-light {
    background: linear-gradient(135deg, #fff1cf, #e5b85c); color: #16101f; border: none;
    border-radius: 9px; padding: 8px 15px; font-size: 12px; font-weight: 800; cursor: pointer;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.45);
  }

  /* ===== CATEGORY CHIPS ===== */
  .cat-chips { margin-top: 14px; }
  .chip-item {
    flex: 0 0 auto; scroll-snap-align: start; background: var(--bg-card);
    border: 1px solid var(--border-subtle); border-radius: 12px; padding: 10px 14px;
    display: flex; align-items: center; gap: 7px; font-size: 13px; font-weight: 600;
    color: var(--text-main); cursor: pointer; white-space: nowrap; transition: all 0.2s ease;
  }
  .chip-item.active {
    border-color: var(--gold);
    background: linear-gradient(135deg, rgba(229, 184, 92, 0.16), rgba(19, 17, 28, 0.96));
    color: var(--gold-bright);
  }

  /* ===== SECTION BOXES ===== */
  .section-box {
    margin: 16px 14px 0; background: var(--bg-card);
    border: 1px solid var(--border-subtle); border-radius: 18px; padding: 14px 0 16px;
  }
  .section-header { display: flex; align-items: center; justify-content: space-between; padding: 0 14px 12px; }
  .section-title { display: flex; align-items: center; gap: 8px; font-family: 'Cinzel', serif; font-size: 15px; font-weight: 800; color: var(--text-main); }
  .btn-all {
    background: var(--bg-elevated); border: 1px solid var(--border-rune); color: var(--gold);
    font-size: 11px; font-weight: 700; padding: 6px 11px; border-radius: 8px; cursor: pointer;
    transition: transform 0.14s ease;
  }
  .btn-all:active { transform: scale(0.95); }

  /* ===== ONEX GAMES ===== */
  .game-card {
    flex: 0 0 142px; aspect-ratio: 3 / 4; scroll-snap-align: start;
    border-radius: 14px; position: relative; overflow: hidden;
    border: 1px solid var(--border-rune); background: #0d0b14; cursor: pointer;
    transition: transform 0.18s ease;
  }
  .game-card:active { transform: scale(0.97); }
  .game-card img { width: 100%; height: 100%; object-fit: cover; object-position: center; display: block; }
  .game-card.tower-card img { transform: scale(1.1); }
  .game-card-top {
    position: absolute; top: 0; left: 0; right: 0; padding: 8px 6px 14px;
    background: linear-gradient(180deg, rgba(9, 8, 14, 0.92) 0%, rgba(9, 8, 14, 0) 100%);
    font-family: 'Cinzel', serif; font-size: 10.5px; font-weight: 900; text-align: center;
    letter-spacing: 0.5px; color: #fff; text-shadow: 0 2px 6px #000; z-index: 2;
  }

  /* ===== SLOT DEMO +10000 INFO NOTE ===== */
  .slot-demo-note {
    margin: 12px 14px 0;
    padding: 11px 13px;
    border-radius: 13px;
    background: linear-gradient(135deg, rgba(139, 92, 246, 0.14), rgba(28, 24, 42, 0.94));
    border: 1px solid rgba(229, 184, 92, 0.36);
    font-size: 12px;
    line-height: 1.45;
    color: #e6dff5;
  }
  .slot-demo-note strong {
    color: var(--gold-bright);
    display: inline-block;
    margin-bottom: 2px;
  }

  /* ===== DUAL ACTION CARDS ===== */
  .dual-section { margin-top: 16px; }
  .dual-card {
    flex: 0 0 78%; scroll-snap-align: start; border-radius: 16px; padding: 15px;
    position: relative; overflow: hidden; min-height: 178px;
    display: flex; flex-direction: column; justify-content: space-between;
    border: 1px solid var(--border-rune); background: #140f20; cursor: pointer;
    box-shadow: 0 8px 22px rgba(0, 0, 0, 0.55);
  }
  .dual-card img.dual-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: right center; z-index: 0; }
  .dual-card::after {
    content: ""; position: absolute; inset: 0;
    background: linear-gradient(95deg, rgba(11, 9, 19, 0.95) 0%, rgba(11, 9, 19, 0.8) 54%, rgba(11, 9, 19, 0.22) 100%);
    z-index: 1;
  }
  .dual-content { position: relative; z-index: 2; max-width: 78%; }
  .dual-pill {
    display: inline-flex; align-items: center; gap: 6px; background: rgba(11, 9, 18, 0.88);
    border: 1px solid var(--border-rune); padding: 4px 10px; border-radius: 99px;
    font-size: 11px; font-weight: 700; color: var(--text-main); width: fit-content;
  }
  .pill-dot {
    background: #e11d48; color: #fff; font-size: 10px; font-weight: 800;
    width: 17px; height: 17px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
  }
  .dual-card h4 { font-family: 'Cinzel', serif; font-size: 15px; font-weight: 900; line-height: 1.25; margin-top: 10px; color: #fff; }
  .dual-card p { font-size: 11.5px; color: #dfd6f0; margin-top: 5px; line-height: 1.35; }
  .mission-mini-tag {
    display: inline-block; margin-top: 7px; background: rgba(229, 184, 92, 0.16);
    border: 1px solid rgba(229, 184, 92, 0.4); color: var(--gold-bright);
    font-size: 10.5px; font-weight: 700; padding: 3px 8px; border-radius: 8px; width: fit-content;
  }
  .dual-link { position: relative; z-index: 2; font-size: 12px; font-weight: 800; color: var(--gold-bright); margin-top: 10px; }

  /* ===== HOME TOURNAMENTS PREVIEW & LIVE WINS ===== */
  .tourn-card {
    flex: 0 0 88%; scroll-snap-align: start; border-radius: 16px; overflow: hidden;
    border: 1px solid var(--border-rune); background: #100d18; display: flex; flex-direction: column;
  }
  .tourn-art { width: 100%; aspect-ratio: 16 / 9; position: relative; overflow: hidden; background: #0d0a14; }
  .tourn-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .ribbon-active {
    position: absolute; top: 12px; left: -28px; transform: rotate(-38deg);
    background: linear-gradient(90deg, #15803d, #22c55e); color: #051b0d;
    font-size: 10px; font-weight: 900; padding: 3px 32px; text-transform: uppercase;
  }
  .tourn-body { padding: 13px 14px 14px; display: flex; flex-direction: column; gap: 10px; flex: 1; }
  .tourn-head { text-align: center; }
  .tourn-head h4 { font-family: 'Cinzel', serif; font-size: 15px; font-weight: 900; color: #fff; }
  .excl-badge {
    display: inline-block; margin-top: 5px; background: rgba(139, 92, 246, 0.2);
    border: 1px solid rgba(167, 139, 250, 0.45); color: #e9d5ff;
    font-size: 10.5px; font-weight: 700; padding: 2px 10px; border-radius: 99px;
  }
  .tourn-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .stat-box {
    background: var(--bg-elevated); border: 1px solid var(--border-subtle);
    border-radius: 10px; padding: 8px; text-align: center;
  }
  .stat-box span { display: block; font-size: 10px; color: var(--text-muted); margin-bottom: 2px; }
  .stat-box strong { font-size: 14px; color: var(--gold); }
  .tourn-btn {
    width: 100%; padding: 10px; border-radius: 10px; border: 1px solid var(--border-rune);
    background: linear-gradient(135deg, #6d28d9, #4c1d95); color: #fff; font-weight: 700; font-size: 13px; cursor: pointer;
    margin-top: auto;
  }
  .tourn-timer { text-align: center; font-size: 11.5px; font-weight: 700; color: #fde047; font-variant-numeric: tabular-nums; }

  .win-card {
    flex: 0 0 226px; scroll-snap-align: start; background: var(--bg-elevated);
    border: 1px solid var(--border-rune); border-radius: 14px; padding: 10px;
    display: flex; align-items: center; gap: 11px;
  }
  .win-thumb {
    width: 54px; height: 72px; border-radius: 10px; object-fit: cover;
    border: 1px solid var(--border-rune); flex-shrink: 0; background: #0d0b14;
  }
  .win-info { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .win-user { font-size: 11px; color: var(--text-muted); }
  .win-game { font-size: 13px; font-weight: 700; color: var(--text-main); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .win-amount {
    display: inline-block; background: linear-gradient(135deg, #eab308, #ca8a04);
    color: #140d02; font-weight: 800; font-size: 12px; padding: 3px 9px; border-radius: 99px; width: fit-content;
  }

  /* ===== FOOTER ===== */
  .footer-area { margin: 24px 14px 0; padding-bottom: 16px; }
  .footer-top { display: flex; align-items: center; justify-content: space-between; }
  .scroll-top-btn {
    width: 38px; height: 38px; border-radius: 10px; background: var(--bg-elevated);
    border: 1px solid var(--border-rune); color: var(--gold);
    display: flex; align-items: center; justify-content: center; cursor: pointer; font-weight: 800; font-size: 16px;
  }
  .partners-card {
    margin-top: 16px; border-radius: 16px; padding: 18px 16px; border: 1px solid var(--border-rune);
    position: relative; overflow: hidden; min-height: 136px; display: flex; align-items: center;
    background: #171222; cursor: pointer; box-shadow: 0 8px 22px rgba(0, 0, 0, 0.55);
  }
  .partners-card img.strip-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: right center; z-index: 0; }
  .partners-card::after {
    content: ""; position: absolute; inset: 0;
    background: linear-gradient(90deg, rgba(10, 8, 17, 0.95) 0%, rgba(10, 8, 17, 0.78) 48%, rgba(10, 8, 17, 0.1) 100%);
    z-index: 1;
  }
  .partners-content { position: relative; z-index: 2; max-width: 66%; }
  .partners-content h4 { font-family: 'Cinzel', serif; font-size: 16px; font-weight: 900; color: var(--gold-bright); margin-bottom: 4px; }
  .partners-content p { font-size: 12px; color: #e4dcf2; margin-bottom: 11px; line-height: 1.35; }
  .footer-nav-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 22px; }
  .footer-col h5 { font-family: 'Cinzel', serif; font-size: 14px; color: var(--text-main); margin-bottom: 10px; }
  .footer-col ul { list-style: none; display: flex; flex-direction: column; gap: 9px; }
  .footer-col button { background: none; border: none; color: var(--text-muted); font-family: inherit; font-size: 12.5px; text-align: left; cursor: pointer; padding: 2px 0; }
  .footer-col button:hover { color: var(--gold); }
  .payments-strip {
    margin-top: 22px; padding: 14px 0; border-top: 1px solid var(--border-subtle); border-bottom: 1px solid var(--border-subtle);
    display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; opacity: 0.55; font-size: 11.5px; font-weight: 800; letter-spacing: 0.8px;
  }
  .copyright-row { margin-top: 14px; display: flex; justify-content: space-between; font-size: 12px; color: var(--text-muted); }

  /* =========================================================
     VIEW 2: BONUSES TAB
     ========================================================= */
  .bonus-hero-box {
    margin: 8px 14px 0; border-radius: 20px; overflow: hidden;
    border: 1px solid var(--border-rune); background: linear-gradient(180deg, #1d1533 0%, #120e1e 100%);
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.7);
  }
  .bonus-hero-art { width: 100%; aspect-ratio: 16 / 9; position: relative; overflow: hidden; background: #0d0914; }
  .bonus-hero-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .bonus-hero-art::after { content: ""; position: absolute; inset: 0; background: linear-gradient(180deg, transparent 45%, #19132b 100%); }
  .bonus-hero-body { padding: 4px 16px 18px; position: relative; z-index: 2; }
  .bonus-hero-body h1 { font-family: 'Cinzel', serif; font-size: 21px; font-weight: 900; color: #fff; margin-bottom: 6px; }
  .bonus-hero-body .sub { font-size: 12.5px; color: #c8bddb; line-height: 1.4; margin-bottom: 14px; }

  .balance-row-card {
    background: rgba(11, 9, 18, 0.72); border: 1px solid var(--border-subtle);
    border-radius: 13px; padding: 11px 14px; display: flex; align-items: center; justify-content: space-between; margin-bottom: 9px;
  }
  .bal-left { display: flex; align-items: center; gap: 11px; }
  .bal-icon {
    width: 36px; height: 36px; border-radius: 10px; background: var(--bg-elevated);
    border: 1px solid var(--border-rune); display: flex; align-items: center; justify-content: center; color: var(--gold);
  }
  .bal-texts span { display: block; font-size: 11px; color: var(--text-muted); }
  .bal-texts strong { font-size: 15px; color: #fff; }

  .promo-input-box {
    display: flex; gap: 8px; background: rgba(9, 7, 15, 0.85);
    border: 1px solid var(--border-rune); border-radius: 13px; padding: 5px 5px 5px 12px; margin-top: 12px; align-items: center;
  }
  .promo-input-box input { flex: 1; min-width: 0; background: none; border: none; color: #fff; font-family: inherit; font-size: 13px; outline: none; }
  .promo-apply-btn {
    background: linear-gradient(135deg, #d97706, #b45309); color: #fff; border: none;
    border-radius: 9px; padding: 9px 14px; font-size: 12px; font-weight: 800; cursor: pointer; flex-shrink: 0;
  }
  .promo-msg { font-size: 11.5px; margin-top: 8px; min-height: 16px; color: var(--gold-bright); }

  .personal-empty-box {
    margin: 14px 14px 0; background: var(--bg-card); border: 1px solid var(--border-subtle);
    border-radius: 16px; padding: 18px 16px; text-align: center;
  }
  .personal-empty-box h4 { font-family: 'Cinzel', serif; font-size: 15px; color: #fff; margin-bottom: 5px; }
  .personal-empty-box p { font-size: 12px; color: var(--text-muted); line-height: 1.4; }

  .feature-banner {
    margin: 14px 14px 0; border-radius: 18px; padding: 18px 16px; border: 1px solid var(--border-rune);
    position: relative; overflow: hidden; min-height: 168px; display: flex; flex-direction: column;
    justify-content: space-between; background: #140f20; box-shadow: 0 10px 24px rgba(0, 0, 0, 0.58);
  }
  .feature-banner img.fb-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: right center; z-index: 0; }
  .feature-banner::after {
    content: ""; position: absolute; inset: 0;
    background: linear-gradient(95deg, rgba(10, 8, 17, 0.96) 0%, rgba(10, 8, 17, 0.82) 52%, rgba(10, 8, 17, 0.18) 100%);
    z-index: 1;
  }
  .fb-content { position: relative; z-index: 2; max-width: 72%; }
  .fb-badge {
    display: inline-block; background: linear-gradient(135deg, #eab308, #ca8a04); color: #140d02;
    font-size: 10px; font-weight: 900; text-transform: uppercase; padding: 3px 9px; border-radius: 99px; margin-bottom: 8px;
  }
  .fb-content h3 { font-family: 'Cinzel', serif; font-size: 17px; font-weight: 900; color: #fff; line-height: 1.22; margin-bottom: 6px; }
  .fb-content p { font-size: 12px; color: #dcd3ec; line-height: 1.4; margin-bottom: 13px; }
  .fb-btn {
    position: relative; z-index: 2; width: fit-content;
    background: linear-gradient(135deg, #fff1cf, #e5b85c); color: #16101f; border: none;
    border-radius: 10px; padding: 9px 16px; font-size: 12.5px; font-weight: 800; cursor: pointer;
  }

  .daily-card {
    flex: 0 0 84%; scroll-snap-align: start; border-radius: 16px; overflow: hidden;
    border: 1px solid var(--border-rune); background: #120f1e; display: flex; flex-direction: column;
  }
  .daily-art { width: 100%; aspect-ratio: 16 / 9; overflow: hidden; background: #0b0812; }
  .daily-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .daily-body { padding: 14px; display: flex; flex-direction: column; gap: 10px; flex: 1; }
  .today-pill {
    display: inline-flex; align-items: center; gap: 5px; background: rgba(255, 241, 207, 0.95);
    color: #16101f; font-size: 11px; font-weight: 800; padding: 4px 10px; border-radius: 99px; width: fit-content;
  }
  .daily-body h4 { font-family: 'Cinzel', serif; font-size: 16px; font-weight: 900; color: #fff; line-height: 1.25; }
  .daily-specs { display: flex; flex-direction: column; gap: 6px; font-size: 12px; border-top: 1px solid var(--border-subtle); padding-top: 9px; }
  .daily-spec-row { display: flex; justify-content: space-between; color: var(--text-muted); }
  .daily-spec-row strong { color: var(--text-main); font-weight: 700; }

  .altar-banner {
    margin: 14px 14px 0; border-radius: 18px; overflow: hidden;
    background: linear-gradient(145deg, #241038 0%, #150c21 65%, #0e0a16 100%);
    border: 1px solid var(--border-rune); display: flex; flex-direction: column;
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.65);
  }
  .altar-banner-art { width: 100%; aspect-ratio: 16 / 9; overflow: hidden; background: #0d0914; }
  .altar-banner-art img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .altar-banner-body { padding: 15px 16px 17px; display: flex; flex-direction: column; gap: 10px; }
  .altar-banner-body h3 { font-family: 'Cinzel', serif; font-size: 17px; font-weight: 900; color: #fff; line-height: 1.25; }
  .altar-banner-body p { font-size: 12px; color: #d7cce8; line-height: 1.45; }
  .rune-mini-row { display: flex; gap: 7px; margin-top: 2px; }
  .rune-mini-slot {
    flex: 1; background: rgba(10, 8, 16, 0.78); border: 1px solid var(--border-rune);
    border-radius: 10px; padding: 8px 4px; text-align: center; font-size: 11px; font-weight: 700; color: var(--gold-bright);
  }

  .terms-card {
    margin: 14px 14px 0; background: linear-gradient(135deg, #1b162b, #120f1c);
    border: 1px solid var(--border-subtle); border-radius: 16px; padding: 16px; cursor: pointer;
  }
  .terms-card h4 { font-family: 'Cinzel', serif; font-size: 15px; color: var(--gold-bright); margin-bottom: 5px; }
  .terms-card p { font-size: 12px; color: var(--text-muted); margin-bottom: 8px; }
  .terms-card span { font-size: 12px; font-weight: 700; color: #fff; }

  .faq-box {
    margin: 14px 14px 0; background: var(--bg-card); border: 1px solid var(--border-subtle);
    border-radius: 18px; padding: 16px 14px;
  }
  .faq-box h3 { font-family: 'Cinzel', serif; font-size: 16px; color: #fff; margin-bottom: 12px; }
  .faq-item { background: var(--bg-elevated); border: 1px solid var(--border-subtle); border-radius: 12px; margin-bottom: 8px; overflow: hidden; }
  .faq-q {
    width: 100%; background: none; border: none; color: var(--text-main); font-family: inherit;
    font-size: 12.5px; font-weight: 600; text-align: left; padding: 13px 14px;
    display: flex; align-items: center; justify-content: space-between; gap: 10px; cursor: pointer;
  }
  .faq-a-content { padding: 10px 14px 13px; font-size: 12px; color: #c8bddb; line-height: 1.5; border-top: 1px solid rgba(155, 114, 242, 0.12); }

  /* =========================================================
     VIEW 3: TOURNAMENTS TAB (ACTIVE & COMPLETED + CREATE)
     ========================================================= */
  .tourn-segment-wrap {
    margin: 10px 14px 14px;
    background: var(--bg-card);
    border: 1px solid var(--border-subtle);
    border-radius: 14px;
    padding: 4px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
  }
  .tourn-seg-btn {
    border: none;
    background: none;
    color: var(--text-muted);
    font-family: inherit;
    font-size: 12.5px;
    font-weight: 800;
    padding: 10px 8px;
    border-radius: 10px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    transition: all 0.24s var(--ease-smooth);
  }
  .tourn-seg-btn.active {
    background: linear-gradient(135deg, rgba(229, 184, 92, 0.2), rgba(139, 92, 246, 0.22));
    color: var(--gold-bright);
    box-shadow: inset 0 0 0 1px var(--border-rune);
  }
  .live-dot {
    width: 7px; height: 7px; border-radius: 50%; background: #22c55e;
    box-shadow: 0 0 8px #22c55e;
  }

  .tourn-create-card {
    margin: 0 14px 16px;
    background: linear-gradient(145deg, #19142b 0%, #110e1d 100%);
    border: 1px solid var(--border-rune);
    border-radius: 18px;
    padding: 16px;
  }
  .tourn-create-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 10px;
    margin-top: 10px;
  }
  .tourn-create-grid .set-input {
    margin-bottom: 0;
  }

  .tourn-full-card {
    margin: 0 14px 16px;
    border-radius: 18px;
    overflow: hidden;
    border: 1px solid var(--border-rune);
    background: linear-gradient(180deg, #171326 0%, #100d1a 100%);
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.65);
    display: flex;
    flex-direction: column;
  }
  .tourn-full-top {
    padding: 12px 14px;
    background: rgba(9, 8, 16, 0.72);
    border-bottom: 1px solid var(--border-subtle);
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .tourn-prize-pill {
    display: flex;
    align-items: center;
    gap: 7px;
    font-family: 'Cinzel', serif;
    font-size: 16px;
    font-weight: 900;
    color: var(--gold-bright);
  }
  .tourn-countdown-grid {
    display: flex;
    align-items: center;
    gap: 6px;
    font-variant-numeric: tabular-nums;
  }
  .cd-unit { text-align: center; }
  .cd-unit strong { display: block; font-size: 13px; color: #fff; line-height: 1.1; }
  .cd-unit span { display: block; font-size: 8.5px; color: var(--text-muted); text-transform: uppercase; }
  .cd-sep { color: var(--gold); font-weight: 800; font-size: 12px; margin-top: -8px; }

  .tourn-hero-banner {
    position: relative;
    padding: 16px 14px;
    min-height: 118px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    overflow: hidden;
  }
  .tourn-hero-banner img {
    position: absolute; inset: 0; width: 100%; height: 100%;
    object-fit: cover; object-position: right center; z-index: 0; opacity: 0.7;
  }
  .tourn-hero-banner::after {
    content: ""; position: absolute; inset: 0;
    background: linear-gradient(95deg, rgba(14, 11, 24, 0.96) 0%, rgba(14, 11, 24, 0.8) 56%, rgba(14, 11, 24, 0.25) 100%);
    z-index: 1;
  }
  .tourn-hero-text { position: relative; z-index: 2; max-width: 78%; }
  .tourn-game-tag {
    display: inline-block;
    background: rgba(139, 92, 246, 0.24);
    border: 1px solid rgba(167, 139, 250, 0.5);
    color: #e9d5ff;
    font-size: 10px; font-weight: 800; text-transform: uppercase;
    padding: 3px 8px; border-radius: 99px; margin-bottom: 6px;
  }
  .tourn-hero-text h3 {
    font-family: 'Cinzel', serif; font-size: 17px; font-weight: 900; color: #fff; line-height: 1.2; margin-bottom: 5px;
  }
  .tourn-hero-text p {
    font-size: 11.5px; color: #dcd3ec; line-height: 1.35;
  }

  .tourn-full-body { padding: 12px 14px 15px; display: flex; flex-direction: column; flex: 1; }
  .tourn-meta-2 {
    display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 12px;
  }
  .tourn-meta-box {
    background: rgba(9, 8, 16, 0.65); border: 1px solid var(--border-subtle);
    border-radius: 11px; padding: 9px; text-align: center;
  }
  .tourn-meta-box strong { display: block; font-size: 14px; color: #fff; }
  .tourn-meta-box span { display: block; font-size: 10.5px; color: var(--text-muted); margin-top: 2px; }

  .tourn-lb-list { display: flex; flex-direction: column; gap: 6px; margin-bottom: 13px; }
  .tourn-lb-row {
    display: flex; align-items: center; justify-content: space-between;
    background: var(--bg-elevated); border: 1px solid var(--border-subtle);
    border-radius: 10px; padding: 8px 11px; font-size: 12.5px;
  }
  .tourn-lb-row.p1 { border-color: rgba(250, 204, 21, 0.5); background: linear-gradient(90deg, rgba(250, 204, 21, 0.12), rgba(28, 24, 42, 0.96)); }
  .tourn-lb-row.p2 { border-color: rgba(203, 213, 225, 0.4); }
  .tourn-lb-row.p3 { border-color: rgba(217, 119, 6, 0.45); }
  .lb-left { display: flex; align-items: center; gap: 9px; }
  .lb-rank {
    width: 22px; height: 22px; border-radius: 50%;
    background: #0d0a16; border: 1px solid var(--border-subtle);
    display: flex; align-items: center; justify-content: center;
    font-size: 11px; font-weight: 800; color: var(--text-muted);
  }
  .tourn-lb-row.p1 .lb-rank { background: #eab308; color: #140d02; border-color: #fef08a; }
  .tourn-lb-row.p2 .lb-rank { background: #cbd5e1; color: #0f172a; }
  .tourn-lb-row.p3 .lb-rank { background: #d97706; color: #fff; }
  .lb-name { font-weight: 600; color: #fff; }
  .lb-score { font-weight: 800; color: var(--gold-bright); }

  /* =========================================================
     VIEW 4: PLAYER PROFILE TAB
     ========================================================= */
  .prof-header-card {
    margin: 8px 14px 0;
    border-radius: 18px;
    padding: 16px;
    background: linear-gradient(135deg, #251646 0%, #161028 60%, #100c1b 100%);
    border: 1px solid var(--border-rune);
    display: flex;
    align-items: center;
    justify-content: space-between;
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.65);
  }
  .prof-user-left { display: flex; align-items: center; gap: 13px; }
  .prof-avatar-wrap { position: relative; width: 58px; height: 58px; flex-shrink: 0; }
  .prof-avatar-img {
    width: 58px; height: 58px; border-radius: 16px; object-fit: cover;
    border: 2px solid var(--gold); box-shadow: 0 0 16px rgba(229, 184, 92, 0.35);
    display: block;
  }
  .prof-rank-mini {
    position: absolute; bottom: -5px; right: -5px;
    width: 24px; height: 24px; border-radius: 50%;
    object-fit: cover; border: 1.5px solid var(--gold-bright);
    background: #0d0a16;
  }
  .prof-user-meta h2 { font-family: 'Cinzel', serif; font-size: 18px; font-weight: 900; color: #fff; line-height: 1.2; }
  .prof-id-row {
    display: inline-flex; align-items: center; gap: 6px; margin-top: 4px;
    font-size: 12px; color: #c8bddb; cursor: pointer;
  }
  .prof-logout-btn {
    width: 36px; height: 36px; border-radius: 10px;
    background: rgba(11, 9, 18, 0.65); border: 1px solid var(--border-subtle);
    color: var(--text-muted); display: flex; align-items: center; justify-content: center; cursor: pointer;
  }

  .prof-subtabs {
    display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none;
    padding: 12px 14px 4px; border-bottom: 1px solid var(--border-subtle);
  }
  .prof-subtabs::-webkit-scrollbar { display: none; }
  .prof-subtab {
    flex: 0 0 auto; background: none; border: none;
    color: var(--text-muted); font-family: inherit; font-size: 12.5px; font-weight: 700;
    padding: 8px 12px 10px; cursor: pointer; position: relative;
    display: flex; align-items: center; gap: 6px; white-space: nowrap;
    transition: color 0.2s ease;
  }
  .prof-subtab.active { color: var(--gold-bright); }
  .prof-subtab.active::after {
    content: ""; position: absolute; left: 8px; right: 8px; bottom: 0; height: 2.5px;
    border-radius: 99px; background: linear-gradient(90deg, var(--gold), var(--arcane));
  }

  .prof-subview { display: none; padding: 14px 14px 0; animation: fadeInView 0.24s var(--ease-smooth); }
  .prof-subview.active { display: block; }

  .prof-card {
    background: var(--bg-card); border: 1px solid var(--border-subtle);
    border-radius: 16px; padding: 15px; margin-bottom: 12px;
  }
  .prof-bal-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; }
  .prof-bal-head span { font-size: 12px; color: var(--text-muted); }
  .prof-bal-val {
    font-size: 26px; font-weight: 900; margin-bottom: 14px;
    display: flex; align-items: center; gap: 10px;
    font-variant-numeric: tabular-nums;
    background: linear-gradient(180deg, #ffffff 0%, #fde68a 100%);
    -webkit-background-clip: text; -webkit-text-fill-color: transparent;
    filter: drop-shadow(0 2px 10px rgba(229, 184, 92, 0.25));
  }
  .prof-bal-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px; }

  .prof-details-trigger {
    width: 100%; background: none; border: none; border-top: 1px solid var(--border-subtle);
    padding: 10px 0 0; color: var(--text-muted); font-family: inherit; font-size: 12px; font-weight: 600;
    display: flex; align-items: center; justify-content: space-between; cursor: pointer;
  }

  /* RANK CARD IN PROFILE */
  .rank-card-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
  .rank-card-head h4 { font-family: 'Cinzel', serif; font-size: 15px; color: #fff; }
  .rank-card-body { display: flex; align-items: center; gap: 13px; }
  .rank-emblem-lg {
    width: 62px; height: 62px; border-radius: 14px; object-fit: cover;
    border: 1.5px solid var(--border-rune); background: #0d0a16; flex-shrink: 0;
  }
  .rank-prog-wrap { flex: 1; min-width: 0; }
  .rank-name-row { font-family: 'Cinzel', serif; font-size: 15px; font-weight: 900; color: var(--gold-bright); margin-bottom: 7px; }
  .xp-bar-track { width: 100%; height: 7px; border-radius: 99px; background: #221d36; overflow: hidden; margin-bottom: 6px; }
  .xp-bar-fill { height: 100%; width: 25%; border-radius: 99px; background: linear-gradient(90deg, #d97706, #fde047); transition: width 0.5s var(--ease-smooth); }
  .xp-nums { display: flex; justify-content: space-between; font-size: 11px; color: var(--text-muted); font-weight: 700; }

  /* STATS IN PROFILE */
  .stat-list-row {
    display: flex; align-items: center; gap: 12px; padding: 10px 0;
    border-bottom: 1px solid rgba(155, 114, 242, 0.1);
  }
  .stat-list-row:last-child { border-bottom: none; padding-bottom: 0; }
  .stat-list-info strong { display: block; font-size: 15px; color: #fff; }
  .stat-list-info span { display: block; font-size: 11.5px; color: var(--text-muted); }

  /* HISTORY ACCORDION ROWS */
  .hist-row-card {
    background: var(--bg-card); border: 1px solid var(--border-subtle);
    border-radius: 14px; margin-bottom: 9px; overflow: hidden;
    transition: border-color 0.2s ease;
  }
  .hist-row-card.open { border-color: var(--border-rune); }
  .hist-row-head {
    width: 100%; background: none; border: none; color: #fff; font-family: inherit;
    padding: 12px 13px; display: flex; align-items: center; justify-content: space-between; gap: 10px;
    cursor: pointer; text-align: left;
  }
  .hist-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .bank-card-mini {
    width: 52px !important;
    height: 34px !important;
    object-fit: contain !important;
    background: #08060e !important;
    border-radius: 7px;
    border: 1px solid var(--border-rune);
    flex-shrink: 0;
  }
  .hist-title { font-size: 13px; font-weight: 700; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .hist-right { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
  .hist-amount { font-size: 13.5px; font-weight: 800; color: #fff; }
  .status-dot {
    width: 18px; height: 18px; border-radius: 50%; display: inline-flex;
    align-items: center; justify-content: center; font-size: 10px; font-weight: 900;
  }
  .status-dot.ok { background: rgba(34, 197, 94, 0.2); color: #4ade80; border: 1px solid rgba(34, 197, 94, 0.6); }
  .status-dot.err { background: rgba(239, 68, 68, 0.2); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.6); }
  .status-dot.wait { background: rgba(250, 204, 21, 0.2); color: #facc15; border: 1px solid rgba(250, 204, 21, 0.6); }

  .hist-details-grid {
    padding: 11px 13px 13px;
    border-top: 1px solid rgba(155, 114, 242, 0.12);
    display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;
    background: rgba(9, 8, 16, 0.45);
  }
  .hd-cell span { display: block; font-size: 10px; color: var(--text-muted); margin-bottom: 2px; }
  .hd-cell strong { display: block; font-size: 12px; color: #fff; }

  .coeff-pill {
    display: inline-block; padding: 2px 7px; border-radius: 6px; font-size: 11px; font-weight: 800;
  }
  .coeff-pill.win { background: rgba(34, 197, 94, 0.18); color: #4ade80; border: 1px solid rgba(34, 197, 94, 0.45); }
  .coeff-pill.loss { background: rgba(239, 68, 68, 0.18); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.45); }

  /* SETTINGS FORM */
  .set-field-label { font-size: 11px; color: var(--text-muted); margin-bottom: 5px; display: block; }
  .set-input {
    width: 100%; background: var(--bg-elevated); border: 1px solid var(--border-subtle);
    border-radius: 11px; padding: 11px 12px; color: #fff; font-family: inherit; font-size: 13.5px;
    outline: none; margin-bottom: 10px; transition: border-color 0.2s ease;
  }
  .set-input:focus { border-color: var(--gold); }

  /* ===== BANK CARD TILES IN DEPOSIT & WITHDRAW ===== */
  .method-grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 9px; }
  .method-tile {
    background: linear-gradient(155deg, #1b172b 0%, #13101f 100%);
    border: 1px solid var(--border-subtle); border-radius: 14px; padding: 10px;
    position: relative; cursor: pointer; transition: border-color 0.2s ease, transform 0.15s ease;
    display: flex; flex-direction: column; gap: 7px; overflow: hidden;
  }
  .method-tile:active { transform: scale(0.97); }
  .method-tile:hover { border-color: var(--gold); }
  .method-card-art-wrap {
    width: 100% !important;
    height: auto !important;
    aspect-ratio: 3 / 2 !important;
    border-radius: 10px;
    overflow: hidden;
    background: #08060e;
    border: 1px solid rgba(229, 184, 92, 0.18);
    position: relative;
  }
  .method-card-art-wrap img {
    width: 100% !important;
    height: 100% !important;
    object-fit: contain !important;
    display: block;
    background: #08060e;
  }
  .method-badge-rec {
    position: absolute; top: 6px; right: 6px;
    background: linear-gradient(135deg, #15803d, #22c55e); color: #041b0c;
    font-size: 9.5px; font-weight: 900; padding: 2px 7px; border-radius: 6px;
    box-shadow: 0 2px 8px rgba(0,0,0,0.6);
  }
  .method-tile-name { font-size: 13px; font-weight: 700; color: #fff; line-height: 1.2; }
  .method-tile-min { font-size: 11px; color: var(--text-muted); margin-top: -3px; }

  .dep-back-btn {
    width: 32px; height: 32px; border-radius: 9px; background: var(--bg-elevated);
    border: 1px solid var(--border-subtle); color: var(--gold); font-size: 16px; font-weight: 800;
    cursor: pointer; display: flex; align-items: center; justify-content: center;
  }
  .dep-bal-mini { text-align: right; line-height: 1.2; }
  .dep-bal-mini span { display: block; font-size: 10px; color: var(--text-muted); }
  .dep-bal-mini strong { font-size: 13px; color: #fff; }

  .selected-method-bar {
    background: var(--bg-elevated); border: 1px solid var(--border-rune); border-radius: 13px;
    padding: 9px 12px; display: flex; align-items: center; justify-content: space-between;
    margin-bottom: 14px; cursor: pointer;
  }
  .selected-method-left { display: flex; align-items: center; gap: 10px; }

  .bonus-toggle-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
  .bonus-toggle-row span { font-size: 14px; font-weight: 700; color: #fff; }

  .ios-switch {
    width: 46px; height: 26px; border-radius: 99px; background: #2c263f;
    border: 1px solid var(--border-subtle); position: relative; cursor: pointer;
    transition: background 0.24s ease;
  }
  .ios-switch.on { background: linear-gradient(135deg, #d97706, #eab308); border-color: var(--gold-bright); }
  .ios-switch::after {
    content: ""; position: absolute; top: 2px; left: 2px; width: 20px; height: 20px;
    border-radius: 50%; background: #fff; transition: transform 0.24s var(--ease-smooth);
  }
  .ios-switch.on::after { transform: translateX(20px); }

  .dep-bonus-banner {
    position: relative; border-radius: 14px; overflow: hidden; border: 1.5px solid var(--gold);
    min-height: 82px; padding: 12px 14px; display: flex; align-items: center; justify-content: space-between;
    margin-bottom: 10px; cursor: pointer; transition: filter 0.25s ease, opacity 0.25s ease, border-color 0.25s ease;
    background: #1a122e;
  }
  .dep-bonus-banner.off { filter: grayscale(100%); opacity: 0.55; border-color: var(--border-subtle); }
  .dep-bonus-banner img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: right center; opacity: 0.55; z-index: 0; }
  .dep-bonus-banner::after {
    content: ""; position: absolute; inset: 0;
    background: linear-gradient(90deg, rgba(16, 11, 30, 0.96) 0%, rgba(16, 11, 30, 0.72) 55%, rgba(16, 11, 30, 0.18) 100%);
    z-index: 1;
  }
  .dep-bonus-banner-text { position: relative; z-index: 2; max-width: 66%; }
  .dep-bonus-banner-text strong { display: block; font-size: 13.5px; color: #fff; margin-bottom: 3px; }
  .dep-bonus-banner-text span { font-size: 11.5px; color: #d6cee8; }
  .dep-selected-pill {
    position: relative; z-index: 2; background: #fff; color: #16101f; font-size: 11px; font-weight: 800;
    padding: 4px 10px; border-radius: 99px; display: inline-flex; align-items: center; gap: 5px;
  }
  .dep-selected-pill::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: #d97706; }

  .amount-dark-box {
    background: linear-gradient(160deg, #171329 0%, #100d1c 100%);
    border: 1px solid var(--border-rune); border-radius: 16px; padding: 13px; margin-bottom: 12px;
  }
  .amount-inner-field {
    background: #0b0912; border: 1px solid var(--border-subtle); border-radius: 12px;
    padding: 10px 12px; display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 9px;
  }
  .amount-inner-left { flex: 1; min-width: 0; }
  .amount-inner-left label { display: block; font-size: 10.5px; color: var(--text-muted); margin-bottom: 2px; }
  .amount-inner-left input { width: 100%; background: none; border: none; color: #fff; font-family: 'Inter', sans-serif; font-size: 20px; font-weight: 800; outline: none; }
  .amount-pay-badge { text-align: right; flex-shrink: 0; }
  .amount-pay-badge span { display: block; font-size: 10px; color: var(--text-muted); margin-bottom: 3px; }
  .amount-pay-badge strong { display: inline-block; background: linear-gradient(135deg, #16a34a, #15803d); color: #fff; font-size: 12.5px; font-weight: 800; padding: 4px 10px; border-radius: 8px; }
  .quick-grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-bottom: 6px; }
  .quick-btn-dark {
    background: #1f1a30; border: 1px solid var(--border-subtle); border-radius: 9px;
    padding: 8px 4px; color: #e2daf0; font-size: 11.5px; font-weight: 700; cursor: pointer; text-align: center;
  }
  .quick-btn-dark.active { border-color: var(--gold); color: var(--gold-bright); background: rgba(229, 184, 92, 0.16); }

  .dep-loader-box { padding: 36px 14px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 14px; }
  .rune-spinner {
    width: 54px; height: 54px; border-radius: 50%; border: 3px solid rgba(229, 184, 92, 0.18);
    border-top-color: var(--gold-bright); border-right-color: var(--arcane); animation: spinRune 0.85s linear infinite;
  }
  @keyframes spinRune { to { transform: rotate(360deg); } }
  .dep-progress-track { width: 80%; height: 6px; border-radius: 99px; background: #1c182a; overflow: hidden; }
  .dep-progress-fill { height: 100%; width: 0%; background: linear-gradient(90deg, #8b5cf6, #e5b85c); animation: fill3s 1.5s linear forwards; }
  @keyframes fill3s { from { width: 0%; } to { width: 100%; } }

  .req-card {
    background: var(--bg-elevated); border: 1px solid var(--border-rune); border-radius: 14px;
    padding: 13px; margin-bottom: 12px; display: flex; flex-direction: column; gap: 10px;
  }
  .req-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-bottom: 8px; border-bottom: 1px solid rgba(155, 114, 242, 0.12); }
  .req-row:last-child { border-bottom: none; padding-bottom: 0; }
  .req-label { font-size: 11px; color: var(--text-muted); display: block; }
  .req-val { font-size: 14.5px; font-weight: 800; color: #fff; letter-spacing: 0.4px; }
  .copy-mini-btn {
    background: rgba(229, 184, 92, 0.16); border: 1px solid var(--border-rune); color: var(--gold-bright);
    border-radius: 8px; padding: 6px 10px; font-size: 11px; font-weight: 700; cursor: pointer; flex-shrink: 0;
  }

  /* ===== FLOATING SUPPORT CHAT & BOTTOM HOTBAR ===== */
  .support-fab {
    position: fixed; right: max(14px, calc(50% - 206px)); bottom: calc(80px + var(--safe-bottom));
    width: 50px; height: 50px; border-radius: 50%; border: 1.5px solid var(--gold-bright);
    background: radial-gradient(circle at 30% 30%, #9333ea, #4c1d95 75%);
    box-shadow: 0 6px 22px rgba(139, 92, 246, 0.6), 0 0 14px rgba(229, 184, 92, 0.3);
    color: #fff; display: flex; align-items: center; justify-content: center; cursor: pointer; z-index: 1050;
    transition: transform 0.16s ease;
  }
  .support-fab:active { transform: scale(0.92); }
  .support-fab-dot { position: absolute; top: 1px; right: 1px; width: 12px; height: 12px; border-radius: 50%; background: #22c55e; border: 2px solid #09080e; }

  .bottom-hotbar {
    position: fixed; bottom: 0; left: 50%; transform: translateX(-50%);
    width: 100%; max-width: 440px; min-height: calc(68px + var(--safe-bottom));
    padding: 6px 6px calc(6px + var(--safe-bottom));
    background: rgba(11, 9, 18, 0.96); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
    border-top: 1px solid var(--border-rune); display: grid; grid-template-columns: repeat(5, 1fr); align-items: center; z-index: 1000;
  }
  .nav-tab {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
    color: var(--text-muted); font-size: 10px; font-weight: 600; position: relative;
    padding: 6px 2px; border-radius: 12px; cursor: pointer; background: none; border: none; font-family: inherit;
    transition: color 0.2s ease, background 0.2s ease;
  }
  .nav-tab.active { color: var(--gold); background: rgba(229, 184, 92, 0.12); }
  .nav-center-wrap { display: flex; justify-content: center; align-items: center; }
  .nav-center-plus {
    width: 38px; height: 38px; border-radius: 11px; border: 1.5px solid rgba(255, 232, 175, 0.5);
    background: linear-gradient(135deg, #d97706 0%, #b45309 100%); box-shadow: 0 0 20px rgba(217, 119, 6, 0.55);
    color: #fff; font-size: 21px; font-weight: 700; display: flex; align-items: center; justify-content: center; cursor: pointer;
    transition: transform 0.15s ease;
  }
  .nav-center-plus:active { transform: scale(0.92); }

  /* ===== MODALS, DRAWER, CHAT, CONFIRM, TOAST ===== */
  .modal-backdrop, .chat-backdrop {
    position: fixed; inset: 0; background: rgba(4, 3, 8, 0.78); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
    z-index: 2000; display: flex; align-items: flex-end; justify-content: center;
    opacity: 0; visibility: hidden; pointer-events: none; transition: opacity 0.28s ease, visibility 0.28s ease;
  }
  .chat-backdrop { z-index: 2300; }
  .modal-backdrop.open, .chat-backdrop.open { opacity: 1; visibility: visible; pointer-events: auto; }

  .modal-sheet, .chat-window {
    width: 100%; max-width: 440px; max-height: 90dvh;
    background: linear-gradient(180deg, #161224 0%, #0e0b16 100%);
    border-top: 1.5px solid var(--border-rune); border-radius: 24px 24px 0 0;
    display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 -16px 50px rgba(0, 0, 0, 0.85);
    transform: translateY(100%); transition: transform 0.34s var(--ease-smooth);
  }
  .chat-window { height: 80dvh; max-height: 640px; }
  .modal-backdrop.open .modal-sheet, .chat-backdrop.open .chat-window { transform: translateY(0); }

  .sheet-handle { width: 42px; height: 4px; border-radius: 99px; background: rgba(229, 184, 92, 0.35); margin: 10px auto 2px; flex-shrink: 0; }
  .modal-header { padding: 10px 16px 12px; border-bottom: 1px solid var(--border-subtle); display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .modal-header h3 { font-family: 'Cinzel', serif; font-size: 16px; color: var(--gold-bright); }
  .modal-close { width: 32px; height: 32px; border-radius: 9px; background: var(--bg-elevated); border: 1px solid var(--border-subtle); color: var(--text-main); font-size: 18px; cursor: pointer; flex-shrink: 0; }
  .modal-body { padding: 16px; overflow-y: auto; font-size: 13px; line-height: 1.55; color: #d6cee8; padding-bottom: calc(24px + var(--safe-bottom)); }
  .modal-body h4 { font-family: 'Cinzel', serif; color: #fff; font-size: 14px; margin: 14px 0 6px; }
  .modal-body h4:first-child { margin-top: 0; }

  .rank-tier-row {
    display: flex; align-items: center; gap: 12px;
    background: var(--bg-elevated); border: 1px solid var(--border-subtle);
    border-radius: 14px; padding: 10px 12px; margin-bottom: 9px;
  }
  .rank-tier-row.current { border-color: var(--gold); background: linear-gradient(135deg, rgba(229, 184, 92, 0.14), rgba(28, 24, 42, 0.96)); }
  .rank-tier-img { width: 48px; height: 48px; border-radius: 11px; object-fit: cover; border: 1px solid var(--border-rune); flex-shrink: 0; }
  .rank-tier-info strong { display: block; font-family: 'Cinzel', serif; font-size: 13.5px; color: var(--gold-bright); }
  .rank-tier-info span { display: block; font-size: 11.5px; color: #d6cee8; margin-top: 2px; }

  .chat-head { padding: 14px 16px; background: linear-gradient(135deg, #1d1433 0%, #140f22 100%); border-bottom: 1px solid var(--border-rune); display: flex; align-items: center; justify-content: space-between; }
  .chat-bot-id { display: flex; align-items: center; gap: 10px; }
  .chat-avatar { width: 38px; height: 38px; border-radius: 50%; background: radial-gradient(circle at 30% 30%, #a855f7, #4c1d95); border: 1.5px solid var(--gold); display: flex; align-items: center; justify-content: center; color: #fff; position: relative; }
  .chat-avatar::after { content: ""; position: absolute; bottom: 0; right: 0; width: 10px; height: 10px; border-radius: 50%; background: #22c55e; border: 2px solid #140f22; }
  .chat-bot-meta strong { display: block; font-family: 'Cinzel', serif; font-size: 14px; color: var(--gold-bright); }
  .chat-bot-meta span { font-size: 11px; color: #4ade80; }
  .chat-messages { flex: 1; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
  .msg-row { display: flex; flex-direction: column; max-width: 84%; }
  .msg-row.bot { align-self: flex-start; }
  .msg-row.user { align-self: flex-end; }
  .msg-bubble { padding: 10px 13px; border-radius: 15px; font-size: 12.5px; line-height: 1.45; }
  .msg-row.bot .msg-bubble { background: var(--bg-elevated); border: 1px solid var(--border-subtle); color: #efeaf8; border-bottom-left-radius: 4px; }
  .msg-row.user .msg-bubble { background: linear-gradient(135deg, #b45309, #d97706); color: #fff; border-bottom-right-radius: 4px; }
  .msg-time { font-size: 9.5px; color: var(--text-muted); margin-top: 3px; padding: 0 4px; }
  .msg-row.user .msg-time { text-align: right; }
  .chat-quick-bar { padding: 8px 12px; border-top: 1px solid var(--border-subtle); display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; background: #120e1d; }
  .chat-quick-bar::-webkit-scrollbar { display: none; }
  .chat-q-btn { flex: 0 0 auto; background: var(--bg-elevated); border: 1px solid var(--border-rune); color: var(--gold-bright); border-radius: 99px; padding: 6px 11px; font-size: 11.5px; font-weight: 700; cursor: pointer; white-space: nowrap; }
  .chat-input-bar { padding: 10px 12px calc(10px + var(--safe-bottom)); background: #0d0a16; border-top: 1px solid var(--border-subtle); display: flex; gap: 8px; align-items: center; }
  .chat-input-bar input { flex: 1; background: var(--bg-elevated); border: 1px solid var(--border-subtle); border-radius: 12px; padding: 10px 12px; color: #fff; font-family: inherit; font-size: 13px; outline: none; }
  .chat-send-btn { width: 40px; height: 40px; border-radius: 12px; border: none; background: linear-gradient(135deg, #d97706, #b45309); color: #fff; font-size: 16px; display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; }

  .race-banner-img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 14px; border: 1px solid var(--border-rune); margin-bottom: 12px; }
  .rune-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin: 12px 0 14px; }
  .rune-card { background: var(--bg-elevated); border: 1px solid var(--border-subtle); border-radius: 14px; padding: 12px; text-align: center; transition: all 0.25s ease; }
  .rune-card.collected { border-color: var(--gold); background: linear-gradient(155deg, rgba(229, 184, 92, 0.18), rgba(28, 24, 42, 0.96)); }
  .rune-name { font-family: 'Cinzel', serif; font-size: 12.5px; font-weight: 800; color: #fff; }
  .rune-status { font-size: 11px; color: var(--text-muted); margin-top: 3px; }
  .rune-card.collected .rune-status { color: var(--gold-bright); font-weight: 700; }
  .altar-log { background: rgba(9, 8, 14, 0.7); border: 1px solid var(--border-subtle); border-radius: 12px; padding: 10px 12px; text-align: center; font-size: 12.5px; color: var(--gold-bright); margin-bottom: 12px; min-height: 40px; display: flex; align-items: center; justify-content: center; }

  .mission-item { background: var(--bg-elevated); border: 1px solid var(--border-subtle); border-radius: 13px; padding: 12px; margin-bottom: 10px; display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .mission-item strong { display: block; font-size: 13px; color: #fff; margin-bottom: 2px; }
  .mission-item span { font-size: 11.5px; color: var(--text-muted); }
  .mission-reward { background: rgba(229, 184, 92, 0.16); border: 1px solid var(--border-rune); color: var(--gold-bright); font-size: 11px; font-weight: 800; padding: 6px 10px; border-radius: 9px; white-space: nowrap; }

  .toast-top-right {
    position: fixed; top: calc(14px + var(--safe-top)); right: max(12px, calc(50% - 208px)); max-width: 295px;
    background: linear-gradient(135deg, rgba(16, 26, 22, 0.97), rgba(13, 18, 28, 0.97));
    border: 1.5px solid rgba(34, 197, 94, 0.65); border-radius: 14px; padding: 11px 14px;
    display: flex; align-items: center; gap: 10px; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.75);
    z-index: 3500; transform: translateX(130%); opacity: 0;
    transition: transform 0.35s var(--ease-smooth), opacity 0.28s ease; pointer-events: none;
  }
  .toast-top-right.show { transform: translateX(0); opacity: 1; pointer-events: auto; }
  .toast-icon { width: 32px; height: 32px; border-radius: 50%; background: rgba(34, 197, 94, 0.18); border: 1px solid rgba(34, 197, 94, 0.6); color: #4ade80; display: flex; align-items: center; justify-content: center; font-size: 16px; flex-shrink: 0; }
  .toast-text strong { display: block; font-size: 12.5px; color: #4ade80; margin-bottom: 2px; }
  .toast-text span { display: block; font-size: 11.5px; color: #f3effa; line-height: 1.3; }

  .confirm-overlay { position: fixed; inset: 0; background: rgba(4, 3, 8, 0.85); backdrop-filter: blur(6px); z-index: 3000; display: none; align-items: center; justify-content: center; padding: 20px; }
  .confirm-overlay.open { display: flex; }
  .confirm-card { width: 100%; max-width: 340px; background: linear-gradient(180deg, #1b162d 0%, #110e1c 100%); border: 1.5px solid var(--border-rune); border-radius: 20px; padding: 20px 18px; text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,0.9); }
  .confirm-card h4 { font-family: 'Cinzel', serif; font-size: 17px; color: var(--gold-bright); margin-bottom: 8px; }
  .confirm-card p { font-size: 12.5px; color: #d6cee8; line-height: 1.45; margin-bottom: 16px; }
  .confirm-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }

  .hero-slider-wrap { position: relative; margin: 6px 14px 0; }
  .hero-track { display: flex; overflow-x: auto; scroll-snap-type: x mandatory; -webkit-overflow-scrolling: touch; scrollbar-width: none; border-radius: 18px; }
  .hero-track::-webkit-scrollbar { display: none; }
  .hero-track .hero-card { flex: 0 0 100%; width: 100%; scroll-snap-align: start; }
  .hero-arrow {
    position: absolute; top: 34%; transform: translateY(-50%); width: 34px; height: 34px; border-radius: 50%;
    background: rgba(9, 8, 16, 0.78); backdrop-filter: blur(6px); border: 1px solid var(--border-rune);
    color: var(--gold-bright); font-size: 18px; font-weight: 800; display: flex; align-items: center; justify-content: center;
    cursor: pointer; z-index: 10; transition: transform 0.15s ease, background 0.15s ease;
  }
  .hero-arrow:active { transform: translateY(-50%) scale(0.9); }
  .hero-arrow.prev { left: 10px; }
  .hero-arrow.next { right: 10px; }
  .hero-dots { display: flex; justify-content: center; gap: 6px; margin-top: 8px; }
  .hero-dot { width: 7px; height: 7px; border-radius: 99px; background: rgba(155, 114, 242, 0.3); transition: all 0.25s ease; }
  .hero-dot.active { width: 20px; background: var(--gold); }

  .top-right-group { display: flex; align-items: center; gap: 7px; flex-shrink: 0; }
  .online-pill {
    display: inline-flex; align-items: center; gap: 5px; background: rgba(34, 197, 94, 0.12);
    border: 1px solid rgba(34, 197, 94, 0.4); border-radius: 99px; padding: 4px 8px;
    font-size: 11px; font-weight: 800; color: #4ade80; white-space: nowrap;
  }
  .online-dot {
    width: 6px; height: 6px; border-radius: 50%; background: #22c55e;
    box-shadow: 0 0 8px #22c55e; animation: pulseOnline 1.8s infinite;
  }
  @keyframes pulseOnline { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.45; transform: scale(0.8); } }
  .auth-top-btns { display: flex; align-items: center; gap: 6px; }
  .btn-login-mini { background: var(--bg-elevated); border: 1px solid var(--border-rune); color: var(--gold-bright); font-size: 11.5px; font-weight: 700; padding: 7px 10px; border-radius: 9px; cursor: pointer; }
  .btn-reg-mini { background: linear-gradient(135deg, #d97706, #b45309); border: none; color: #fff; font-size: 11.5px; font-weight: 800; padding: 7px 10px; border-radius: 9px; cursor: pointer; box-shadow: 0 0 12px rgba(217, 119, 6, 0.35); }

  .rune-shard-img {
    width: 68px; height: 68px; border-radius: 14px; object-fit: cover; margin: 0 auto 6px; display: block;
    border: 1.5px solid var(--border-subtle); background: #090710; filter: grayscale(85%) opacity(0.55); transition: all 0.28s ease;
  }
  .rune-card.collected .rune-shard-img { filter: none; border-color: var(--gold-bright); box-shadow: 0 0 18px rgba(229, 184, 92, 0.32); }
  .rune-qty-badge { position: absolute; top: 7px; right: 7px; background: rgba(11, 9, 18, 0.9); border: 1px solid var(--border-rune); color: var(--gold-bright); font-size: 10px; font-weight: 800; padding: 2px 6px; border-radius: 99px; }
  .rarity-tag { display: inline-block; font-size: 9.5px; font-weight: 800; text-transform: uppercase; padding: 2px 7px; border-radius: 99px; margin-bottom: 4px; }
  .rar-common { background: rgba(249, 115, 22, 0.18); color: #fb923c; border: 1px solid rgba(249, 115, 22, 0.45); }
  .rar-rare { background: rgba(139, 92, 246, 0.2); color: #c4b5fd; border: 1px solid rgba(139, 92, 246, 0.5); }
  .rar-epic { background: rgba(225, 29, 72, 0.2); color: #fda4af; border: 1px solid rgba(225, 29, 72, 0.5); }
  .rar-legendary { background: rgba(234, 179, 8, 0.22); color: #fde047; border: 1px solid rgba(234, 179, 8, 0.65); }

  .craft-reveal-overlay { position: fixed; inset: 0; background: rgba(4, 3, 9, 0.88); backdrop-filter: blur(8px); z-index: 3200; display: none; align-items: center; justify-content: center; padding: 20px; }
  .craft-reveal-overlay.open { display: flex; }
  .craft-reveal-card { width: 100%; max-width: 320px; background: radial-gradient(circle at 50% 20%, #261645 0%, #100c1b 75%); border: 1.5px solid var(--gold); border-radius: 22px; padding: 22px 18px; text-align: center; box-shadow: 0 0 45px rgba(139, 92, 246, 0.45); animation: popReveal 0.34s var(--ease-smooth); }
  @keyframes popReveal { from { opacity: 0; transform: scale(0.84); } to { opacity: 1; transform: scale(1); } }
  .craft-reveal-img { width: 124px; height: 124px; border-radius: 20px; object-fit: cover; margin: 8px auto 12px; border: 2px solid var(--gold-bright); box-shadow: 0 0 28px rgba(229, 184, 92, 0.45); }

  .btn-cancel-bonus { background: rgba(225, 29, 72, 0.14); border: 1px solid rgba(225, 29, 72, 0.45); color: #fda4af; border-radius: 9px; padding: 7px 12px; font-size: 11.5px; font-weight: 700; cursor: pointer; flex-shrink: 0; }
  .btn-cancel-bonus:active { transform: scale(0.95); }

  .forge-chamber {
    position: relative; border-radius: 16px; padding: 16px 14px; margin-bottom: 12px;
    background: radial-gradient(circle at 50% 85%, rgba(234, 88, 12, 0.32) 0%, rgba(124, 58, 237, 0.22) 48%, #0e0a19 100%);
    border: 1.5px solid rgba(229, 184, 92, 0.45); text-align: center; overflow: hidden;
    box-shadow: inset 0 -18px 34px rgba(234, 88, 12, 0.25), 0 8px 24px rgba(0, 0, 0, 0.65);
  }
  .forge-anvil-orb {
    width: 74px; height: 74px; margin: 0 auto 8px; border-radius: 50%;
    background: radial-gradient(circle at 35% 30%, #fde047 0%, #ea580c 52%, #4c1d95 100%);
    border: 2px solid #ffd982; box-shadow: 0 0 28px rgba(234, 88, 12, 0.65), 0 0 14px rgba(139, 92, 246, 0.6);
    display: flex; align-items: center; justify-content: center; font-size: 32px; animation: forgePulse 2.2s ease-in-out infinite;
  }
  .forge-anvil-orb.striking { animation: forgeStrike 0.45s ease; }
  @keyframes forgePulse { 0%, 100% { transform: scale(1); box-shadow: 0 0 24px rgba(234, 88, 12, 0.6); } 50% { transform: scale(1.06); box-shadow: 0 0 38px rgba(250, 204, 21, 0.85); } }
  @keyframes forgeStrike { 0% { transform: scale(1); } 40% { transform: scale(1.22) rotate(-8deg); box-shadow: 0 0 50px #fde047; } 100% { transform: scale(1); } }
  .forge-title { font-family: 'Cinzel', serif; font-size: 16px; font-weight: 900; color: #ffd982; margin-bottom: 4px; }
  .forge-sub { font-size: 11.5px; color: #dcd3ec; line-height: 1.4; }
  .cashback-action-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; position: relative; z-index: 2; margin-top: 6px; }
  .cashback-amt-pill { background: rgba(11, 9, 18, 0.85); border: 1px solid var(--border-rune); color: var(--gold-bright); font-size: 13px; font-weight: 800; padding: 8px 12px; border-radius: 10px; }

  .pc-sidenav { display: none; }
  .pc-hero-top-grid { display: none; }
  .top-profile-circle {
    width: 34px;
    height: 34px;
    border-radius: 50%;
    border: 1.5px solid var(--gold);
    background: linear-gradient(135deg, #2a184a, #151024);
    color: var(--gold-bright);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: transform 0.14s ease, border-color 0.14s ease;
  }
  .top-profile-circle:hover {
    transform: scale(1.06);
    border-color: var(--gold-bright);
  }

  /* ===== COMPLETE PC / DESKTOP ADAPTATION (>= 960px) FOR ALL TABS ===== */
  @media (min-width: 960px) {
    body {
      background: #07060c;
    }
    .app-shell {
      max-width: 100% !important;
      width: 100% !important;
      border: none !important;
      box-shadow: none !important;
      padding-top: 0 !important;
      padding-bottom: 108px !important;
    }
    .top-hotbar {
      position: sticky !important;
      top: 0 !important;
      left: 0 !important;
      transform: none !important;
      max-width: 100% !important;
      width: 100% !important;
      height: 62px !important;
      padding: 0 24px !important;
    }
    .bottom-hotbar {
      display: grid !important;
      max-width: 540px !important;
      bottom: 14px !important;
      border-radius: 18px !important;
      border: 1.5px solid var(--border-rune) !important;
      box-shadow: 0 14px 40px rgba(0, 0, 0, 0.85), 0 0 24px rgba(139, 92, 246, 0.18) !important;
      padding: 6px 10px !important;
    }
    .support-fab {
      right: 24px !important;
      left: auto !important;
      transform: none !important;
      bottom: 22px !important;
    }
    .support-fab:active {
      transform: scale(0.92) !important;
    }
    .toast-top-right {
      right: 24px !important;
    }

    /* Desktop shell wrapper without left sidebar */
    .pc-layout-body {
      display: block;
      min-height: calc(100vh - 62px);
    }
    .pc-sidenav {
      display: flex !important;
      flex-direction: column;
      gap: 4px;
      position: sticky;
      top: 62px;
      height: calc(100vh - 62px);
      overflow-y: auto;
      padding: 16px 14px;
      background: #0c0a14;
      border-right: 1px solid var(--border-subtle);
    }
    .pc-nav-lbl {
      font-size: 10px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.7px;
      color: var(--text-muted);
      padding: 10px 10px 4px;
    }
    .pc-nav-btn {
      width: 100%;
      background: transparent;
      border: 1px solid transparent;
      border-radius: 10px;
      padding: 10px 12px;
      color: #e4ddf2;
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
      transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
    }
    .pc-nav-btn:hover,
    .pc-nav-btn.active {
      background: var(--bg-elevated);
      border-color: var(--border-rune);
      color: var(--gold-bright);
    }

    .pc-views-host {
      width: 100%;
      max-width: 1240px;
      margin: 0 auto;
      padding: 20px 28px 44px;
      min-width: 0;
    }

    .pc-main-col {
      display: flex;
      flex-direction: column;
      gap: 18px;
      min-width: 0;
    }
    .pc-main-col .hero-slider-wrap,
    .pc-main-col .promo-strip,
    .pc-main-col .cat-chips {
      display: none !important;
    }
    .pc-hero-top-grid {
      display: grid !important;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px;
    }
    .pc-top-banner {
      position: relative;
      border-radius: 16px;
      overflow: hidden;
      height: 170px;
      border: 1px solid var(--border-rune);
      background: #120e1e;
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      padding: 16px;
      cursor: pointer;
    }
    .pc-top-banner img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      opacity: 0.36;
      z-index: 0;
    }
    .pc-top-banner::after {
      content: "";
      position: absolute;
      inset: 0;
      background: linear-gradient(180deg, rgba(10, 8, 18, 0.2) 0%, rgba(10, 8, 18, 0.94) 100%);
      z-index: 1;
    }
    .pc-top-banner-inner { position: relative; z-index: 2; }
    .pc-top-banner-inner strong {
      display: block;
      font-family: 'Cinzel', serif;
      font-size: 15px;
      color: var(--gold-bright);
      margin-bottom: 4px;
    }
    .pc-top-banner-inner span { display: block; font-size: 12px; color: #e4ddf2; }

    .pc-main-col .section-box {
      margin: 0 !important;
      padding: 16px 0 18px !important;
    }
    .pc-main-col #games-sec .game-card,
    .pc-main-col #slots-sec .game-card {
      flex: 0 0 205px !important;
      aspect-ratio: 3 / 4 !important;
      height: 265px !important;
    }
    .pc-main-col .dual-section { margin: 0 !important; }
    .pc-main-col .dual-section .swipe-row {
      display: grid !important;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 14px;
      padding: 0 !important;
      overflow: visible !important;
    }
    .pc-main-col .dual-card {
      flex: unset !important;
      width: 100% !important;
      min-height: 160px !important;
    }
    .pc-main-col .tourn-card { flex: 0 0 380px !important; }
    .pc-main-col .win-card { flex: 0 0 240px !important; }
    .pc-main-col .footer-area { margin: 8px 0 0 !important; }
    .partners-card {
      max-width: 540px !important;
      min-height: 176px !important;
      margin-top: 16px !important;
    }
    .partners-card img.strip-bg {
      object-fit: cover !important;
      object-position: right 18% !important;
    }


    /* ===== PC OPTIMIZATION: BONUSES TAB ===== */
    #view-bonuses.page-view.active {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 18px;
      align-items: stretch;
    }
    #view-bonuses .bonus-hero-box {
      grid-column: 1 / -1;
      margin: 0 !important;
      display: grid;
      grid-template-columns: 1.05fr 1.15fr;
      align-items: stretch;
    }
    #view-bonuses .bonus-hero-art {
      aspect-ratio: auto;
      min-height: 280px;
    }
    #view-bonuses .bonus-hero-art::after {
      background: linear-gradient(90deg, transparent 55%, #161126 100%);
    }
    #view-bonuses .bonus-hero-body {
      padding: 22px 24px;
      display: flex;
      flex-direction: column;
      justify-content: center;
    }
    #view-bonuses .personal-empty-box {
      grid-column: 1 / -1;
      margin: 0 !important;
    }
    #view-bonuses .feature-banner {
      margin: 0 !important;
      min-height: 196px;
    }
    #view-bonuses .section-box {
      grid-column: 1 / -1;
      margin: 0 !important;
    }
    #view-bonuses #dailyBonusesRow {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
      overflow: visible;
    }
    #view-bonuses .daily-card {
      flex: unset;
      width: 100%;
    }
    #view-bonuses .altar-banner {
      grid-column: 1 / -1;
      margin: 0 !important;
      display: grid;
      grid-template-columns: 1fr 1.25fr;
    }
    #view-bonuses .altar-banner-art {
      aspect-ratio: auto;
      min-height: 230px;
    }
    #view-bonuses .terms-card,
    #view-bonuses .faq-box {
      grid-column: 1 / -1;
      margin: 0 !important;
    }

    /* ===== PC OPTIMIZATION: TOURNAMENTS TAB ===== */
    #view-tournaments .tourn-segment-wrap,
    #view-tournaments .tourn-create-card {
      margin-left: 0 !important;
      margin-right: 0 !important;
    }
    #view-tournaments .tourn-create-grid {
      grid-template-columns: 1.4fr 1fr 0.8fr 0.8fr auto;
      align-items: end;
    }
    #tournamentsListContainer {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 18px;
      align-items: stretch;
    }
    #tournamentsListContainer .tourn-full-card {
      margin: 0 !important;
    }

    /* ===== PC OPTIMIZATION: PROFILE TAB ===== */
    #view-profile .prof-header-card {
      margin: 0 !important;
      padding: 20px 24px;
    }
    #view-profile .prof-subtabs {
      padding: 14px 4px 6px;
      gap: 10px;
    }
    #view-profile .prof-subview {
      padding: 18px 0 0;
    }
    #view-profile #pview-account.prof-subview.active {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 18px;
      align-items: start;
    }
    #view-profile #pview-account .prof-card {
      margin-bottom: 0;
    }
    #view-profile #pview-account .prof-card:last-child {
      grid-column: 1 / -1;
    }

    /* Centered desktop modals */
    .modal-backdrop, .chat-backdrop {
      align-items: center;
      padding: 24px;
    }
    .modal-sheet {
      max-width: 540px;
      border-radius: 22px;
      border: 1.5px solid var(--border-rune);
      transform: scale(0.96);
    }
    .modal-backdrop.open .modal-sheet {
      transform: scale(1);
    }
    .chat-window {
      max-width: 480px;
      border-radius: 22px;
      border: 1.5px solid var(--border-rune);
      transform: scale(0.96);
    }
    .chat-backdrop.open .chat-window {
      transform: scale(1);
    }
  }

  .auth-banner-card {
    position: relative;
    border-radius: 14px;
    overflow: hidden;
    border: 1.5px solid var(--gold);
    background: linear-gradient(135deg, #2b1448 0%, #150d26 65%, #0c0814 100%);
    padding: 14px;
    margin-bottom: 12px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55), 0 0 18px rgba(139, 92, 246, 0.25);
  }
  .auth-banner-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 6px;
  }
  .auth-banner-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: rgba(255, 255, 255, 0.95);
    color: #151020;
    font-size: 10.5px;
    font-weight: 800;
    padding: 3px 9px;
    border-radius: 99px;
  }
  .auth-banner-pill::before {
    content: "";
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #d97706;
  }
  .auth-banner-title {
    font-family: 'Cinzel', serif;
    font-size: 17px;
    font-weight: 900;
    color: var(--gold-bright);
    line-height: 1.25;
    margin-bottom: 4px;
  }
  .auth-banner-sub {
    font-size: 12px;
    color: #dfd6f0;
    line-height: 1.35;
  }
  .auth-switch-link {
    margin-top: 12px;
    text-align: center;
    font-size: 12px;
    color: var(--text-muted);
  }
  .auth-switch-link button {
    background: none;
    border: none;
    color: var(--gold-bright);
    font-weight: 700;
    text-decoration: underline;
    cursor: pointer;
    font-family: inherit;
    font-size: 12px;
  }

  /* ===== NOTIFICATIONS BELL ===== */
  .notif-bell-btn {
    position: relative;
    width: 34px;
    height: 34px;
    border-radius: 10px;
    background: var(--bg-elevated);
    border: 1px solid var(--border-subtle);
    color: var(--gold-bright);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: border-color 0.16s ease, transform 0.14s ease;
  }
  .notif-bell-btn:hover { border-color: var(--gold); }
  .notif-bell-btn:active { transform: scale(0.92); }
  .notif-item {
    background: var(--bg-elevated);
    border: 1px solid var(--border-subtle);
    border-radius: 13px;
    padding: 11px 13px;
    margin-bottom: 9px;
  }
  .notif-item.unread {
    border-color: var(--gold);
    background: linear-gradient(135deg, rgba(229, 184, 92, 0.14), rgba(28, 24, 42, 0.96));
  }
  .notif-item-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 4px;
  }
  .notif-item-head strong { font-size: 13px; color: var(--gold-bright); }
  .notif-item-head span { font-size: 10.5px; color: var(--text-muted); white-space: nowrap; }
  .notif-item p { font-size: 12px; color: #e6dff5; line-height: 1.4; }

  /* ===== DAILY BUFF CARD (ПРОРОЧЕСТВО ОРДЕНА) ===== */
  .daily-buff-card {
    margin: 14px 14px 0;
    border-radius: 16px;
    padding: 13px 15px;
    background: linear-gradient(135deg, rgba(139, 92, 246, 0.22) 0%, rgba(28, 20, 48, 0.96) 52%, rgba(217, 119, 6, 0.18) 100%);
    border: 1.5px solid rgba(229, 184, 92, 0.45);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.52);
  }
  .daily-buff-left { display: flex; align-items: center; gap: 11px; min-width: 0; }
  .daily-buff-orb {
    width: 40px; height: 40px; border-radius: 12px; flex-shrink: 0;
    background: radial-gradient(circle at 30% 30%, #ffd982, #d97706 60%, #4c1d95 100%);
    border: 1.5px solid #fff1cf;
    display: flex; align-items: center; justify-content: center;
    font-size: 19px; box-shadow: 0 0 18px rgba(229, 184, 92, 0.45);
  }
  .daily-buff-text { min-width: 0; }
  .daily-buff-eyebrow {
    font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.7px;
    color: var(--gold-bright); display: block; margin-bottom: 2px;
  }
  .daily-buff-text strong {
    display: block; font-family: 'Cinzel', serif; font-size: 14px; font-weight: 900; color: #fff; line-height: 1.2;
  }
  .daily-buff-text p {
    font-size: 11.5px; color: #dfd6f0; line-height: 1.35; margin-top: 2px;
  }
  .daily-buff-pill {
    flex-shrink: 0;
    background: linear-gradient(135deg, #fde047, #d97706);
    color: #160d02; font-size: 11px; font-weight: 900;
    padding: 5px 10px; border-radius: 99px; white-space: nowrap;
    box-shadow: 0 2px 12px rgba(234, 179, 8, 0.35);
  }
  @media (min-width: 960px) {
    .pc-main-col .daily-buff-card { margin: 0 !important; }
  }


  .game-maint-overlay {
    position: absolute;
    inset: 0;
    z-index: 4;
    background: rgba(9, 8, 14, 0.72);
    backdrop-filter: blur(2px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 8px;
    pointer-events: none;
  }
  .game-maint-badge {
    background: linear-gradient(135deg, rgba(245, 158, 11, 0.94), rgba(180, 83, 9, 0.96));
    color: #140c02;
    font-size: 10px;
    font-weight: 900;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    padding: 5px 9px;
    border-radius: 99px;
    border: 1px solid rgba(255, 232, 175, 0.85);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.75);
    text-align: center;
    line-height: 1.2;
  }

  /* ===== HOT BADGE ON GAME CARDS ===== */
  .game-hot-badge {
    position: absolute;
    bottom: 8px;
    right: 8px;
    z-index: 3;
    background: linear-gradient(135deg, #f97316 0%, #e11d48 100%);
    color: #fff;
    font-size: 9.5px;
    font-weight: 900;
    letter-spacing: 0.7px;
    text-transform: uppercase;
    padding: 3px 8px;
    border-radius: 99px;
    border: 1px solid rgba(255, 224, 150, 0.65);
    box-shadow: 0 3px 12px rgba(225, 29, 72, 0.65);
    pointer-events: none;
  }

  /* ===== LIVE WINS SWITCHER ===== */
  .wins-filter-tabs {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .wins-tab-btn {
    background: var(--bg-elevated);
    border: 1px solid var(--border-subtle);
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 800;
    padding: 5px 11px;
    border-radius: 8px;
    cursor: pointer;
    transition: all 0.16s ease;
  }
  .wins-tab-btn.active {
    background: linear-gradient(135deg, rgba(229, 184, 92, 0.22), rgba(139, 92, 246, 0.22));
    border-color: var(--gold);
    color: var(--gold-bright);
  }

  /* ===== 7-DAY ADVENT CALENDAR MODAL (RUNE TILES) ===== */
  .advent-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 10px;
    margin: 12px 0 14px;
  }
  .advent-day-card {
    position: relative;
    overflow: hidden;
    border-radius: 15px;
    padding: 12px 10px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    background: linear-gradient(155deg, rgba(139, 92, 246, 0.22), rgba(20, 15, 34, 0.96));
    border: 1.5px solid rgba(167, 139, 250, 0.42);
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.55);
  }
  .advent-day-card.day7 {
    grid-column: 1 / -1;
    background: linear-gradient(135deg, rgba(234, 179, 8, 0.28), rgba(147, 51, 234, 0.28), rgba(18, 12, 30, 0.96));
    border-color: rgba(253, 224, 71, 0.72);
    box-shadow: 0 0 24px rgba(234, 179, 8, 0.24);
  }
  .advent-day-card.done {
    border-color: rgba(74, 222, 128, 0.75);
    background: linear-gradient(155deg, rgba(21, 128, 61, 0.34), rgba(13, 28, 22, 0.96));
  }
  .advent-day-card.today {
    border-color: var(--gold-bright);
    box-shadow: 0 0 22px rgba(229, 184, 92, 0.45);
    background: linear-gradient(155deg, rgba(217, 119, 6, 0.34), rgba(88, 28, 135, 0.28), rgba(16, 12, 28, 0.96));
  }
  .advent-rune-thumb {
    width: 48px; height: 48px; border-radius: 12px; object-fit: cover;
    border: 1.5px solid var(--gold-bright);
    box-shadow: 0 0 14px rgba(229, 184, 92, 0.35);
    background: #0b0814;
  }
  .advent-day-num {
    font-size: 10.5px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.5px; color: var(--gold-bright);
  }
  .advent-day-val { font-size: 12.5px; font-weight: 800; color: #fff; }
  .advent-day-st { font-size: 10.5px; font-weight: 800; color: #c4b5fd; }
  .advent-day-card.done .advent-day-st { color: #4ade80; }
  .advent-day-card.today .advent-day-st { color: #fde047; }

  /* ===== MISSION PROGRESS BARS ===== */
  .mission-card-v2 {
    background: var(--bg-elevated);
    border: 1px solid var(--border-subtle);
    border-radius: 14px;
    padding: 12px 13px;
    margin-bottom: 10px;
  }
  .mission-card-v2.ready {
    border-color: var(--gold);
    background: linear-gradient(145deg, rgba(229, 184, 92, 0.14), rgba(28, 24, 42, 0.96));
  }
  .mission-top-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 8px;
  }
  .mission-top-row strong { display: block; font-size: 13px; color: #fff; margin-bottom: 2px; }
  .mission-top-row span { font-size: 11.5px; color: var(--text-muted); }
  .mission-prog-track {
    width: 100%;
    height: 7px;
    border-radius: 99px;
    background: #0d0a16;
    overflow: hidden;
    margin-bottom: 6px;
  }
  .mission-prog-fill {
    height: 100%;
    border-radius: 99px;
    background: linear-gradient(90deg, #d97706, #fde047);
    transition: width 0.35s var(--ease-smooth);
  }
  .mission-foot-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
    color: var(--text-muted);
  }
  .mission-claim-btn {
    background: linear-gradient(135deg, #d97706, #b45309);
    border: 1px solid rgba(255, 224, 150, 0.55);
    color: #fff;
    font-size: 11.5px;
    font-weight: 800;
    padding: 6px 12px;
    border-radius: 9px;
    cursor: pointer;
    box-shadow: 0 0 14px rgba(217, 119, 6, 0.45);
  }
  .mission-claim-btn:active { transform: scale(0.95); }


  .transmute-box {
    margin-top: 12px;
    background: rgba(11, 9, 18, 0.78);
    border: 1px solid var(--border-subtle);
    border-radius: 14px;
    padding: 11px 12px;
  }
  .transmute-head {
    font-family: 'Cinzel', serif;
    font-size: 13px;
    font-weight: 900;
    color: var(--gold-bright);
    margin-bottom: 4px;
  }
  .transmute-sub {
    font-size: 11px;
    color: var(--text-muted);
    margin-bottom: 9px;
    line-height: 1.35;
  }
  .transmute-list {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .transmute-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    background: var(--bg-elevated);
    border: 1px solid var(--border-subtle);
    border-radius: 10px;
    padding: 8px 10px;
    font-size: 11.5px;
  }
  .transmute-row.can {
    border-color: var(--gold);
    background: linear-gradient(135deg, rgba(229, 184, 92, 0.12), rgba(28, 24, 42, 0.96));
  }
  .transmute-row span { color: #e6dff5; font-weight: 600; }
  .transmute-btn {
    flex-shrink: 0;
    background: linear-gradient(135deg, #b45309, #d97706);
    border: 1px solid rgba(255, 224, 150, 0.45);
    color: #fff;
    font-size: 11px;
    font-weight: 800;
    padding: 6px 10px;
    border-radius: 8px;
    cursor: pointer;
  }
  .transmute-btn:disabled {
    background: #231e33;
    border-color: var(--border-subtle);
    color: var(--text-muted);
    cursor: not-allowed;
  }
  .win-mult-badge {
    display: inline-block;
    background: rgba(139, 92, 246, 0.25);
    border: 1px solid rgba(167, 139, 250, 0.6);
    color: #e9d5ff;
    font-weight: 800;
    font-size: 11px;
    padding: 2px 7px;
    border-radius: 99px;
    margin-right: 4px;
  }


  .live-pill-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: rgba(239, 68, 68, 0.16);
    border: 1px solid rgba(248, 113, 113, 0.5);
    color: #fca5a5;
    font-size: 10.5px;
    font-weight: 800;
    padding: 3px 9px;
    border-radius: 99px;
    letter-spacing: 0.6px;
  }
  .live-pill-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #ef4444;
    box-shadow: 0 0 8px #ef4444;
  }
  .live-games-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    padding: 0 14px;
  }
  @media (min-width: 960px) {
    .live-games-grid {
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 14px;
    }
  }
  .live-game-stub-card {
    background: linear-gradient(155deg, rgba(139, 92, 246, 0.18), rgba(18, 14, 28, 0.96));
    border: 1px solid var(--border-rune);
    border-radius: 14px;
    padding: 14px 12px;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 6px;
  }
  .live-crystal-ico {
    font-size: 26px;
    line-height: 1.1;
    filter: drop-shadow(0 0 10px rgba(167, 139, 250, 0.65));
  }
  .live-stub-title {
    font-family: 'Cinzel', serif;
    font-size: 13px;
    font-weight: 900;
    color: var(--gold-bright);
  }
  .live-stub-sub {
    font-size: 11px;
    color: var(--text-muted);
  }


  .live-wins-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 10px;
  }
  .live-title-row {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1 1 auto;
  }
  @media (max-width: 640px) {
    #wins-sec {
      position: relative;
      z-index: 2;
      clear: both;
      margin-top: 12px !important;
      margin-bottom: 18px !important;
      overflow: hidden;
    }
    #wins-sec .live-wins-header {
      flex-direction: column;
      align-items: flex-start;
      gap: 8px;
    }
    #wins-sec .wins-filter-tabs {
      width: 100%;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    #wins-sec .swipe-row,
    #liveHighWinsRow {
      gap: 10px;
      padding: 4px 12px 6px;
    }
    #wins-sec .win-card,
    #liveHighWinsRow .win-card {
      flex: 0 0 215px;
      min-width: 215px;
      max-width: 245px;
    }
    #wins-sec .section-title {
      font-size: 16px;
      white-space: normal;
      line-height: 1.25;
    }
  }

  /* ===== ENHANCED ALTAR OF RUNES ===== */
  .forge-chamber-v2 {
    position: relative;
    border-radius: 20px;
    padding: 20px 16px 18px;
    margin-bottom: 14px;
    background:
      radial-gradient(circle at 50% 28%, rgba(250, 204, 21, 0.24) 0%, rgba(139, 92, 246, 0.22) 45%, rgba(12, 8, 22, 0.98) 100%);
    border: 1.5px solid rgba(253, 224, 71, 0.55);
    text-align: center;
    overflow: hidden;
    box-shadow: inset 0 0 38px rgba(139, 92, 246, 0.25), 0 12px 32px rgba(0, 0, 0, 0.72);
  }
  .forge-ring-bg {
    position: absolute;
    top: 50%; left: 50%;
    width: 210px; height: 210px;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    border: 1px dashed rgba(253, 224, 71, 0.28);
    box-shadow: 0 0 40px rgba(217, 119, 6, 0.22);
    animation: altarSpinSlow 18s linear infinite;
    pointer-events: none;
  }
  .forge-ring-bg::after {
    content: "";
    position: absolute;
    inset: 18px;
    border-radius: 50%;
    border: 1px solid rgba(167, 139, 250, 0.28);
  }
  @keyframes altarSpinSlow {
    from { transform: translate(-50%, -50%) rotate(0deg); }
    to { transform: translate(-50%, -50%) rotate(360deg); }
  }
  .altar-progress-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-top: 10px;
    padding: 5px 12px;
    border-radius: 99px;
    background: rgba(9, 7, 16, 0.85);
    border: 1px solid rgba(229, 184, 92, 0.5);
    font-size: 11.5px;
    font-weight: 800;
    color: var(--gold-bright);
    position: relative;
    z-index: 2;
  }
  .altar-prog-dots {
    display: inline-flex;
    gap: 4px;
  }
  .altar-prog-dot {
    width: 8px; height: 8px; border-radius: 50%;
    background: rgba(255, 255, 255, 0.16);
    border: 1px solid rgba(229, 184, 92, 0.35);
  }
  .altar-prog-dot.lit {
    background: #fde047;
    box-shadow: 0 0 8px #f59e0b;
  }
  .rune-card-v2 {
    position: relative;
    background: linear-gradient(160deg, rgba(28, 22, 46, 0.94) 0%, rgba(14, 11, 24, 0.98) 100%);
    border: 1px solid var(--border-subtle);
    border-radius: 16px;
    padding: 13px 10px;
    text-align: center;
    transition: transform 0.2s ease, border-color 0.25s ease, box-shadow 0.25s ease;
    overflow: hidden;
  }
  .rune-card-v2.collected {
    border-color: rgba(253, 224, 71, 0.72);
    background: linear-gradient(155deg, rgba(229, 184, 92, 0.2) 0%, rgba(88, 28, 135, 0.22) 52%, rgba(16, 12, 28, 0.98) 100%);
    box-shadow: 0 0 22px rgba(229, 184, 92, 0.2), inset 0 0 18px rgba(139, 92, 246, 0.16);
  }
  .rune-card-v2.collected .rune-shard-img {
    filter: none;
    border-color: #fde047;
    box-shadow: 0 0 20px rgba(250, 204, 21, 0.42);
  }
  .rune-card-v2.collected .rune-status { color: var(--gold-bright); font-weight: 700; }


  /* ===== DEPOSIT BONUS HORIZONTAL SWIPE ===== */
  .dep-bonus-swipe {
    display: flex;
    gap: 10px;
    overflow-x: auto;
    scroll-snap-type: x mandatory;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    padding: 2px 2px 6px;
    margin-bottom: 10px;
  }
  .dep-bonus-swipe::-webkit-scrollbar { display: none; }
  .dep-bonus-swipe .dep-bonus-banner {
    flex: 0 0 86%;
    scroll-snap-align: start;
    margin-bottom: 0;
  }
  .dep-swipe-hint {
    font-size: 11px;
    color: var(--gold-bright);
    opacity: 0.85;
    font-weight: 700;
  }
  .dep-rand-note {
    font-size: 11px;
    color: #c4b5fd;
    text-align: center;
    margin-top: 6px;
    line-height: 1.35;
  }
  .dep-rand-btn {
    background: rgba(139, 92, 246, 0.22);
    border: 1px solid rgba(167, 139, 250, 0.5);
    color: #e9d5ff;
    border-radius: 8px;
    padding: 4px 8px;
    font-size: 11px;
    font-weight: 800;
    cursor: pointer;
    margin-left: 6px;
  }

  /* ===== NEW BADGE ON TOWER (ЛЕСЕНКА) CARD ===== */
  .game-new-badge {
    position: absolute;
    top: 7px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 4;
    background: linear-gradient(135deg, #10b981 0%, #059669 55%, #34d399 100%);
    color: #031f14;
    font-size: 9.5px;
    font-weight: 900;
    letter-spacing: 0.9px;
    text-transform: uppercase;
    padding: 2.5px 10px;
    border-radius: 99px;
    border: 1px solid rgba(209, 250, 229, 0.85);
    box-shadow: 0 3px 14px rgba(16, 185, 129, 0.72);
    pointer-events: none;
  }
  .game-card.tower-card .game-card-top {
    padding-top: 8px;
  }


  /* ===== CURRENCY SWITCHER ON BALANCE ===== */
  .wallet-pill { position: relative; }
  .balance-val { cursor: pointer; user-select: none; }
  .balance-coin-ico { cursor: pointer; transition: transform 0.16s ease; }
  .balance-coin-ico:active { transform: scale(0.9); }
  .curr-dropdown {
    position: absolute;
    top: calc(100% + 7px);
    left: 0;
    min-width: 158px;
    background: linear-gradient(180deg, #1e1833 0%, #110d1e 100%);
    border: 1.5px solid var(--border-rune);
    border-radius: 13px;
    padding: 6px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.85);
    z-index: 1200;
    display: none;
    flex-direction: column;
    gap: 4px;
  }
  .curr-dropdown.open { display: flex; }
  .curr-opt-btn {
    width: 100%;
    background: transparent;
    border: 1px solid transparent;
    border-radius: 9px;
    padding: 7px 9px;
    color: #efeaf8;
    font-family: inherit;
    font-size: 12px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: space-between;
    cursor: pointer;
    text-align: left;
  }
  .curr-opt-btn.active {
    background: rgba(229, 184, 92, 0.18);
    border-color: var(--gold);
    color: var(--gold-bright);
  }
  .curr-note {
    font-size: 9.5px;
    color: var(--text-muted);
    padding: 3px 6px 2px;
    line-height: 1.3;
  }

  /* ===== VISIBLE REFRESH BUTTON IN PROFILE BALANCE ===== */
  .prof-bal-refresh-btn {
    background: var(--bg-elevated);
    border: 1px solid var(--border-rune);
    color: var(--gold-bright) !important;
    -webkit-text-fill-color: var(--gold-bright) !important;
    font-size: 14px;
    font-weight: 800;
    width: 30px;
    height: 30px;
    border-radius: 9px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: transform 0.16s ease;
  }
  .prof-bal-refresh-btn:active { transform: scale(0.92) rotate(90deg); }

  /* ===== FOOTER REFERRAL ANTI-DUPE NOTICE ===== */
  .footer-ref-notice {
    margin-top: 14px;
    padding: 11px 13px;
    border-radius: 13px;
    background: rgba(245, 158, 11, 0.08);
    border: 1px solid rgba(245, 158, 11, 0.3);
    font-size: 11.5px;
    color: #fde68a;
    line-height: 1.45;
  }
  .footer-ref-notice strong { color: var(--gold-bright); }

  /* ===== INLINE CHAT TOPIC BUTTONS ===== */
  .chat-inline-topics {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 9px;
  }
  .chat-inline-btn {
    background: rgba(229, 184, 92, 0.14);
    border: 1px solid var(--border-rune);
    color: var(--gold-bright);
    border-radius: 99px;
    padding: 5px 10px;
    font-size: 11px;
    font-weight: 800;
    cursor: pointer;
    font-family: inherit;
    transition: transform 0.14s ease, background 0.15s ease;
  }
  .chat-inline-btn:active { transform: scale(0.94); }

  /* ===== PROFILE ACTIVE BONUS CARD WITH % WATERMARK & PROGRESS LINE ===== */
  .prof-bonus-hero-card {
    position: relative;
    border-radius: 18px;
    overflow: hidden;
    border: 1.5px solid var(--gold);
    background: #161028;
    padding: 16px;
    margin-bottom: 12px;
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.65);
  }
  .prof-bonus-hero-card img.pb-bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.34;
    z-index: 0;
  }
  .prof-bonus-hero-card::after {
    content: "%";
    position: absolute;
    right: 12px;
    top: -10px;
    font-family: 'Cinzel', serif;
    font-size: 98px;
    font-weight: 900;
    color: rgba(253, 224, 71, 0.14);
    pointer-events: none;
    z-index: 1;
    line-height: 1;
  }
  .prof-bonus-hero-card::before {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(125deg, rgba(14, 10, 26, 0.94) 0%, rgba(22, 14, 42, 0.8) 55%, rgba(14, 10, 26, 0.6) 100%);
    z-index: 1;
  }
  .pb-inner { position: relative; z-index: 2; }
  .pb-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 8px;
  }
  .pb-badge {
    display: inline-block;
    background: linear-gradient(135deg, #fde047, #d97706);
    color: #1a0f02;
    font-size: 10px;
    font-weight: 900;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    padding: 3px 9px;
    border-radius: 99px;
  }
  .pb-amount {
    font-family: 'Cinzel', serif;
    font-size: 22px;
    font-weight: 900;
    color: #fff;
    margin-bottom: 10px;
  }
  .pb-bar-row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 6px;
  }
  .pb-bar-track {
    flex: 1;
    height: 10px;
    border-radius: 99px;
    background: rgba(9, 7, 16, 0.85);
    border: 1px solid rgba(229, 184, 92, 0.35);
    overflow: hidden;
  }
  .pb-bar-fill {
    height: 100%;
    border-radius: 99px;
    background: linear-gradient(90deg, #f59e0b 0%, #fde047 60%, #4ade80 100%);
    transition: width 0.4s var(--ease-smooth);
  }
  .pb-bar-meta {
    display: flex;
    justify-content: space-between;
    font-size: 11.5px;
    color: #dfd6f0;
  }


  /* ===== NEW YEAR 2027 FULL THEME (BG + LOGO + FROST FRAMES ALL TABS) ===== */
  html, body {
    background: radial-gradient(circle at 50% 0%, #132145 0%, #070b17 55%, #040710 100%) !important;
    background-attachment: fixed !important;
  }
  .app-shell {
    background: radial-gradient(circle at 50% -6%, rgba(30, 58, 138, 0.34) 0%, rgba(11, 16, 33, 0.96) 44%, #060914 100%) !important;
    border-left-color: rgba(56, 189, 248, 0.25) !important;
    border-right-color: rgba(56, 189, 248, 0.25) !important;
  }

  .ny-snow-layer {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 999;
    overflow: hidden;
  }
  .ny-snowflake {
    position: absolute;
    top: -20px;
    color: rgba(186, 230, 253, 0.78);
    user-select: none;
    will-change: transform, opacity;
  }



  /* Верхний хотбар в точном тёмно-синем оттенке логотипа (без фиолетового) */
  .top-hotbar {
    background: linear-gradient(180deg, #07101f 0%, #091526 100%) !important;
    border-bottom: 1.5px solid rgba(56, 189, 248, 0.48) !important;
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.68), 0 1px 16px rgba(56, 189, 248, 0.2) !important;
  }

  /* Баланс в новогодней ледяной обводке (кнопка + остаётся в нашем золотом стиле) */
  .wallet-pill {
    background: linear-gradient(135deg, rgba(10, 26, 48, 0.96) 0%, rgba(7, 16, 32, 0.98) 100%) !important;
    border: 1.5px solid rgba(56, 189, 248, 0.65) !important;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.55), 0 0 14px rgba(56, 189, 248, 0.24), inset 0 0 12px rgba(186, 230, 253, 0.14) !important;
  }

  /* Аватарка в новогодней ледяной обводке */
  .top-profile-circle {
    border: 1.5px solid #38bdf8 !important;
    box-shadow: 0 0 12px rgba(56, 189, 248, 0.45), inset 0 0 8px rgba(186, 230, 253, 0.25) !important;
  }

  /* Карточки последних выигрышей с фоном нашего логотипа */
  .win-card {
    position: relative !important;
    overflow: hidden !important;
    background: #0a1426 !important;
  }
  .win-card::before {
    content: "";
    position: absolute;
    inset: 0;
    background: url('ny_logo.png?v=3') center/76% no-repeat, url('ny_logo.jpg') center/76% no-repeat;
    opacity: 0.22;
    pointer-events: none;
    z-index: 0;
  }
  .win-card::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(95deg, rgba(7, 14, 28, 0.88) 0%, rgba(9, 18, 36, 0.62) 100%);
    pointer-events: none;
    z-index: 0;
  }
  .win-card > * {
    position: relative;
    z-index: 1;
  }
  .bottom-hotbar {
    background: rgba(8, 13, 28, 0.96) !important;
    border-top: 1.5px solid rgba(56, 189, 248, 0.45) !important;
    box-shadow: 0 -6px 24px rgba(0, 0, 0, 0.65), 0 0 18px rgba(56, 189, 248, 0.16) !important;
  }

  /* Новогодние ледяные рамки для ВСЕХ блоков: Главная, Бонусы, Турниры, Профиль, Модалки */
  .section-box,
  .hero-card,
  .pc-top-banner,
  .promo-strip,
  .game-card,
  .dual-card,
  .tourn-card,
  .win-card,
  .partners-card,
  .bonus-hero-box,
  .personal-empty-box,
  .feature-banner,
  .daily-card,
  .altar-banner,
  .terms-card,
  .faq-box,
  .tourn-segment-wrap,
  .tourn-create-card,
  .tourn-full-card,
  .prof-header-card,
  .prof-card,
  .hist-row-card,
  .prof-bonus-hero-card,
  .modal-sheet,
  .chat-window {
    border: 1.5px solid rgba(56, 189, 248, 0.42) !important;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.62), 0 0 18px rgba(56, 189, 248, 0.14), inset 0 1px 0 rgba(224, 242, 254, 0.18) !important;
  }

  .chip-item,
  .balance-row-card,
  .faq-item,
  .tourn-meta-box,
  .tourn-lb-row,
  .stat-box,
  .live-game-stub-card {
    border-color: rgba(56, 189, 248, 0.32) !important;
  }

  .game-ny-badge {
    position: absolute;
    top: 7px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 4;
    background: linear-gradient(135deg, #0284c7 0%, #38bdf8 100%);
    color: #041322;
    font-size: 9px;
    font-weight: 900;
    letter-spacing: 0.8px;
    text-transform: uppercase;
    padding: 2px 8px;
    border-radius: 99px;
    border: 1px solid rgba(224, 242, 254, 0.85);
    box-shadow: 0 3px 12px rgba(56, 189, 248, 0.65);
    pointer-events: none;
  }


  /* ===== NEW YEAR REFINEMENTS V2 (CLEAN TRANSPARENT LOGO FIT) ===== */
  .top-hotbar {
    padding: var(--safe-top) 10px 0 8px !important;
    gap: 6px !important;
    background: linear-gradient(180deg, rgba(6, 13, 28, 0.22) 0%, rgba(6, 13, 28, 0.35) 100%), url('ny_hotbar_bg.jpg') center/cover no-repeat !important;
    border-bottom: 1.5px solid rgba(56, 189, 248, 0.52) !important;
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.68), 0 1px 16px rgba(56, 189, 248, 0.22) !important;
  }
  .top-left {
    display: flex;
    align-items: center;
    flex: 1 1 auto;
    min-width: 0;
    gap: 0 !important;
    margin: 0 !important;
    padding: 0 !important;
  }
  .top-right-group {
    gap: 5px !important;
    flex-shrink: 0;
  }
  .brand-logo {
    display: inline-flex;
    align-items: center;
    max-width: 100%;
    gap: 0 !important;
    margin: 0 !important;
    padding: 0 !important;
  }
  .brand-logo-ny-wrap {
    display: inline-flex;
    align-items: center;
    justify-content: flex-start;
    width: auto !important;
    max-width: 132px !important;
    height: 44px !important;
    padding: 0 !important;
    margin: 0 !important;
    border: none !important;
    border-radius: 0 !important;
    box-shadow: none !important;
    background: transparent !important;
    overflow: visible !important;
    flex-shrink: 1;
  }
  .brand-logo-ny-img {
    width: auto !important;
    max-width: 100% !important;
    height: 100% !important;
    object-fit: contain !important;
    object-position: left center !important;
    transform: none !important;
    display: block;
    filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.55)) !important;
  }
  @media (max-width: 375px) {
    .brand-logo-ny-wrap {
      max-width: 112px !important;
      height: 38px !important;
    }
    .top-right-group {
      gap: 4px !important;
    }
  }
  @media (min-width: 960px) {
    .top-hotbar {
      padding: 0 24px !important;
    }
    .brand-logo-ny-wrap {
      max-width: 175px !important;
      height: 50px !important;
    }
  }

  /* Колокольчик с фото */
  .notif-bell-btn {
    padding: 0 !important;
    overflow: visible !important;
    border: 1.5px solid rgba(56, 189, 248, 0.55) !important;
    box-shadow: 0 0 10px rgba(56, 189, 248, 0.28) !important;
    background: #081224 !important;
  }
  .notif-bell-btn img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: 9px;
    display: block;
  }

  /* Убираем лишний значок рубля слева в балансе */
  #balCoinIco {
    display: none !important;
  }

  /* Пульсация кнопок + (в верхнем и нижнем хотбаре) */
  @keyframes plusPulseGlow {
    0%, 100% {
      transform: scale(1);
      box-shadow: 0 0 12px rgba(245, 158, 11, 0.55), 0 0 22px rgba(251, 191, 36, 0.28);
    }
    50% {
      transform: scale(1.09);
      box-shadow: 0 0 20px rgba(251, 191, 36, 0.92), 0 0 32px rgba(245, 158, 11, 0.55);
    }
  }
  .deposit-plus,
  .nav-center-plus {
    animation: plusPulseGlow 2.1s ease-in-out infinite !important;
  }
  .deposit-plus:active,
  .nav-center-plus:active {
    animation: none !important;
    transform: scale(0.92) !important;
  }

  /* Красивый новогодний нижний хотбар */
  .bottom-hotbar {
    background: linear-gradient(180deg, rgba(7, 15, 32, 0.78) 0%, rgba(5, 10, 22, 0.94) 100%), url('ny_hotbar_bg.jpg') center/cover no-repeat !important;
    border-top: 1.5px solid rgba(56, 189, 248, 0.55) !important;
    box-shadow: 0 -8px 28px rgba(0, 0, 0, 0.78), 0 -2px 20px rgba(56, 189, 248, 0.22) !important;
    padding: 7px 8px calc(8px + var(--safe-bottom)) !important;
    gap: 4px;
  }
  .bottom-hotbar .nav-tab {
    color: #9fb4d1 !important;
    font-weight: 700 !important;
    border-radius: 13px !important;
    padding: 7px 4px !important;
    transition: all 0.2s ease !important;
  }
  .bottom-hotbar .nav-tab.active {
    color: #fde68a !important;
    background: linear-gradient(180deg, rgba(56, 189, 248, 0.22) 0%, rgba(229, 184, 92, 0.16) 100%) !important;
    border: 1px solid rgba(56, 189, 248, 0.5) !important;
    box-shadow: 0 0 14px rgba(56, 189, 248, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.15) !important;
  }
  .bottom-hotbar .nav-tab.active svg {
    filter: drop-shadow(0 0 6px rgba(253, 230, 138, 0.65));
  }

  /* Кружочек поддержки с фото */
  .support-fab {
    padding: 0 !important;
    overflow: visible !important;
    border: 2px solid #38bdf8 !important;
    box-shadow: 0 6px 22px rgba(0, 0, 0, 0.72), 0 0 18px rgba(56, 189, 248, 0.55) !important;
    background: #071224 !important;
  }
  .support-fab img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: 50%;
    display: block;
  }

  /* Первый баннер: текст и подсвечивающаяся кнопка аккуратно снизу НА баннере */
  .hero-card-ny-first {
    position: relative !important;
    min-height: 356px !important;
    display: flex !important;
    flex-direction: column !important;
    justify-content: flex-end !important;
    overflow: hidden !important;
    border: 1.5px solid rgba(56, 189, 248, 0.65) !important;
  }
  .hero-card-ny-first .hero-art-wrap {
    position: absolute !important;
    inset: 0 !important;
    height: 100% !important;
    z-index: 0 !important;
  }
  .hero-card-ny-first .hero-art-wrap img {
    width: 100% !important;
    height: 100% !important;
    object-fit: cover !important;
    object-position: center top !important;
  }
  .hero-card-ny-first .hero-art-wrap::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, rgba(6, 12, 24, 0.04) 0%, rgba(6, 12, 24, 0.14) 46%, rgba(5, 10, 22, 0.86) 76%, rgba(5, 10, 22, 0.96) 100%);
    pointer-events: none;
  }
  .hero-card-ny-first .hero-body {
    position: relative !important;
    z-index: 2 !important;
    flex: 0 0 auto !important;
    background: transparent !important;
    padding: 14px 16px 16px !important;
    gap: 6px !important;
    text-align: center !important;
  }
  .hero-card-ny-first .hero-title {
    font-size: 18px !important;
    line-height: 1.2 !important;
    color: #fff !important;
    text-shadow: 0 2px 14px rgba(0, 0, 0, 0.95), 0 0 14px rgba(56, 189, 248, 0.5) !important;
  }
  .hero-card-ny-first .hero-sub {
    font-size: 12.5px !important;
    font-weight: 600 !important;
    color: #fde68a !important;
    margin-bottom: 4px !important;
    text-shadow: 0 1px 10px rgba(0, 0, 0, 0.98) !important;
  }
  .hero-card-ny-first .hero-btn {
    margin-top: 4px !important;
  }

  /* Аватар поддержки внутри чата */
  .chat-avatar {
    padding: 0 !important;
    overflow: visible !important;
    border: 1.5px solid #38bdf8 !important;
    box-shadow: 0 0 12px rgba(56, 189, 248, 0.45) !important;
    background: #071224 !important;
  }
  .chat-avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: 50%;
    display: block;
  }

  /* Кликабельные точки слайдера */
  .hero-dot {
    cursor: pointer;
  }
  @keyframes nyClaimGlow {
    0%, 100% {
      box-shadow: 0 4px 18px rgba(245, 158, 11, 0.55), 0 0 20px rgba(251, 191, 36, 0.4);
    }
    50% {
      box-shadow: 0 6px 26px rgba(251, 191, 36, 0.95), 0 0 34px rgba(253, 224, 71, 0.72);
    }
  }
  .hero-card-ny-first .hero-btn.gold-btn {
    animation: nyClaimGlow 2s ease-in-out infinite !important;
  }

  /* Последние выигрыши: логотип ONEX на фоне стал виднее */
  .win-card::before {
    opacity: 0.45 !important;
  }
  .win-card::after {
    background: linear-gradient(95deg, rgba(7, 14, 28, 0.72) 0%, rgba(9, 18, 36, 0.42) 100%) !important;
  }

  /* Иконки карты и звезды в разделе Бонусы */
  .bal-icon-ny-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: 9px;
    display: block;
  }


  /* ===== ONEX BACKGROUND LOGO WATERMARK EVERYWHERE (HOME, PROFILE, BONUSES, TOURNAMENTS) ===== */
  .ny-watermark-bg {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 0;
    background:
      url('ny_logo.png?v=3') center 46% / min(78vw, 310px) auto no-repeat,
      url('ny_logo.jpg') center 46% / min(78vw, 310px) auto no-repeat;
    opacity: 0.09;
    filter: drop-shadow(0 0 28px rgba(56, 189, 248, 0.25));
  }
  .pc-layout-body {
    position: relative;
    z-index: 1;
  }
  .section-box,
  .prof-header-card,
  .prof-card,
  .hist-row-card,
  .personal-empty-box,
  .faq-box,
  .terms-card,
  .tourn-full-card,
  .tourn-create-card,
  .bonus-hero-box {
    position: relative;
    overflow: hidden;
  }
  .section-box::before,
  .prof-header-card::before,
  .prof-card::before,
  .hist-row-card::before,
  .personal-empty-box::before,
  .faq-box::before,
  .terms-card::before,
  .tourn-full-card::before,
  .tourn-create-card::before {
    content: "";
    position: absolute;
    inset: 0;
    background:
      url('ny_logo.png?v=3') center / 170px auto no-repeat,
      url('ny_logo.jpg') center / 170px auto no-repeat;
    opacity: 0.085;
    pointer-events: none;
    z-index: 0;
  }
  .prof-header-card::before {
    background-position: right 18px center;
    background-size: 138px auto;
    opacity: 0.14;
  }
  .section-box > *,
  .prof-header-card > *,
  .prof-card > *,
  .hist-row-card > *,
  .personal-empty-box > *,
  .faq-box > *,
  .terms-card > *,
  .tourn-full-card > *,
  .tourn-create-card > * {
    position: relative;
    z-index: 1;
  }

  /* ===== GAME FILTERS + LIVE FLYING WINS ANIMATION ===== */
  .games-filter-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 14px 11px;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .games-filter-bar::-webkit-scrollbar { display: none; }
  .gf-pill {
    flex: 0 0 auto;
    background: rgba(12, 20, 38, 0.88);
    border: 1px solid rgba(56, 189, 248, 0.34);
    color: #cbd5e1;
    font-family: inherit;
    font-size: 11.5px;
    font-weight: 700;
    padding: 6px 12px;
    border-radius: 99px;
    cursor: pointer;
    transition: all 0.16s ease;
  }
  .gf-pill.active {
    background: linear-gradient(135deg, rgba(56, 189, 248, 0.24), rgba(229, 184, 92, 0.22));
    border-color: #38bdf8;
    color: #fde68a;
  }
  @keyframes onexWinFlyIn {
    0% {
      opacity: 0;
      transform: translateX(-34px) scale(0.94);
      box-shadow: 0 0 24px rgba(56, 189, 248, 0.65), 0 0 12px rgba(250, 204, 21, 0.45);
    }
    65% {
      opacity: 1;
      transform: translateX(3px) scale(1.01);
    }
    100% {
      opacity: 1;
      transform: translateX(0) scale(1);
    }
  }
  .win-card.win-fly-in {
    animation: onexWinFlyIn 0.58s cubic-bezier(0.22, 1, 0.36, 1) both;
  }

    /* Top-3 Players of the Day */
  .top3-list {
    display: grid;
    grid-template-columns: 1fr;
    gap: 8px;
    padding: 0 14px;
  }
  @media (min-width: 960px) {
    .top3-list {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
    }
  }
  .top3-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 13px;
    background: rgba(11, 18, 36, 0.88);
    border: 1px solid rgba(56, 189, 248, 0.34);
  }
  .top3-item.rank-1 {
    border-color: rgba(250, 204, 21, 0.65);
    background: linear-gradient(120deg, rgba(234, 179, 8, 0.16), rgba(11, 18, 36, 0.92));
  }
  .top3-item.rank-2 {
    border-color: rgba(203, 213, 225, 0.55);
  }
  .top3-item.rank-3 {
    border-color: rgba(217, 119, 6, 0.55);
  }
  .top3-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .top3-medal {
    width: 28px;
    height: 28px;
    border-radius: 9px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    font-weight: 900;
    flex-shrink: 0;
    background: #0b1224;
    color: #fff;
  }
  .top3-item.rank-1 .top3-medal { background: linear-gradient(135deg, #fde047, #ca8a04); color: #160e02; }
  .top3-item.rank-2 .top3-medal { background: linear-gradient(135deg, #f1f5f9, #94a3b8); color: #0f172a; }
  .top3-item.rank-3 .top3-medal { background: linear-gradient(135deg, #fdba74, #b45309); color: #1c0d02; }
  .top3-meta strong { display: block; font-size: 13px; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .top3-meta span { display: block; font-size: 11px; color: #94a3b8; }
  .top3-win {
    font-size: 13px;
    font-weight: 900;
    color: #fde047;
    white-space: nowrap;
  }

  /* Telegram promo banner */
  .ny-tg-card {
    margin: 16px 14px 0;
    border-radius: 17px;
    padding: 16px;
    position: relative;
    overflow: hidden;
    min-height: 126px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: #0a1529;
    cursor: pointer;
    border: 1.5px solid rgba(56, 189, 248, 0.52) !important;
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.62), 0 0 20px rgba(56, 189, 248, 0.18) !important;
  }
  @media (min-width: 960px) {
    .ny-tg-card { margin: 0 !important; }
  }
  .ny-tg-card img.ny-tg-bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: right center;
    z-index: 0;
  }
  .ny-tg-card::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(95deg, rgba(6, 12, 26, 0.95) 0%, rgba(6, 12, 26, 0.8) 54%, rgba(6, 12, 26, 0.18) 100%);
    z-index: 1;
    pointer-events: none;
  }
  .ny-tg-content {
    position: relative;
    z-index: 2;
    max-width: 72%;
  }
  .ny-tg-content h3 {
    font-family: 'Cinzel', serif;
    font-size: 16px;
    font-weight: 900;
    color: #e0f2fe;
    margin-bottom: 4px;
  }
  .ny-tg-content p {
    font-size: 12px;
    color: #cbd5e1;
    line-height: 1.4;
    margin-bottom: 11px;
  }
  .ny-tg-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: linear-gradient(135deg, #38bdf8 0%, #0284c7 100%);
    color: #031526;
    border: 1px solid rgba(224, 242, 254, 0.75);
    border-radius: 10px;
    padding: 8px 15px;
    font-size: 12px;
    font-weight: 900;
    cursor: pointer;
    box-shadow: 0 4px 14px rgba(56, 189, 248, 0.42);
  }


  /* ===== WINTER CHEST ROULETTE MODAL (ny_chest + ny_case_arrow + ny_rune_winter + coins) ===== */
  .chest-stage {
    position: relative;
    border-radius: 18px;
    overflow: hidden;
    border: 1.5px solid rgba(56, 189, 248, 0.55);
    background: radial-gradient(circle at 50% 35%, rgba(56, 189, 248, 0.22), rgba(8, 13, 28, 0.96) 78%);
    margin-bottom: 12px;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.68), 0 0 22px rgba(56, 189, 248, 0.2);
  }
  .chest-hero-img {
    width: 100%;
    aspect-ratio: 16 / 9;
    object-fit: cover;
    display: block;
    transition: transform 0.25s ease, filter 0.25s ease;
  }
  .chest-stage.opening .chest-hero-img {
    filter: brightness(1.18) saturate(1.12);
  }

  /* Roulette track */
  .chest-roulette-wrap {
    position: relative;
    margin: 0 0 12px;
    padding: 24px 0;
    border-radius: 16px;
    overflow: hidden;
    background: linear-gradient(180deg, #060d1c 0%, #0b162e 50%, #060d1c 100%);
    border: 1.5px solid rgba(56, 189, 248, 0.55);
    box-shadow: inset 0 0 28px rgba(0, 0, 0, 0.88), 0 8px 22px rgba(0, 0, 0, 0.58);
  }
  .chest-roulette-wrap::before,
  .chest-roulette-wrap::after {
    content: "";
    position: absolute;
    top: 0;
    bottom: 0;
    width: 36px;
    z-index: 4;
    pointer-events: none;
  }
  .chest-roulette-wrap::before {
    left: 0;
    background: linear-gradient(90deg, rgba(6, 13, 28, 0.96) 0%, rgba(6, 13, 28, 0) 100%);
  }
  .chest-roulette-wrap::after {
    right: 0;
    background: linear-gradient(270deg, rgba(6, 13, 28, 0.96) 0%, rgba(6, 13, 28, 0) 100%);
  }
  .chest-center-line {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 50%;
    width: 2px;
    transform: translateX(-50%);
    background: linear-gradient(180deg, #38bdf8 0%, #fde047 50%, #38bdf8 100%);
    box-shadow: 0 0 12px rgba(253, 224, 71, 0.85), 0 0 20px rgba(56, 189, 248, 0.75);
    z-index: 5;
    pointer-events: none;
  }
  .chest-arrow-img {
    position: absolute;
    left: 50%;
    width: 34px;
    height: 34px;
    object-fit: contain;
    z-index: 6;
    pointer-events: none;
    filter: drop-shadow(0 2px 8px rgba(56, 189, 248, 0.75)) drop-shadow(0 0 6px rgba(250, 204, 21, 0.55));
  }
  .chest-arrow-img.top {
    top: 0;
    transform: translateX(-50%);
  }
  .chest-arrow-img.bottom {
    bottom: 0;
    transform: translateX(-50%) rotate(180deg);
  }
  .chest-roulette-viewport {
    width: 100%;
    overflow: hidden;
  }
  .chest-roulette-track {
    display: flex;
    gap: 8px;
    will-change: transform;
    padding: 2px 0;
  }
  .chest-slot {
    flex: 0 0 92px;
    width: 92px;
    border-radius: 12px;
    padding: 8px 6px 7px;
    background: linear-gradient(180deg, rgba(16, 28, 52, 0.94) 0%, rgba(8, 14, 28, 0.98) 100%);
    border: 1.5px solid rgba(56, 189, 248, 0.35);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    text-align: center;
  }
  .chest-slot.tier-rune {
    border-color: #38bdf8;
    background: linear-gradient(180deg, rgba(14, 116, 144, 0.42) 0%, rgba(8, 18, 38, 0.98) 100%);
    box-shadow: inset 0 0 14px rgba(56, 189, 248, 0.35);
  }
  .chest-slot.tier-epic {
    border-color: #f59e0b;
    background: linear-gradient(180deg, rgba(180, 83, 9, 0.34) 0%, rgba(22, 16, 36, 0.98) 100%);
    box-shadow: inset 0 0 14px rgba(245, 158, 11, 0.35);
  }
  .chest-slot.tier-legend {
    border-color: #fde047;
    background: linear-gradient(180deg, rgba(234, 179, 8, 0.42) 0%, rgba(56, 189, 248, 0.22) 55%, rgba(16, 14, 32, 0.98) 100%);
    box-shadow: inset 0 0 18px rgba(253, 224, 71, 0.45);
  }
  .chest-slot img {
    width: 52px;
    height: 52px;
    border-radius: 10px;
    object-fit: cover;
    border: 1px solid rgba(255, 255, 255, 0.16);
    background: #070d1c;
    display: block;
  }
  .chest-slot span {
    font-size: 11px;
    font-weight: 800;
    color: #f1f5f9;
    line-height: 1.15;
    white-space: nowrap;
  }
  .chest-slot.tier-rune span { color: #7dd3fc; }
  .chest-slot.tier-epic span { color: #fcd34d; }
  .chest-slot.tier-legend span { color: #fef08a; }

  .chest-cond-box {
    background: rgba(10, 18, 36, 0.9);
    border: 1px solid rgba(56, 189, 248, 0.38);
    border-radius: 13px;
    padding: 10px 12px;
    margin-bottom: 12px;
    font-size: 12px;
    color: #e2e8f0;
    line-height: 1.45;
  }
  .chest-cond-box.locked {
    border-color: rgba(245, 158, 11, 0.55);
    background: rgba(36, 22, 12, 0.55);
    color: #fde68a;
  }

  /* Contents grid (NO percentages, exact amounts, highlighted big wins) */
  .chest-contents-title {
    font-family: 'Cinzel', serif;
    font-size: 13.5px;
    font-weight: 900;
    color: var(--gold-bright);
    margin: 12px 0 8px;
  }
  .chest-contents-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    margin-bottom: 14px;
  }
  .chest-drop-card {
    background: linear-gradient(180deg, rgba(16, 26, 48, 0.94) 0%, rgba(9, 15, 30, 0.98) 100%);
    border: 1px solid rgba(56, 189, 248, 0.32);
    border-radius: 12px;
    padding: 9px 6px 8px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    text-align: center;
    position: relative;
    overflow: hidden;
  }
  .chest-drop-card img {
    width: 48px;
    height: 48px;
    border-radius: 10px;
    object-fit: cover;
    display: block;
    background: #070d1c;
    border: 1px solid rgba(255, 255, 255, 0.14);
  }
  .chest-drop-card strong {
    font-size: 12px;
    font-weight: 900;
    color: #f8fafc;
    line-height: 1.15;
  }
  .chest-drop-card.tier-rune {
    border: 1.5px solid #38bdf8;
    background: linear-gradient(155deg, rgba(14, 116, 144, 0.42), rgba(10, 18, 38, 0.98));
    box-shadow: 0 0 16px rgba(56, 189, 248, 0.32);
  }
  .chest-drop-card.tier-rune strong { color: #7dd3fc; }
  .chest-drop-card.tier-epic {
    border: 1.5px solid #f59e0b;
    background: linear-gradient(155deg, rgba(217, 119, 6, 0.34), rgba(18, 16, 36, 0.98));
    box-shadow: 0 0 18px rgba(245, 158, 11, 0.34);
  }
  .chest-drop-card.tier-epic strong { color: #fde68a; }
  .chest-drop-card.tier-legend {
    border: 1.5px solid #fde047;
    background: linear-gradient(145deg, rgba(234, 179, 8, 0.42) 0%, rgba(56, 189, 248, 0.25) 55%, rgba(16, 14, 34, 0.98) 100%);
    box-shadow: 0 0 24px rgba(253, 224, 71, 0.48), inset 0 0 14px rgba(253, 224, 71, 0.24);
    animation: chestLegendGlow 2.2s ease-in-out infinite;
  }
  .chest-drop-card.tier-legend strong { color: #fef08a; font-size: 13px; }
  @keyframes chestLegendGlow {
    0%, 100% { box-shadow: 0 0 16px rgba(253, 224, 71, 0.4), inset 0 0 10px rgba(253, 224, 71, 0.2); }
    50% { box-shadow: 0 0 28px rgba(253, 224, 71, 0.78), inset 0 0 18px rgba(56, 189, 248, 0.35); }
  }

  /* Mini Win Popup Window */
  .chest-win-overlay {
    position: fixed;
    inset: 0;
    background: rgba(4, 7, 16, 0.86);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    z-index: 3400;
    display: none;
    align-items: center;
    justify-content: center;
    padding: 20px;
  }
  .chest-win-overlay.open { display: flex; }
  .chest-win-card {
    width: 100%;
    max-width: 320px;
    border-radius: 22px;
    padding: 22px 18px 18px;
    text-align: center;
    background: radial-gradient(circle at 50% 18%, rgba(56, 189, 248, 0.28) 0%, rgba(14, 20, 42, 0.98) 60%, #080d1c 100%);
    border: 1.5px solid #38bdf8;
    box-shadow: 0 0 42px rgba(56, 189, 248, 0.45), 0 18px 40px rgba(0, 0, 0, 0.85);
    animation: popReveal 0.36s var(--ease-smooth);
  }
  .chest-win-card.is-big {
    border-color: #fde047;
    background: radial-gradient(circle at 50% 18%, rgba(250, 204, 21, 0.34) 0%, rgba(18, 22, 46, 0.98) 62%, #080d1c 100%);
    box-shadow: 0 0 50px rgba(250, 204, 21, 0.55), 0 18px 40px rgba(0, 0, 0, 0.88);
  }
  .chest-win-eyebrow {
    display: inline-block;
    font-size: 10px;
    font-weight: 900;
    text-transform: uppercase;
    letter-spacing: 0.9px;
    color: #bae6fd;
    background: rgba(14, 116, 144, 0.38);
    border: 1px solid rgba(56, 189, 248, 0.55);
    padding: 3px 10px;
    border-radius: 99px;
    margin-bottom: 10px;
  }
  .chest-win-card.is-big .chest-win-eyebrow {
    color: #160d02;
    background: linear-gradient(135deg, #fde047, #f59e0b);
    border-color: #fef08a;
  }
  .chest-win-img {
    width: 112px;
    height: 112px;
    border-radius: 18px;
    object-fit: cover;
    margin: 4px auto 12px;
    display: block;
    border: 2px solid #38bdf8;
    box-shadow: 0 0 26px rgba(56, 189, 248, 0.5);
    background: #070d1c;
  }
  .chest-win-card.is-big .chest-win-img {
    border-color: #fde047;
    box-shadow: 0 0 32px rgba(250, 204, 21, 0.65);
  }
  .chest-win-amount {
    font-family: 'Cinzel', serif;
    font-size: 24px;
    font-weight: 900;
    color: #fde047;
    margin-bottom: 5px;
    text-shadow: 0 2px 14px rgba(245, 158, 11, 0.5);
  }
  .chest-win-sub {
    font-size: 12.5px;
    color: #dbeafe;
    margin-bottom: 16px;
    line-height: 1.4;
  }


  .method-tile.is-soon {
    opacity: 0.72;
  }
  .method-badge-soon {
    position: absolute;
    top: 6px;
    right: 6px;
    background: linear-gradient(135deg, #0284c7, #38bdf8);
    color: #041322;
    font-size: 9.5px;
    font-weight: 900;
    padding: 2px 8px;
    border-radius: 6px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.6);
    text-transform: uppercase;
    letter-spacing: 0.4px;
  }
  .dep-optout-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 8px;
    padding: 7px 10px;
    border-radius: 10px;
    background: rgba(10, 16, 32, 0.72);
    border: 1px solid rgba(56, 189, 248, 0.25);
    font-size: 11px;
    color: #cbd5e1;
  }
  .dep-optout-btn {
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(229, 184, 92, 0.4);
    color: var(--gold-bright);
    border-radius: 7px;
    padding: 4px 9px;
    font-size: 10.5px;
    font-weight: 800;
    cursor: pointer;
    flex-shrink: 0;
  }
  .dep-optout-btn:active { transform: scale(0.95); }


  /* ===== 5-PILLAR ALTAR OF RUNES ===== */
  .altar-pillars-stage {
    position: relative;
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;
    padding: 18px 8px 10px;
    margin: 12px 0 14px;
    border-radius: 18px;
    background:
      radial-gradient(ellipse at 50% 0%, rgba(56, 189, 248, 0.22), transparent 62%),
      linear-gradient(180deg, rgba(10, 18, 36, 0.92), rgba(5, 10, 22, 0.98));
    border: 1px solid rgba(147, 197, 253, 0.25);
    overflow: hidden;
  }
  .altar-pillar-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    position: relative;
    z-index: 2;
  }
  .altar-rune-orb {
    position: relative;
    width: 54px;
    height: 54px;
    border-radius: 14px;
    padding: 3px;
    background: rgba(15, 23, 42, 0.85);
    border: 1.5px solid rgba(148, 163, 184, 0.28);
    display: flex;
    align-items: center;
    justify-content: center;
    transition: transform 0.25s ease, box-shadow 0.25s ease;
    filter: grayscale(0.85) brightness(0.6);
    opacity: 0.72;
  }
  .altar-pillar-col.lit .altar-rune-orb {
    filter: none;
    opacity: 1;
    border-color: rgba(250, 204, 21, 0.85);
    box-shadow: 0 0 18px rgba(250, 204, 21, 0.45), inset 0 0 10px rgba(250, 204, 21, 0.2);
    animation: runeFloat 3s ease-in-out infinite;
  }
  .altar-pillar-col.winter-col.lit .altar-rune-orb {
    border-color: rgba(56, 189, 248, 0.95);
    box-shadow: 0 0 22px rgba(56, 189, 248, 0.65), inset 0 0 12px rgba(186, 230, 253, 0.35);
  }
  .altar-rune-orb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: 10px;
  }
  .altar-pillar-qty {
    position: absolute;
    top: -6px;
    right: -6px;
    background: linear-gradient(135deg, #facc15, #f59e0b);
    color: #0b1120;
    font-size: 10px;
    font-weight: 800;
    padding: 1px 5px;
    border-radius: 999px;
    box-shadow: 0 2px 6px rgba(0,0,0,0.5);
  }
  .altar-pillar-col.winter-col .altar-pillar-qty {
    background: linear-gradient(135deg, #38bdf8, #818cf8);
    color: #fff;
  }
  .altar-pillar-cap {
    width: 88%;
    height: 8px;
    margin-top: 6px;
    border-radius: 4px 4px 2px 2px;
    background: linear-gradient(180deg, #475569, #1e293b);
    border: 1px solid rgba(148, 163, 184, 0.35);
  }
  .altar-pillar-col.lit .altar-pillar-cap {
    background: linear-gradient(180deg, #64748b, #334155);
    border-color: rgba(250, 204, 21, 0.5);
  }
  .altar-pillar-col.winter-col .altar-pillar-cap {
    background: linear-gradient(180deg, #38bdf8, #1e3a8a);
    border-color: rgba(186, 230, 253, 0.65);
  }
  .altar-pillar-shaft {
    width: 72%;
    min-height: 78px;
    background: linear-gradient(90deg, #0f172a 0%, #334155 35%, #1e293b 65%, #090d1a 100%);
    border-left: 1px solid rgba(148, 163, 184, 0.22);
    border-right: 1px solid rgba(15, 23, 42, 0.8);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 6px 2px;
    text-align: center;
    position: relative;
  }
  .altar-pillar-col.winter-col .altar-pillar-shaft {
    background: linear-gradient(90deg, #0c192c 0%, #1e3a5f 35%, #172554 65%, #071021 100%);
    border-left-color: rgba(56, 189, 248, 0.45);
    border-right-color: rgba(56, 189, 248, 0.25);
  }
  .altar-pillar-col.lit .altar-pillar-shaft::after {
    content: '';
    position: absolute;
    inset: 4px 44%;
    background: linear-gradient(180deg, rgba(250, 204, 21, 0.55), transparent);
    border-radius: 99px;
    pointer-events: none;
  }
  .altar-pillar-col.winter-col.lit .altar-pillar-shaft::after {
    background: linear-gradient(180deg, rgba(56, 189, 248, 0.8), transparent);
  }
  .altar-pillar-name {
    font-size: 9.5px;
    font-weight: 700;
    color: #e2e8f0;
    line-height: 1.15;
    position: relative;
    z-index: 2;
  }
  .altar-pillar-rar {
    font-size: 8px;
    margin-top: 3px;
    color: #94a3b8;
    position: relative;
    z-index: 2;
  }
  .altar-pillar-col.winter-col .altar-pillar-rar {
    color: #7dd3fc;
    font-weight: 700;
  }
  .altar-pillar-base {
    width: 96%;
    height: 10px;
    border-radius: 3px 3px 5px 5px;
    background: linear-gradient(180deg, #334155, #0f172a);
    border: 1px solid rgba(148, 163, 184, 0.25);
  }
  .altar-ritual-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-bottom: 10px;
  }
  .altar-ritual-btn {
    border: none;
    border-radius: 13px;
    padding: 11px 8px;
    font-weight: 800;
    font-size: 12px;
    cursor: pointer;
    line-height: 1.25;
    transition: transform 0.15s ease, opacity 0.15s ease;
  }
  .altar-ritual-btn.r4 {
    background: linear-gradient(135deg, #f59e0b, #d97706);
    color: #0b1120;
    box-shadow: 0 4px 14px rgba(245, 158, 11, 0.35);
  }
  .altar-ritual-btn.r5 {
    background: linear-gradient(135deg, #38bdf8, #6366f1);
    color: #fff;
    box-shadow: 0 4px 16px rgba(56, 189, 248, 0.45);
  }
  .altar-ritual-btn:disabled {
    opacity: 0.42;
    cursor: not-allowed;
    box-shadow: none;
  }
  @keyframes runeFloat {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-4px); }
  }
  .msg-row.system {
    display: flex;
    justify-content: center;
    margin: 8px 0;
  }
  .msg-row.system .msg-system-pill {
    background: rgba(56, 189, 248, 0.14);
    border: 1px solid rgba(56, 189, 248, 0.35);
    color: #bae6fd;
    font-size: 11.5px;
    font-weight: 600;
    padding: 5px 12px;
    border-radius: 999px;
    text-align: center;
  }


  .chest-arrow-svg {
    position: absolute;
    left: 50%;
    width: 30px;
    height: 24px;
    z-index: 6;
    pointer-events: none;
    filter: drop-shadow(0 2px 8px rgba(56, 189, 248, 0.85)) drop-shadow(0 0 6px rgba(250, 204, 21, 0.65));
  }
  .chest-arrow-svg.top {
    top: 1px;
    transform: translateX(-50%);
  }
  .chest-arrow-svg.bottom {
    bottom: 1px;
    transform: translateX(-50%) rotate(180deg);
  }
  .chest-count-pill {
    position: absolute;
    top: 10px;
    right: 10px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: rgba(6, 12, 26, 0.88);
    border: 1px solid rgba(56, 189, 248, 0.6);
    border-radius: 999px;
    padding: 4px 10px;
    font-size: 11.5px;
    font-weight: 800;
    color: #e0f2fe;
    z-index: 3;
    backdrop-filter: blur(6px);
  }
  .chest-count-pill .pill-dot.has-case {
    background: linear-gradient(135deg, #22c55e, #16a34a);
    box-shadow: 0 0 10px rgba(34, 197, 94, 0.75);
  }
  .chest-count-pill .pill-dot.no-case {
    background: #475569;
  }
  .chest-cond-small {
    margin: 7px 2px 12px;
    text-align: center;
    font-size: 11.5px;
    line-height: 1.4;
    color: #cbd5e1;
  }
  .chest-cond-small b {
    color: #fde68a;
  }
  .chest-roulette-wrap.show-spin {
    display: block !important;
    animation: fadeInView 0.28s var(--ease-smooth);
  }


  .chest-actions-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-bottom: 4px;
  }
  .chest-buy-btn {
    position: relative;
    width: 100%;
    padding: 12px 10px;
    border-radius: 12px;
    border: 1.5px solid rgba(251, 146, 60, 0.75);
    background: linear-gradient(135deg, #be123c 0%, #ea580c 55%, #b91c1c 100%);
    color: #fff7ed;
    font-weight: 800;
    font-size: 13px;
    cursor: pointer;
    box-shadow: 0 4px 18px rgba(234, 88, 12, 0.45);
    transition: transform 0.14s ease;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
  }
  .chest-buy-btn:active { transform: scale(0.97); }
  .chest-hot-pill {
    position: absolute;
    top: -8px;
    right: 8px;
    background: linear-gradient(135deg, #fde047 0%, #f97316 100%);
    color: #1c0a00;
    font-size: 9px;
    font-weight: 900;
    letter-spacing: 0.7px;
    padding: 2px 7px;
    border-radius: 99px;
    border: 1px solid #fff7ed;
    box-shadow: 0 2px 10px rgba(249, 115, 22, 0.8);
    text-transform: uppercase;
    pointer-events: none;
  }
  .chest-roulette-viewport {
    contain: layout style paint;
  }
  .chest-roulette-track {
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
    transform: translate3d(0, 0, 0);
  }
  .chest-slot {
    contain: layout style paint;
  }

</style>
</head>
<body>
<div class="ny-snow-layer" id="nySnowLayer"></div>

<div class="app-shell" id="top">
  <div class="ny-watermark-bg" aria-hidden="true"></div>

  <!-- TOP FIXED HOTBAR -->
  <header class="top-hotbar">
    <div class="top-left">
      <a class="brand-logo" onclick="switchTab('home')">
        <span class="brand-logo-ny-wrap">
          <img src="ny_logo.png?v=3" data-logo-try="0" alt="ONEX" class="brand-logo-ny-img" onerror="const list=['ny_logo.jpg','ny_logo.jpeg','ny_logo.webp'];let i=parseInt(this.getAttribute('data-logo-try')||'0',10);if(i<list.length){this.setAttribute('data-logo-try',i+1);this.src=list[i];}else{this.parentElement.style.display='none';this.parentElement.nextElementSibling.style.display='inline-block';}">
        </span>
        <span class="brand-name" style="display:none;">ONEX</span>
      </a>
    </div>

    <div class="top-right-group">
      <div class="online-pill" title="Игроков онлайн">
        <span class="online-dot"></span>
        <span id="onlineCountVal">1</span>
      </div>
      <button class="notif-bell-btn" id="notifBellBtn" title="Уведомления" aria-label="Уведомления" onclick="openNotificationsModal()">
        <img src="ny_bell.jpg" alt="Уведомления">
        <span class="badge-count" id="notifBadge" style="display:none;">0</span>
      </button>
      <div class="auth-top-btns" id="topAuthBtns">
        <button class="btn-login-mini" onclick="openAuthModal('login')">Войти</button>
        <button class="btn-reg-mini" onclick="openAuthModal('register')">Рег</button>
      </div>
      <div class="wallet-pill" id="topWalletPill" style="display:none;">
        <span class="balance-val" onclick="toggleCurrencyDropdown(event)" title="Сменить валюту отображения (₽ / $)">
          <span class="balance-coin-ico" id="balCoinIco">₽</span>
          <span id="balanceAmount">0.00</span> <span id="balCurrSym">₽</span>
        </span>
        <button class="deposit-plus" title="Пополнить" onclick="openDepositModal()">+</button>
        <div class="curr-dropdown" id="currDropdown" onclick="event.stopPropagation()">
          <button type="button" class="curr-opt-btn active" id="currOptRub" onclick="setDisplayCurrency('RUB')"><span>🇷🇺 Рубли (₽)</span><b>₽</b></button>
          <button type="button" class="curr-opt-btn" id="currOptUsd" onclick="setDisplayCurrency('USD')"><span>🇺🇸 Доллары ($)</span><b>$</b></button>
          <div class="curr-note">Ставки во всех играх в ₽ (курс 74.67 ₽/$)</div>
        </div>
      </div>
      <button class="top-profile-circle" id="topProfileCircleBtn" title="Профиль игрока" aria-label="Профиль игрока" onclick="switchTab('profile')" style="padding:0;overflow:hidden;">
        <img src="19.jpg" data-base="19" onerror="tryNextExt(this)" alt="Профиль" style="width:100%;height:100%;object-fit:cover;display:block;">
      </button>
    </div>
  </header>

  <div class="pc-layout-body">

    <div class="pc-views-host">
      <!-- =========================================================
           VIEW 1: ГЛАВНАЯ СТРАНИЦА (HOME)
           ========================================================= -->
      <main id="view-home" class="page-view active">
        <div class="pc-main-col">
          <div class="pc-hero-top-grid">
            <div class="pc-top-banner" onclick="openDepositModal('welcome100')" style="border-color:rgba(56,189,248,0.55);">
              <img src="ny_hero.jpg" data-base="ny_hero" onerror="tryNextExt(this)" alt="Новогодняя Бездна 2027" style="opacity:0.65;">
              <div class="pc-top-banner-inner">
                <strong>+100% к первому депозиту</strong>
                <span>От 100 ₽ • +1 осколок руны</span>
              </div>
            </div>
            <div class="pc-top-banner" onclick="switchTab('tournaments')">
              <img src="7.jpg" data-base="7" onerror="tryNextExt(this)" alt="Турниры: День и 3 дня">
              <div class="pc-top-banner-inner">
                <strong>Турниры: День и 3 дня</strong>
                <span>Фонд 40 ₽ и 100 ₽ (3 места)</span>
              </div>
            </div>
            <div class="pc-top-banner" onclick="openModal('altar')">
              <img src="12.jpg" data-base="12" onerror="tryNextExt(this)" alt="Алтарь Рун">
              <div class="pc-top-banner-inner">
                <strong>Алтарь Рун (10–50 ₽)</strong>
                <span>Ковка рун и ритуал на баланс</span>
              </div>
            </div>
          </div>

          <section class="hero-slider-wrap">
            <div class="hero-track" id="heroTrack" onscroll="updateHeroDots()">
              <div class="hero-card hero-card-ny-first">
                <div class="hero-art-wrap">
                  <img src="ny_hero.jpg" data-base="ny_hero" onerror="tryNextExt(this)" alt="+100% к первому депозиту">
                </div>
                <div class="hero-body">
                  <h1 class="hero-title">+100% к первому депозиту</h1>
                  <p class="hero-sub">От 100 ₽ • +1 осколок для Алтаря Рун</p>
                  <button class="hero-btn gold-btn" onclick="openDepositModal('welcome100')">Забрать +100%</button>
                </div>
              </div>

              <div class="hero-card">
                <div class="hero-art-wrap">
                  <img src="1.jpg" data-base="1" onerror="tryNextExt(this)" alt="Стартовый турнир ONEX">
                  <span class="hero-tag">Циклы 3 и 7 дней</span>
                </div>
                <div class="hero-body">
                  <h2 class="hero-title">40 ₽ и 100 ₽ в турнирах Ордена</h2>
                  <p class="hero-sub">Ежедневный турнир на 40 ₽ и 3-дневный на 100 ₽. Призы делятся на топ-3 места!</p>
                  <button class="hero-btn" onclick="switchTab('tournaments')">К турнирам</button>
                </div>
              </div>

              <div class="hero-card">
                <div class="hero-art-wrap">
                  <img src="17.jpg" data-base="17" onerror="tryNextExt(this)" alt="Награда за найденные ошибки ONEX">
                  <span class="hero-tag">Охота за ошибками</span>
                </div>
                <div class="hero-body">
                  <h2 class="hero-title">Награда за найденные ошибки</h2>
                  <p class="hero-sub">За нахождение ошибок вы можете получить денежное вознаграждение или бесплатные деньги, промокоды, руны. Нашли ошибку — напишите в поддержку, выберите тип «Ошибка» и опишите суть ошибки: наша администрация поможет пофиксить её в скорейшем времени.</p>
                  <button class="hero-btn gold-btn" onclick="openBugReportChat()">Сообщить об ошибке</button>
                </div>
              </div>
            </div>
            <div class="hero-dots" id="heroDots">
              <span class="hero-dot active" onclick="goToHeroSlide(0)"></span>
              <span class="hero-dot" onclick="goToHeroSlide(1)"></span>
              <span class="hero-dot" onclick="goToHeroSlide(2)"></span>
            </div>
          </section>


          <section class="promo-strip" onclick="switchTab('tournaments')">
            <img src="9.jpg" data-base="9" onerror="tryNextExt(this)" alt="Гонка Теней" class="strip-bg">
            <div class="promo-strip-text">
              <h3>Гонка Теней началась!</h3>
              <p>Ежедневный (40 ₽) и 3-дневный (100 ₽) турниры на 3 призовых места</p>
              <button class="btn-small-light" type="button">Перейти в турниры</button>
            </div>
          </section>

          <section class="cat-chips">
            <div class="swipe-row">
              <div class="chip-item active" onclick="scrollToEl('games-sec')">Игры</div>
              <div class="chip-item" onclick="scrollToEl('tourn-sec')">Турниры</div>
                            <div class="chip-item" onclick="switchTab('bonuses')">Бонусы</div>
            </div>
          </section>

          <!-- ИГРЫ (БЕЗ АЛТАРЯ РУН) -->
          <section class="section-box" id="games-sec">
            <div class="section-header">
              <div class="section-title">Игры</div>
              <button class="btn-all" onclick="scrollTrackBy('homeGamesTrack', 240)">Далее ▸</button>
            </div>
            <div class="games-filter-bar">
              <button type="button" class="gf-pill active" id="gf-all" onclick="filterHomeGames('all')">Все</button>
              <button type="button" class="gf-pill" id="gf-crash" onclick="filterHomeGames('crash')">Краш</button>
              <button type="button" class="gf-pill" id="gf-fast" onclick="filterHomeGames('fast')">Быстрые</button>
            </div>

            <div class="track-outer">
              <button class="track-arrow prev" aria-label="Влево" onclick="scrollTrackBy('homeGamesTrack', -240)">‹</button>
              <div class="swipe-row" id="homeGamesTrack">
                <div class="game-card" data-gcat="crash" onclick="enterGameGuarded('crash.html', 'Бездна (Краш)')">
                  <img src="3.jpg" data-base="3" onerror="tryNextExt(this)" alt="Бездна Краш">
                  <div class="game-card-top">БЕЗДНА (КРАШ)</div>
                </div>
                <div class="game-card" data-gcat="fast" onclick="enterGameGuarded('miner.html', 'Гримуар')">
                  <img src="5.jpg" data-base="5" onerror="tryNextExt(this)" alt="Гримуар">
                  <div class="game-card-top">ГРИМУАР</div>
                </div>
                <div class="game-card tower-card" data-gcat="fast" onclick="enterGameGuarded('tower.html', 'Башня Теней')">
                  <img src="6.jpg" data-base="6" onerror="tryNextExt(this)" alt="Башня Теней">
                  <div class="game-card-top">БАШНЯ ТЕНЕЙ</div>
                </div>
                <div class="game-card" data-gcat="fast" onclick="enterGameGuarded('keno.html', 'Плита Пророчеств')">
                  <img src="game_keno.jpg" data-base="game_keno" onerror="tryNextExt(this)" alt="Плита Пророчеств">
                  <div class="game-card-top">ПЛИТА ПРОРОЧЕСТВ</div>
                </div>
                <div class="game-card" data-gcat="fast" onclick="enterGameGuarded('coinflip.html', 'Печать Затмения')">
                  <img src="game_coin.jpg" data-base="game_coin" onerror="tryNextExt(this)" alt="Печать Затмения">
                  <div class="game-card-top">ПЕЧАТЬ ЗАТМЕНИЯ</div>
                </div>
                <div class="game-card" data-gcat="fast" onclick="enterGameGuarded('dice.html', 'Весы Бездны')">
                  <img src="game_dice.jpg" data-base="game_dice" onerror="tryNextExt(this)" alt="Весы Бездны">
                  <div class="game-card-top">ВЕСЫ БЕЗДНЫ</div>
                </div>
                <div class="game-card" data-gcat="fast" onclick="enterGameGuarded('plinko.html', 'Падение Искры')">
                  <img src="game_plinko.jpg" data-base="game_plinko" onerror="tryNextExt(this)" alt="Падение Искры">
                  <div class="game-card-top">ПАДЕНИЕ ИСКРЫ</div>
                  <span class="game-hot-badge">HOT</span>
                </div>
              </div>
              <button class="track-arrow next" aria-label="Вправо" onclick="scrollTrackBy('homeGamesTrack', 240)">›</button>
            </div>
          </section>

          <section class="dual-section">
            <div class="swipe-row">
              <div class="dual-card" onclick="openWinterChestModal()">
                <img src="ny_chest.jpg" data-base="ny_chest" onerror="tryNextExt(this)" alt="Зимний сундук" class="dual-bg">
                <div class="dual-content">
                  <div class="dual-pill">Осталось ключей <span class="pill-dot" id="chestCountBadge">0</span></div>
                  <h4>Зимний сундук ONEX</h4>
                  <p>Открывай сундук при депозите от 50 ₽ — деньги до 500 ₽ и Зимняя руна!</p>
                  <span class="mission-mini-tag">Деньги до 500 ₽ • Зимняя руна</span>
                </div>
                <div class="dual-link">Открыть сундук ▸</div>
              </div>

              <div class="dual-card" onclick="openModal('altar')">
                <img src="12.jpg" data-base="12" onerror="tryNextExt(this)" alt="Алтарь Рун" class="dual-bg">
                <div class="dual-content">
                  <div class="dual-pill">Осколков готово <span class="pill-dot" id="spinsLeftBadge">1</span></div>
                  <h4>Алтарь Рун ONEX</h4>
                  <p>Куй руны, проводи Ритуал и забирай приз от 10.00 ₽ до 50.00 ₽ (с копейками)!</p>
                </div>
                <div class="dual-link">Открыть Алтарь ▸</div>
              </div>

              <div class="dual-card" onclick="openModal('missions')">
                <img src="13.jpg" data-base="13" onerror="tryNextExt(this)" alt="Награды за миссии" class="dual-bg">
                <div class="dual-content">
                  <div class="dual-pill">Контракты Ордена</div>
                  <h4>Награды за миссии</h4>
                  <p>Закрывай миссии и получай осколки рун + награды в рублях с копейками</p>
                  <span class="mission-mini-tag">Награды до 10 ₽ бонус • +1 осколок</span>
                </div>
                <div class="dual-link">К миссиям ▸</div>
              </div>
            </div>
          </section>

          <!-- СЛОТЫ -->
          <section class="section-box" id="slots-sec">
            <div class="section-header">
              <div class="section-title">Слоты</div>
              <button class="btn-all" onclick="enterGameGuarded('grimoire-eclipse (4).html', 'Гримуар Затмения')">Играть ▸</button>
            </div>
            <div class="swipe-row">
              <div class="game-card" onclick="enterGameGuarded('grimoire-eclipse (4).html', 'Гримуар Затмения')">
                <img src="4.jpg" data-base="4" onerror="tryNextExt(this)" alt="Гримуар Затмения">
                <div class="game-card-top">ГРИМУАР ЗАТМЕНИЯ</div>
                <span class="game-hot-badge">HOT</span>
              </div>
            </div>
          </section>

          <!-- ТУРНИРЫ (С ЖИВЫМ ТАЙМЕРОМ) -->
          <section class="section-box" id="tourn-sec">
            <div class="section-header">
              <div class="section-title">Турниры</div>
              <button class="btn-all" onclick="switchTab('tournaments')">Все и создание</button>
            </div>

            <div class="track-outer">
              <button class="track-arrow prev" aria-label="Влево" onclick="scrollTrackBy('homeTournTrack', -320)">‹</button>
              <div class="swipe-row" id="homeTournTrack"></div>
              <button class="track-arrow next" aria-label="Вправо" onclick="scrollTrackBy('homeTournTrack', 320)">›</button>
            </div>
          </section>

          <!-- ПОСЛЕДНИЕ ВЫИГРЫШИ -->
          <section class="section-box" id="wins-sec">
            <div class="section-header live-wins-header">
              <div class="live-title-row">
                <span class="live-pill-badge"><span class="live-pill-dot"></span> LIVE</span>
                <div class="section-title">Последние выигрыши</div>
              </div>

            </div>
            <div class="track-outer">
              <button class="track-arrow prev" aria-label="Влево" onclick="scrollTrackBy('liveBigWinsRow', -240)">‹</button>
              <div class="swipe-row" id="liveBigWinsRow">
                <div class="win-card">
                  <img src="4.jpg" data-base="4" onerror="tryNextExt(this)" alt="Гримуар Затмения" class="win-thumb">
                  <div class="win-info">
                    <span class="win-user">751****</span>
                    <span class="win-game">Гримуар Затмения</span>
                    <span class="win-amount">9.2 ₽</span>
                  </div>
                </div>
              </div>
              <button class="track-arrow next" aria-label="Вправо" onclick="scrollTrackBy('liveBigWinsRow', 240)">›</button>
            </div>

            <!-- ПОСЛЕДНИЕ КРУПНЫЕ ВЫИГРЫШИ + LIVE -->
            <div class="section-header live-wins-header" style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border-subtle);">
              <div class="live-title-row">
                <span class="live-pill-badge"><span class="live-pill-dot"></span> LIVE</span>
                <div class="section-title">Последние крупные выигрыши</div>
              </div>
            </div>
            <div class="track-outer">
              <button class="track-arrow prev" aria-label="Влево" onclick="scrollTrackBy('liveHighWinsRow', -240)">‹</button>
              <div class="swipe-row" id="liveHighWinsRow">
                <div class="win-card">
                  <div class="win-info"><span class="win-game">Крупных выигрышей от 50 ₽ пока нет</span><span class="win-user">LIVE</span></div>
                </div>
              </div>
              <button class="track-arrow next" aria-label="Вправо" onclick="scrollTrackBy('liveHighWinsRow', 240)">›</button>
            </div>
          </section>



          <!-- TELEGRAM-КАНАЛ С РАЗДАЧАМИ -->
          <section class="ny-tg-card" onclick="openTelegramChannel()">
            <img src="ny_telegram.jpg" data-base="ny_telegram" onerror="tryNextExt(this)" alt="Telegram ONEX" class="ny-tg-bg">
            <div class="ny-tg-content">
              <h3>Telegram-канал ONEX</h3>
              <p>Ежедневные промокоды, закрытые раздачи и мгновенные новости проекта</p>
              <button type="button" class="ny-tg-btn">Перейти в Telegram ▸</button>
            </div>
          </section>

          <footer class="footer-area">
            <div class="footer-top">
              <a class="brand-logo" onclick="switchTab('home')">
                <span class="brand-logo-ny-wrap" style="max-width:146px !important;height:46px !important;">
                  <img src="ny_logo.png?v=3" data-logo-try="0" alt="ONEX" class="brand-logo-ny-img" onerror="const list=['ny_logo.jpg','ny_logo.jpeg','ny_logo.webp'];let i=parseInt(this.getAttribute('data-logo-try')||'0',10);if(i<list.length){this.setAttribute('data-logo-try',i+1);this.src=list[i];}else{this.parentElement.style.display='none';this.parentElement.nextElementSibling.style.display='inline-block';}">
                </span>
                <span class="brand-name" style="display:none;">ONEX</span>
              </a>
              <button class="scroll-top-btn" onclick="window.scrollTo({top:0,behavior:'smooth'})" aria-label="Наверх">↑</button>
            </div>

            <div class="partners-card" style="min-height:112px;padding:14px 15px;" onclick="openPartnerBotCheck()">
              <img src="10.jpg" data-base="10" onerror="tryNextExt(this)" alt="ONEX Partners" class="strip-bg">
              <div class="partners-content">
                <h4>ONEX Partners</h4>
                <p style="margin-bottom:8px;">Для каналов, стримеров и постоянных игроков — до 40% с депозитов.</p>
                <button class="btn-small-light" type="button">Стать партнёром</button>
              </div>
            </div>



            <div class="footer-nav-grid">
              <div class="footer-col">
                <h5>Категории</h5>
                <ul>
                  <li><button onclick="switchTab('home')">Главная</button></li>
                  <li><button onclick="scrollToEl('games-sec')">Игры</button></li>
                  <li><button onclick="switchTab('tournaments')">Турниры</button></li>
                  <li><button onclick="openModal('ranks')">Ранги Ордена</button></li>
                  <li><button onclick="switchTab('bonuses')">Бонусы</button></li>
                  <li><button onclick="switchTab('profile')">Профиль игрока</button></li>
                </ul>
              </div>
              <div class="footer-col">
                <h5>Информация</h5>
                <ul>
                  <li><button onclick="openModal('terms')">Общие положения и условия</button></li>
                  <li><button onclick="openModal('responsible')">Ответственная игра</button></li>
                  <li><button onclick="openModal('bugs_exploits')">Баги и лазейки</button></li>
                  <li><button onclick="openModal('privacy')">Политика конфиденциальности</button></li>
                  <li><button onclick="openModal('aml')">AML Policy</button></li>
                  <li><button onclick="openModal('kyc')">KYC Policy</button></li>
                  <li><button onclick="openChat()">Помощь (Чат)</button></li>
                  <li><button onclick="openPartnerBotCheck()">Партнёрская программа</button></li>
                </ul>
              </div>
            </div>

            <div class="payments-strip">
              <span>ВТБ</span> • <span>Т-БАНК</span>
            </div>
            <div class="copyright-row">
              <span>© 2026 ONEX</span>
              <span>18+</span>
            </div>
          </footer>
        </div>
      </main>

      <!-- =========================================================
           VIEW 2: ВКЛАДКА БОНУСЫ (BONUSES)
           ========================================================= -->
      <section id="view-bonuses" class="page-view">
        <div class="bonus-hero-box">
          <div class="bonus-hero-art">
            <img src="14.jpg" data-base="14" onerror="tryNextExt(this)" alt="Твои бонусы ONEX">
          </div>
          <div class="bonus-hero-body">
            <h1>Твои бонусы</h1>
            <p class="sub">Бонусы и кэшбэк падают на бонусный баланс — отыгрывай их в играх ONEX или отменяй в профиле</p>

            <div class="balance-row-card">
              <div class="bal-left">
                <div class="bal-icon" style="padding:0;overflow:hidden;">
                  <img src="ny_bonus_card.jpg" alt="Реальный" class="bal-icon-ny-img">
                </div>
                <div class="bal-texts">
                  <span>Реальный</span>
                  <strong><span id="realBalanceTab">0.00</span> ₽</strong>
                </div>
              </div>
              <button class="btn-all" onclick="openDepositModal()">Пополнить</button>
            </div>

            <div class="balance-row-card">
              <div class="bal-left">
                <div class="bal-icon" style="padding:0;overflow:hidden;">
                  <img src="ny_bonus_star.jpg" alt="Бонусный" class="bal-icon-ny-img">
                </div>
                <div class="bal-texts">
                  <span>Бонусный</span>
                  <strong><span id="bonusBalanceTab">0.00</span> ₽</strong>
                </div>
              </div>
              <button class="btn-all" onclick="switchTab('profile'); setTimeout(()=>switchProfTab('bonuses'),60)">В профиль</button>
            </div>

            <div class="promo-input-box">
              <input type="text" id="promoInput" placeholder="Промокод (напр. ONEX)">
              <button class="promo-apply-btn" onclick="applyPromoCode()">Применить</button>
            </div>
            <div class="promo-msg" id="promoMsg"></div>
          </div>
        </div>

        <div class="personal-empty-box" id="personalBonusesBox">
          <h4>Бонусов пока нет</h4>
          <p>Активируй промокод, забери подарок дня в Адвент-календаре или участвуй в акциях ниже</p>
        </div>

        <div class="feature-banner" id="bonusesProphecyBanner" style="min-height:142px;">
          <img src="ny_prophecy.jpg" data-base="ny_prophecy" onerror="tryNextExt(this)" alt="Пророчество дня ONEX" class="fb-bg">
          <div class="fb-content">
            <span class="fb-badge" id="bonusesBuffPill">×2 XP сегодня</span>
            <h3 id="bonusesBuffTitle">Пророчество дня • Печать Ордена</h3>
            <p id="bonusesBuffDesc">Сегодняшний день активировал ускоренный опыт (XP) в играх ONEX до 00:00 МСК.</p>
          </div>
          <span class="mission-reward" style="position:relative;z-index:2;width:fit-content;">Сегодняшний день</span>
        </div>

        <div class="feature-banner" style="border-color:rgba(56,189,248,0.5);">
          <img src="ny_advent.jpg" data-base="ny_advent" onerror="tryNextExt(this)" alt="Адвент-календарь ONEX" class="fb-bg">
          <div class="fb-content">
            <h3>АДВЕНТ-КАЛЕНДАРЬ</h3>
          </div>
          <button class="fb-btn" onclick="openAdventModal()">Открыть календарь</button>
        </div>

        <div class="feature-banner">
          <img src="18.jpg" data-base="18" onerror="tryNextExt(this)" alt="Кэшбэк ONEX" class="fb-bg">
          <div class="fb-content">
            <h3>КЭШБЭК ДО 7% • ВЕЙДЖЕР x15</h3>
            <p id="cashbackBannerDesc">До 7% от чистого проигрыша по понедельникам. Падает на бонусный баланс с вейджером x15. Отыгрыш и отмена в Профиле → Бонусы.</p>
          </div>
          <div class="cashback-action-row">
            <span class="cashback-amt-pill" id="cashbackAmountPill">Накоплено: 35 ₽</span>
            <button class="fb-btn" id="claimCashbackBtn" onclick="claimMondayCashback()">Забрать</button>
          </div>
        </div>

        <div class="section-box">
          <div class="section-header">
            <div class="section-title">Бонусы к пополнению</div>
          </div>
          <div class="swipe-row" id="dailyBonusesRow"></div>
        </div>

        <div class="altar-banner">
          <div class="altar-banner-art">
            <img src="12.jpg" data-base="12" onerror="tryNextExt(this)" alt="Алтарь Рун">
          </div>
          <div class="altar-banner-body">
            <h3>Алтарь Рун — призы от 10.00 ₽ до 50.00 ₽</h3>
            <p>Собирай осколки за миссии и пополнения от 100 ₽, куй руны и проводи Ритуал на случайный приз <b>от 10.00 ₽ до 50.00 ₽</b> с копейками!</p>
            <div class="rune-mini-row">
              <div class="rune-mini-slot">Огонь</div>
              <div class="rune-mini-slot">Тень</div>
              <div class="rune-mini-slot">Кровь</div>
              <div class="rune-mini-slot">Бездна</div>
            </div>
            <button class="hero-btn gold-btn" onclick="openModal('altar')">Открыть Алтарь Рун</button>
          </div>
        </div>

        <div class="feature-banner">
          <img src="13.jpg" data-base="13" onerror="tryNextExt(this)" alt="Награды за миссии" class="fb-bg">
          <div class="fb-content">
            <h3>НАГРАДЫ ЗА МИССИИ</h3>
            <p>Выполняй миссии в играх и забирай награды с копейками + осколки рун</p>
          </div>
          <button class="fb-btn" onclick="openModal('missions')">Перейти</button>
        </div>

        <div class="feature-banner">
          <img src="7.jpg" data-base="7" onerror="tryNextExt(this)" alt="Турниры на 3 и 7 дней" class="fb-bg">
          <div class="fb-content">
            <span class="fb-badge">150–300 ₽</span>
            <h3>ТУРНИРЫ: ДЕНЬ И 3 ДНЯ</h3>
            <p>Участвуй в активных турнирах на 3 и 7 дней и борись за призовой фонд</p>
          </div>
          <button class="fb-btn" onclick="switchTab('tournaments')">Перейти</button>
        </div>

        <div class="terms-card" onclick="openModal('bonus_rules')">
          <h4>БОНУСНЫЕ УСЛОВИЯ</h4>
          <p>Как работает вейджер x15 / x20 и как отменить активный бонус в профиле</p>
          <span>Подробнее ▸</span>
        </div>

        <div class="faq-box">
          <h3>Частые вопросы</h3>

          <div class="faq-item acc-item">
            <button class="faq-q" onclick="toggleAcc(this)">
              <span>Как работает кэшбэк до 7% с вейджером x15?</span>
              <span class="acc-chev">▾</span>
            </button>
            <div class="acc-body"><div class="acc-inner">
              <div class="faq-a-content">После получения кэшбэк (до 7% по рангу) зачисляется на бонусный баланс с требованием отыгрыша <b>x15</b>. В разделе <b>Профиль → Бонусы</b> видно, сколько отыграно, сколько осталось, и там же можно отменить бонус.</div>
            </div></div>
          </div>

          <div class="faq-item acc-item">
            <button class="faq-q" onclick="toggleAcc(this)">
              <span>Что даёт Адвент-календарь?</span>
              <span class="acc-chev">▾</span>
            </button>
            <div class="acc-body"><div class="acc-inner">
              <div class="faq-a-content">Каждый новый день открывает бонус. При нажатии «Забрать» бонус активируется и сразу открывается страница пополнения.</div>
            </div></div>
          </div>
        </div>
      </section>

      <!-- =========================================================
           VIEW 3: ВКЛАДКА ТУРНИРЫ (ЖИВОЙ ТАЙМЕР + СОЗДАНИЕ ТУРНИРА)
           ========================================================= -->
      <section id="view-tournaments" class="page-view">
        <div class="tourn-create-card" id="tournCreateCard" style="display:none;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
            <h3 style="font-family:'Cinzel',serif;font-size:16px;color:var(--gold-bright);">Создать турнир</h3>
            <span style="font-size:11.5px;color:var(--text-muted);">Таймер запускается сразу</span>
          </div>
          <div class="tourn-create-grid">
            <div>
              <label class="set-field-label">Название турнира</label>
              <input type="text" class="set-input" id="createTournTitleInput" placeholder="Напр. Битва Гримуара">
            </div>
            <div>
              <label class="set-field-label">Игра</label>
              <select class="set-input" id="createTournGameSelect">
                <option value="Гримуар Затмения">Гримуар Затмения</option>
                <option value="Бездна (Краш)">Бездна (Краш)</option>
                <option value="Гримуар">Гримуар</option>
                <option value="Башня Теней">Башня Теней</option>
              </select>
            </div>
            <div>
              <label class="set-field-label">Фонд</label>
              <input type="text" class="set-input" id="createTournPrizeInput" value="250 ₽">
            </div>
            <div>
              <label class="set-field-label">Часов</label>
              <input type="number" class="set-input" id="createTournHoursInput" min="1" max="720" value="72">
            </div>
            <div>
              <button type="button" class="hero-btn gold-btn" style="padding:11px 16px;font-size:13px;" onclick="createCustomTournament()">+ Создать</button>
            </div>
          </div>
        </div>

        <div class="tourn-segment-wrap">
          <button class="tourn-seg-btn active" id="tSeg-active" onclick="setTournFilter('active')">
            <span class="live-dot"></span> Активные
          </button>
          <button class="tourn-seg-btn" id="tSeg-done" onclick="setTournFilter('done')">
            Завершённые
          </button>
        </div>

        <div id="tournamentsListContainer"></div>
      </section>

      <!-- =========================================================
           VIEW 4: ПРОФИЛЬ ИГРОКА
           ========================================================= -->
      <section id="view-profile" class="page-view">
        <div class="prof-header-card">
          <div class="prof-user-left">
            <div class="prof-avatar-wrap">
              <img src="19.jpg" data-base="19" onerror="tryNextExt(this)" alt="Рыцарь ONEX" class="prof-avatar-img">
              <img src="29.jpg" data-base="29" onerror="tryNextExt(this)" alt="Ранг" class="prof-rank-mini" id="profAvatarRankImg">
            </div>
            <div class="prof-user-meta" style="min-width:0;flex:1;">
              <h2 id="profNicknameDisplay" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:190px;">Игрок</h2>
              <div class="prof-id-row" onclick="copySimpleText(String(appState.publicId || appState.serverId || ''), 'ID скопирован')">
                <span id="profIdSpan">ID: —</span>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              </div>
            </div>
          </div>
          <button class="prof-logout-btn" id="profLogoutBtn" title="Выйти из профиля" aria-label="Выйти из профиля" onclick="logoutUser()" style="flex-shrink:0;width:auto;padding:0 11px;gap:6px;color:#fda4af;border-color:rgba(225,29,72,0.45);background:rgba(225,29,72,0.14);">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
            <span style="font-size:11.5px;font-weight:800;">Выйти</span>
          </button>
        </div>

        <div class="prof-subtabs">
          <button class="prof-subtab active" id="ptab-account" onclick="switchProfTab('account')">Аккаунт</button>
          <button class="prof-subtab" id="ptab-bonuses" onclick="switchProfTab('bonuses')">Бонусы</button>
          <button class="prof-subtab" id="ptab-payments" onclick="switchProfTab('payments')">Платежи</button>
          <button class="prof-subtab" id="ptab-withdraws" onclick="switchProfTab('withdraws')">Выводы</button>
          <button class="prof-subtab" id="ptab-games" onclick="switchProfTab('games')">Игры</button>
          <button class="prof-subtab" id="ptab-settings" onclick="switchProfTab('settings')">Настройки</button>
          <button class="prof-subtab" id="ptab-referrals" onclick="switchProfTab('referrals')">Реф. ссылка</button>
          <button class="prof-subtab" id="ptab-partners" onclick="switchProfTab('partners')">Партнёры</button>
        </div>

        <div class="prof-subview active" id="pview-account">
          <div class="prof-card acc-item open">
            <div class="prof-bal-head"><span>Мой баланс</span></div>
            <div class="prof-bal-val">
              <span><span id="profMainBalance">0.00</span> <span id="profBalCurrSym">₽</span></span>
              <button type="button" class="prof-bal-refresh-btn" title="Обновить баланс" onclick="refreshUserFromServer(); syncUI(); showTopRightToast('Баланс обновлён', 'Актуальные данные загружены')">↻</button>
            </div>
            <div class="prof-bal-actions">
              <button class="hero-btn green-btn" onclick="openDepositModal()">Пополнить</button>
              <button class="hero-btn dark-btn" onclick="openWithdrawModal()">Вывести</button>
            </div>
            <button class="prof-details-trigger" onclick="toggleAcc(this)">
              <span>Подробнее о балансе</span>
              <span class="acc-chev">▾</span>
            </button>
            <div class="acc-body"><div class="acc-inner">
              <div style="padding-top:11px;display:flex;flex-direction:column;gap:7px;font-size:12.5px;">
                <div style="display:flex;justify-content:space-between;color:var(--text-muted);">
                  <span>Основной (доступно к выводу)</span>
                  <strong style="color:#fff;"><span id="profRealSub">0.00</span> ₽</strong>
                </div>
                <div style="display:flex;justify-content:space-between;color:var(--text-muted);">
                  <span>Бонусный (требует отыгрыша)</span>
                  <strong style="color:var(--gold-bright);"><span id="profBonusSub">0.00</span> ₽</strong>
                </div>
              </div>
            </div></div>
          </div>

          <div class="prof-card">
            <div class="rank-card-head">
              <h4>Твой ранг</h4>
              <button class="btn-all" onclick="openModal('ranks')">Перейти к рангам ▸</button>
            </div>
            <div class="rank-card-body">
              <img src="29.jpg" data-base="29" onerror="tryNextExt(this)" alt="Послушник" class="rank-emblem-lg" id="profRankEmblemLg">
              <div class="rank-prog-wrap">
                <div class="rank-name-row" id="profRankName">Послушник</div>
                <div class="xp-bar-track"><div class="xp-bar-fill" id="profXpFill" style="width: 0%;"></div></div>
                <div class="xp-nums">
                  <span style="color:var(--gold-bright);" id="profXpCur">0 XP</span>
                  <span id="profXpNext">10 000 XP</span>
                </div>
              </div>
            </div>
          </div>

          <div class="prof-card">
            <h4 style="font-family:'Cinzel',serif;font-size:15px;color:#fff;margin-bottom:8px;">Статистика</h4>
            <div class="stat-list-row">
              <div class="stat-list-info"><strong id="statGamesCount">0</strong><span>Всего игр</span></div>
            </div>
            <div class="stat-list-row">
              <div class="stat-list-info"><strong id="statTotalWonVal">0.00 ₽</strong><span>Выиграно за всё время</span></div>
            </div>
            <div class="stat-list-row">
              <div class="stat-list-info"><strong id="statTournCount">2</strong><span>Участий в турнирах</span></div>
            </div>
          </div>
        </div>

        <div class="prof-subview" id="pview-bonuses">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
            <h3 style="font-family:'Cinzel',serif;font-size:16px;color:#fff;">Бонусы и кэшбэк</h3>
            <button class="btn-all" onclick="switchTab('bonuses')">Все акции</button>
          </div>
          <div id="profActiveBonusesList"></div>
        </div>

        <div class="prof-subview" id="pview-payments">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
            <h3 style="font-family:'Cinzel',serif;font-size:16px;color:#fff;">Мои платежи</h3>
            <button class="btn-all" onclick="openDepositModal()">+ Пополнить</button>
          </div>
          <div id="paymentsHistoryList"></div>
        </div>

        <div class="prof-subview" id="pview-withdraws">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
            <h3 style="font-family:'Cinzel',serif;font-size:16px;color:#fff;">Выводы</h3>
            <button class="btn-all" onclick="openWithdrawModal()">Создать вывод</button>
          </div>
          <div id="withdrawsHistoryList"></div>
        </div>

        <div class="prof-subview" id="pview-games">
          <h3 style="font-family:'Cinzel',serif;font-size:16px;color:#fff;margin-bottom:10px;">Мои игры</h3>
          <div id="gamesHistoryList"></div>
        </div>

        <div class="prof-subview" id="pview-settings">
          <div class="prof-card">
            <h4 style="font-family:'Cinzel',serif;font-size:14.5px;color:var(--gold-bright);margin-bottom:12px;">Персональные данные</h4>
            <label class="set-field-label">Никнейм</label>
            <input type="text" class="set-input" id="setNickInput" value="Kain_77">
            <button class="hero-btn gold-btn" style="padding:10px;font-size:13px;" onclick="saveProfileSettings()">Сохранить изменения</button>
          </div>
          <div class="prof-card" style="display:flex;align-items:center;justify-content:space-between;">
            <div>
              <strong style="display:block;font-size:13.5px;color:#fff;">Звуки игры</strong>
              <span style="font-size:11.5px;color:var(--text-muted);">Влияет на кнопки ставок и забора</span>
            </div>
            <input type="checkbox" id="soundSwitch" checked onchange="toggleSoundPref(this.checked)">
          </div>
        </div>

        <div class="prof-subview" id="pview-referrals">
          <div class="prof-card">
            <h4 style="font-family:'Cinzel',serif;font-size:16px;color:var(--gold-bright);margin-bottom:6px;">Твоя реферальная ссылка</h4>
            <p style="font-size:12.5px;color:#d6cee8;margin-bottom:10px;line-height:1.45;" id="refModeDesc">
              Приглашай друзей по личной ссылке и получай награды за каждого активного игрока!
            </p>
            <div style="background:rgba(139,92,246,0.12);border:1px solid rgba(229,184,92,0.35);border-radius:12px;padding:10px 12px;margin-bottom:12px;font-size:12px;line-height:1.5;color:#ede9fe;">
              <strong style="color:var(--gold-bright);display:block;margin-bottom:4px;">Подарки по реферальной ссылке:</strong>
              • <b>Другу при регистрации:</b> +10 ₽ на бонусный баланс (вейджер x15) + 1 осколок руны после первого депозита.<br>
              • <b>Тебе за каждого реферала:</b> 10% от депозита друга (или твой партнёрский % сразу на реал) + 1 осколок руны.
            </div>
            <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px;">
              <input type="text" class="set-input" id="profRefLinkInput" readonly style="margin-bottom:0;font-size:12px;" value="">
              <button class="btn-all" style="padding:10px 12px;white-space:nowrap;" onclick="copyRefLink()">Копировать</button>
            </div>
            <div class="tourn-meta-2" style="margin-bottom:12px;">
              <div class="tourn-meta-box"><strong id="profRefCount">0</strong><span>засчитано рефералов</span></div>
              <div class="tourn-meta-box"><strong id="profRefEarned" style="color:#4ade80;">0.00 ₽</strong><span>заработано</span></div>
            </div>
            <div style="padding:10px 12px;border-radius:11px;background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.35);font-size:11.5px;color:#fde68a;line-height:1.45;">
              <b>Важное условие:</b> реферал засчитывается в статистику и активирует подарки <b>только после того</b>, как приглашённый человек совершил минимальный депозит — <b>от 50 ₽</b> или <b>от 2$</b>.
            </div>
          </div>
        </div>

        <div class="prof-subview" id="pview-partners">
          <div class="prof-card">
            <h4 style="font-family:'Cinzel',serif;font-size:16px;color:var(--gold-bright);margin-bottom:8px;">ONEX Partners</h4>
            <p style="font-size:12.5px;color:#d6cee8;line-height:1.5;margin-bottom:12px;">
              Подать заявку могут владельцы Telegram-каналов, стримеры, админы комьюнити, а также <b>постоянные активные игроки ONEX</b>.
            </p>
            <div style="background:rgba(139,92,246,0.12);border:1px solid var(--border-rune);border-radius:12px;padding:11px 13px;margin-bottom:13px;font-size:12px;line-height:1.55;color:#ede9fe;">
              <strong style="color:var(--gold-bright);display:block;margin-bottom:5px;">Преимущества партнёрки ONEX:</strong>
              • <b>Повышенный % с депозитов</b> приглашённых игроков сразу на <b>реальный баланс</b> (без вейджера).<br>
              • <b>Именной промокод</b> для твоих друзей и аудитории.<br>
              • <b>Приоритетные выплаты</b> и личная связь с куратором.<br>
              • <b>Индивидуальные бонусы</b> и закрытые акции для постоянных игроков-партнёров.
            </div>
            <div id="partnerStatusBox" style="margin-bottom:12px;"></div>
            <button class="hero-btn gold-btn" onclick="openPartnerBotCheck()">Подать заявку в ONEX Partners</button>
          </div>
        </div>
      </section>
    </div>
  </div>

  <!-- FLOATING SUPPORT CHAT BUBBLE -->
  <button class="support-fab" aria-label="Чат поддержки" onclick="openChat()">
    <img src="ny_support.jpg" alt="Поддержка">
    <span class="support-fab-dot"></span>
  </button>

  <!-- BOTTOM FIXED HOTBAR -->
  <nav class="bottom-hotbar">
    <button class="nav-tab active" id="nav-home" onclick="switchTab('home')">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3L2 12h3v8h6v-6h2v6h6v-8h3L12 3z"/></svg>
      <span>Главная</span>
    </button>
    <button class="nav-tab" id="nav-bonuses" onclick="switchTab('bonuses')">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M20 7h-2.18A3 3 0 0 0 15 3a2.99 2.99 0 0 0-3 2.68A2.99 2.99 0 0 0 9 3a3 3 0 0 0-2.82 4H4c-1.1 0-2 .9-2 2v3h20V9c0-1.1-.9-2-2-2zm-11-2a1 1 0 0 1 1 1v1H9a1 1 0 0 1 0-2zm6 0a1 1 0 0 1 0 2h-1V6a1 1 0 0 1 1-1zM3 14v5c0 1.1.9 2 2 2h6v-7H3zm10 0v7h6c1.1 0 2-.9 2-2v-5h-8z"/></svg>
      <span>Бонусы</span>
    </button>
    <div class="nav-center-wrap">
      <button class="nav-center-plus" title="Пополнить баланс" onclick="openDepositModal()">+</button>
    </div>
    <button class="nav-tab" id="nav-tournaments" onclick="switchTab('tournaments')">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M6 2h12v6a6 6 0 0 1-12 0V2zm-4 2h3v4a3 3 0 0 1-3-3V4zm17 0h3v1a3 3 0 0 1-3 3V4zm-8 10h2v4h4v2H7v-2h4v-4z"/></svg>
      <span>Турниры</span>
      <span class="badge-count" id="navTournBadge" style="top:2px; right:12px;">2</span>
    </button>
    <button class="nav-tab" id="nav-profile" onclick="switchTab('profile')">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 12a5 5 0 1 0-5-5 5 5 0 0 0 5 5zm0 2c-3.33 0-10 1.67-10 5v3h20v-3c0-3.33-6.67-5-10-5z"/></svg>
      <span>Профиль</span>
    </button>
  </nav>

</div>

<!-- SUPPORT CHAT -->
<div class="chat-backdrop" id="chatBackdrop" onclick="closeChat()">
  <div class="chat-window" onclick="event.stopPropagation()">
    <div class="chat-head">
      <div class="chat-bot-id">
        <div class="chat-avatar">
          <img src="ny_support.jpg" alt="Поддержка ONEX">
        </div>
        <div class="chat-bot-meta">
          <strong>Поддержка ONEX</strong>
          <span>Онлайн</span>
        </div>
      </div>
      <button class="modal-close" onclick="closeChat()">×</button>
    </div>
    <div class="chat-messages" id="chatMessages"></div>
    <div class="chat-quick-bar">
      <button class="chat-q-btn" onclick="sendQuickChat('Как пополнить баланс?')">Пополнение</button>
      <button class="chat-q-btn" onclick="sendQuickChat('Сколько ждать вывод?')">Вывод</button>
      <button class="chat-q-btn" onclick="sendQuickChat('Как отыграть бонус и кэшбэк?')">Вейджер</button>
      <button class="chat-q-btn" onclick="sendQuickChat('Хочу в партнёрку')">Партнёрка</button>
    </div>
    <form class="chat-input-bar" onsubmit="handleChatSubmit(event)">
      <input type="text" id="chatInput" placeholder="Напиши сообщение..." autocomplete="off">
      <button type="submit" class="chat-send-btn" aria-label="Отправить">➤</button>
    </form>
  </div>
</div>

<!-- MODAL SHEET -->
<div class="modal-backdrop" id="modalBackdrop" onclick="closeModal()">
  <div class="modal-sheet" onclick="event.stopPropagation()">
    <div class="sheet-handle"></div>
    <div class="modal-header">
      <h3 id="modalTitle">ONEX</h3>
      <button class="modal-close" onclick="closeModal()">×</button>
    </div>
    <div class="modal-body" id="modalBody"></div>
  </div>
</div>

<!-- TOAST -->
<div class="toast-top-right" id="successToast">
  <div class="toast-icon">✓</div>
  <div class="toast-text">
    <strong>ONEX</strong>
    <span id="toastMessage">Готово</span>
  </div>
</div>

<!-- CONFIRM PAY -->
<div class="confirm-overlay" id="confirmPayOverlay">
  <div class="confirm-card">
    <h4>Вы точно оплатили?</h4>
    <p>Подтвердите, что перевод отправлен по указанным реквизитам.</p>
    <div class="confirm-actions">
      <button class="btn-all" style="padding:11px;font-size:13px;" onclick="closeConfirmPay()">Назад</button>
      <button class="hero-btn gold-btn" style="padding:11px;font-size:13px;" onclick="confirmPaidYes()">Да, оплатил</button>
    </div>
  </div>
</div>

<!-- CRAFT REVEAL -->
<div class="craft-reveal-overlay" id="craftRevealOverlay" onclick="closeCraftReveal()">
  <div class="craft-reveal-card" onclick="event.stopPropagation()" id="craftRevealCard"></div>
</div>

<!-- WINTER CHEST MINI WIN POPUP -->
<div class="chest-win-overlay" id="chestWinOverlay" onclick="closeChestWinPopup()">
  <div class="chest-win-card" id="chestWinCard" onclick="event.stopPropagation()"></div>
</div>

<script>
  const exts = ['jpg', 'png', 'jpeg', 'webp'];
  function tryNextExt(img) {
    const base = img.getAttribute('data-base');
    let tried = parseInt(img.getAttribute('data-tried') || '0', 10) + 1;
    if (tried >= exts.length) return;
    img.setAttribute('data-tried', tried);
    let idx = (parseInt(img.getAttribute('data-ext-idx') || '0', 10) + 1) % exts.length;
    img.setAttribute('data-ext-idx', idx);
    img.src = base + '.' + exts[idx];
  }

  function scrollTrackBy(id, px) {
    const el = document.getElementById(id);
    if (el) el.scrollBy({ left: px, behavior: 'smooth' });
  }

  const DEFAULT_STATE = {
    nickname: 'Kain_77',
    publicId: null,
    realBalance: 0,
    bonusBalance: 0,
    wagerRequired: 0,
    wagerProgress: 0,
    spins: 1,
    usedBonuses: [],
    personalOffers: [],
    usedPromos: [],
    activeBonuses: [],
    lastCashbackDate: '',
    purchasedChestKeys: 0,
    lastChestOpenDate: '',
    adventStreak: 0,
    adventLastDate: '',
    joinedTournaments: [],
    loggedIn: false,
    soundEnabled: true,
    notifications: [],
    xp: 0,
    runeCounts: { fire: 0, shadow: 0, blood: 0, abyss: 0 },
    sessionToken: '',
    referralsCount: 0,
    refEarned: 0,
    partnerPct: 0,
    gamesPlayed: 0,
    totalWon: 0,
    missions: { crashBets: 0, crashDone: false, minerRounds: 0, minerDone: false, depDone: false },
    payments: [],
    withdrawals: []
  };

  let appState = Object.assign({}, DEFAULT_STATE);
  try {
    const saved = JSON.parse(localStorage.getItem('onex_state_v3') || 'null');
    if (saved) appState = Object.assign({}, DEFAULT_STATE, saved);
  } catch (e) {}

  function saveState() {
    try {
      localStorage.setItem('onex_state_v3', JSON.stringify(appState));
      localStorage.setItem('eclipse_grimoire_balance', String(Math.max(0, Math.round(Number(appState.realBalance || 0) * 100) / 100)));
    } catch (e) {}
    if (appState.sessionToken) {
      try { localStorage.setItem('onex_session_token', appState.sessionToken); } catch (e) {}
    }
    window.dispatchEvent(new CustomEvent('onex:balance-sync', { detail: { balance: Number(appState.realBalance || 0) } }));
  // ===== SAFE FALLBACK HANDLERS FOR ALL UI BUTTONS =====
  if (typeof showTopRightToast !== 'function') {
    window.showTopRightToast = function showTopRightToast(title, msg, isErr) {
      const toast = document.getElementById('successToast');
      const strongEl = toast ? toast.querySelector('strong') : null;
      const msgEl = document.getElementById('toastMessage');
      if (strongEl && title) strongEl.textContent = title;
      if (msgEl) msgEl.textContent = msg || '';
      if (!toast) {
        alert((title ? title + ': ' : '') + (msg || ''));
        return;
      }
      toast.style.borderColor = isErr ? 'rgba(239,68,68,0.75)' : 'rgba(34,197,94,0.65)';
      toast.classList.add('show');
      clearTimeout(window._toastTimer);
      window._toastTimer = setTimeout(() => toast.classList.remove('show'), 3200);
    };
  }

  if (typeof requireAuth !== 'function') {
    window.requireAuth = function requireAuth(actionLabel) {
      if (appState && appState.loggedIn) return true;
      showTopRightToast('Требуется вход', 'Войдите или зарегистрируйтесь (' + (actionLabel || 'ONEX') + ')', true);
      if (typeof openAuthModal === 'function') openAuthModal('login');
      return false;
    };
  }

  if (typeof syncUI !== 'function') {
    window.syncUI = function syncUI() {
      if (typeof syncAuthHeader === 'function') syncAuthHeader();
      const isUsd = appState && appState.displayCurrency === 'USD';
      const rate = 74.67;
      const realRub = Number((appState && appState.realBalance) || 0);
      const bonusRub = Number((appState && appState.bonusBalance) || 0);
      const totalRub = realRub + bonusRub;
      const dispTotal = isUsd ? (totalRub / rate).toFixed(2) : totalRub.toFixed(2);
      const sym = isUsd ? '$' : '₽';

      const balAmt = document.getElementById('balanceAmount');
      const balSym = document.getElementById('balCurrSym');
      const optRub = document.getElementById('currOptRub');
      const optUsd = document.getElementById('currOptUsd');
      if (balAmt) balAmt.textContent = dispTotal;
      if (balSym) balSym.textContent = sym;
      if (optRub) optRub.classList.toggle('active', !isUsd);
      if (optUsd) optUsd.classList.toggle('active', isUsd);

      const rTab = document.getElementById('realBalanceTab');
      const bTab = document.getElementById('bonusBalanceTab');
      if (rTab) rTab.textContent = realRub.toFixed(2);
      if (bTab) bTab.textContent = bonusRub.toFixed(2);

      const pMain = document.getElementById('profMainBalance');
      const pSym = document.getElementById('profBalCurrSym');
      const pReal = document.getElementById('profRealSub');
      const pBonus = document.getElementById('profBonusSub');
      const pNick = document.getElementById('profNicknameDisplay');
      const pNickInp = document.getElementById('setNickInput');
      if (pMain) pMain.textContent = dispTotal;
      if (pSym) pSym.textContent = sym;
      if (pReal) pReal.textContent = realRub.toFixed(2);
      if (pBonus) pBonus.textContent = bonusRub.toFixed(2);
      if (pNick && appState.nickname) pNick.textContent = appState.nickname;
      if (pNickInp && document.activeElement !== pNickInp && appState.nickname) pNickInp.value = appState.nickname;

      const spinsBadge = document.getElementById('spinsLeftBadge');
      if (spinsBadge) spinsBadge.textContent = String(Math.max(0, Number((appState && appState.spins) || 0)));

      if (typeof updateRankUI === 'function') updateRankUI();
      if (typeof updateRealProfileMeta === 'function') updateRealProfileMeta();
      if (typeof updateNotifBadge === 'function') updateNotifBadge();
      if (typeof renderProfActiveBonuses === 'function') renderProfActiveBonuses();
    };
  }

  if (typeof switchTab !== 'function') {
    window.switchTab = function switchTab(tabName) {
      if ((tabName === 'profile' || tabName === 'tournaments') && !requireAuth(tabName === 'profile' ? 'Профиль' : 'Турниры')) {
        return;
      }
      const views = ['home', 'bonuses', 'tournaments', 'profile'];
      views.forEach(v => {
        const sec = document.getElementById('view-' + v);
        if (sec) sec.classList.toggle('active', v === tabName);
        const navBtn = document.getElementById('nav-' + v);
        if (navBtn) navBtn.classList.toggle('active', v === tabName);
      });
      if (tabName === 'profile') {
        if (typeof refreshUserFromServer === 'function') refreshUserFromServer();
        syncUI();
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
  }

  if (typeof switchProfTab !== 'function') {
    window.switchProfTab = function switchProfTab(subKey) {
      const tabs = ['account', 'bonuses', 'payments', 'withdraws', 'games', 'settings', 'referrals', 'partners'];
      tabs.forEach(k => {
        const b = document.getElementById('ptab-' + k);
        if (b) b.classList.toggle('active', k === subKey);
        const v = document.getElementById('pview-' + k);
        if (v) v.classList.toggle('active', k === subKey);
      });
      if (subKey === 'bonuses' && typeof renderProfActiveBonuses === 'function') renderProfActiveBonuses();
    };
  }

  if (typeof scrollToEl !== 'function') {
    window.scrollToEl = function scrollToEl(elId) {
      const el = document.getElementById(elId);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
  }

  if (typeof toggleAcc !== 'function') {
    window.toggleAcc = function toggleAcc(btnOrItem) {
      const item = (btnOrItem && btnOrItem.classList && btnOrItem.classList.contains('acc-item'))
        ? btnOrItem
        : (btnOrItem && btnOrItem.closest ? btnOrItem.closest('.acc-item') : null);
      if (item) item.classList.toggle('open');
    };
  }

  if (typeof enterGameGuarded !== 'function') {
    window.enterGameGuarded = function enterGameGuarded(url, title) {
      if (!requireAuth(title || 'Игра')) return;
      try {
        localStorage.setItem('eclipse_grimoire_balance', String(Math.max(0, Number(appState.realBalance || 0))));
      } catch (_) {}
      window.location.href = url;
    };
  }

  if (typeof appendChatMsg !== 'function') {
    window.appendChatMsg = function appendChatMsg(sender, htmlText) {
      const box = document.getElementById('chatMessages');
      if (!box) return;
      const row = document.createElement('div');
      row.className = 'msg-row ' + (sender === 'user' ? 'user' : 'bot');
      const now = new Date();
      const tm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
      row.innerHTML = `<div class="msg-bubble">${htmlText}</div><div class="msg-time">${tm}</div>`;
      box.appendChild(row);
      box.scrollTop = box.scrollHeight;
    };
  }

  if (typeof openChat !== 'function') {
    window.openChat = function openChat() {
      const bd = document.getElementById('chatBackdrop');
      if (!bd) return;
      const box = document.getElementById('chatMessages');
      if (box && box.childElementCount === 0) {
        appendChatMsg('bot', 'Привет! Это чат поддержки <b>ONEX</b>. Задай вопрос по пополнению, выводу, вейджеру или партнёрке.');
      }
      bd.classList.add('open');
      if (appState && appState.loggedIn && appState.sessionToken && typeof apiCall === 'function') {
        apiCall('/api/support/messages').then(d => {
          if (d && d.ok && Array.isArray(d.messages) && d.messages.length && box) {
            box.innerHTML = '';
            d.messages.forEach(m => {
              appendChatMsg(m.sender === 'user' ? 'user' : 'bot', String(m.message || '').replace(/</g, '&lt;'));
            });
          }
        }).catch(() => {});
      }
    };
  }

  if (typeof closeChat !== 'function') {
    window.closeChat = function closeChat() {
      const bd = document.getElementById('chatBackdrop');
      if (bd) bd.classList.remove('open');
    };
  }

  if (typeof sendQuickChat !== 'function') {
    window.sendQuickChat = function sendQuickChat(text) {
      if (!text) return;
      appendChatMsg('user', text);
      if (appState && appState.loggedIn && appState.sessionToken && typeof apiCall === 'function') {
        apiCall('/api/support/message', { message: text }).catch(() => {});
      }
      setTimeout(() => {
        appendChatMsg('bot', 'Приняли ваш запрос: «' + text + '». Минимальный депозит — 100 ₽, по всем спорным вопросам пишите сюда ваш ID.');
      }, 250);
    };
  }

  if (typeof handleChatSubmit !== 'function') {
    window.handleChatSubmit = function handleChatSubmit(ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      const inp = document.getElementById('chatInput');
      if (!inp) return;
      const txt = inp.value.trim();
      if (!txt) return;
      inp.value = '';
      sendQuickChat(txt);
    };
  }

  if (typeof applyPromoCode !== 'function') {
    window.applyPromoCode = async function applyPromoCode() {
      if (!requireAuth('Промокод')) return;
      const inp = document.getElementById('promoInput');
      const msgEl = document.getElementById('promoMsg');
      const code = String((inp && inp.value) || '').trim().toUpperCase();
      if (!code) {
        if (msgEl) msgEl.textContent = 'Введите промокод';
        return;
      }
      const r = await apiCall('/api/promo/redeem', { code });
      if (!r || !r.ok) {
        const errTxt = (r && r.error) || 'Промокод не найден';
        if (msgEl) msgEl.textContent = errTxt;
        showTopRightToast('Промокод', errTxt, true);
        return;
      }
      if (r.user) {
        appState.realBalance = Number(r.user.realBalance || 0);
        appState.bonusBalance = Number(r.user.bonusBalance || 0);
        appState.wagerRequired = Number(r.user.wagerRequired || 0);
        appState.spins = Number(r.user.spins || appState.spins);
      }
      saveState();
      if (msgEl) msgEl.textContent = r.message || 'Промокод активирован!';
      showTopRightToast('Промокод', r.message || 'Награда начислена!');
    };
  }

  if (typeof saveProfileSettings !== 'function') {
    window.saveProfileSettings = async function saveProfileSettings() {
      const inp = document.getElementById('setNickInput');
      const nick = String((inp && inp.value) || '').trim();
      if (nick.length < 2) {
        showTopRightToast('Никнейм', 'Введите ник от 2 символов', true);
        return;
      }
      appState.nickname = nick;
      if (appState.loggedIn && appState.sessionToken && typeof apiCall === 'function') {
        await apiCall('/api/profile/update', { nickname: nick });
      }
      saveState();
      showTopRightToast('Сохранено', 'Никнейм обновлён: ' + nick);
    };
  }

  if (typeof copySimpleText !== 'function') {
    window.copySimpleText = function copySimpleText(txt, toastLabel) {
      if (!txt || txt === '—') return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(String(txt)).catch(() => {});
      }
      showTopRightToast(toastLabel || 'Скопировано', String(txt));
    };
  }

  if (typeof copyRefLink !== 'function') {
    window.copyRefLink = function copyRefLink() {
      const inp = document.getElementById('profRefLinkInput');
      const val = (inp && inp.value) || window.location.href;
      copySimpleText(val, 'Ссылка скопирована');
    };
  }

  if (typeof closeConfirmPay !== 'function') {
    window.closeConfirmPay = function closeConfirmPay() {
      const ov = document.getElementById('confirmPayOverlay');
      if (ov) ov.classList.remove('open');
    };
  }

  if (typeof confirmPaidYes !== 'function') {
    window.confirmPaidYes = function confirmPaidYes() {
      closeConfirmPay();
      if (typeof refreshUserFromServer === 'function') refreshUserFromServer();
      showTopRightToast('Проверка оплаты', 'Проверяем статус перевода...');
    };
  }

  if (typeof setTournFilter !== 'function') {
    window.setTournFilter = function setTournFilter(mode) {
      ['active', 'done'].forEach(k => {
        const b = document.getElementById('tSeg-' + k);
        if (b) b.classList.toggle('active', k === mode);
      });
    };
  }

  if (typeof createCustomTournament !== 'function') {
    window.createCustomTournament = function createCustomTournament() {
      showTopRightToast('Турниры', 'Управление турнирами доступно через сервер/админку');
    };
  }

  if (typeof syncUI === 'function') syncUI();
  }

  function toggleCurrencyDropdown(ev) {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    const dd = document.getElementById('currDropdown');
    if (dd) dd.classList.toggle('open');
  }
  function setDisplayCurrency(curr) {
    appState.displayCurrency = (curr === 'USD') ? 'USD' : 'RUB';
    const dd = document.getElementById('currDropdown');
    if (dd) dd.classList.remove('open');
    saveState();
    showTopRightToast('Валюта баланса', appState.displayCurrency === 'USD' ? 'Отображение в $ (ставки в играх в ₽)' : 'Отображение в ₽');
  }
  document.addEventListener('click', () => {
    const dd = document.getElementById('currDropdown');
    if (dd) dd.classList.remove('open');
  });

  // ===== CACTUSPAY DEPOSIT MODAL (ONEX DARK FANTASY / NY STYLE) =====
  // Popular payment methods supported by CactusPay with existing art assets ('23', '26', '28')
  const PAY_METHODS = [
    { id: 'link_tbank', name: 'Т-Банк', cactusMethod: 'link_tbank', min: 100, unit: '₽', rec: true, soon: false, img: '23', label: 'Т-Банк' },
    { id: 'link_vtb', name: 'ВТБ', cactusMethod: 'link_vtb', min: 100, unit: '₽', rec: true, soon: false, img: '26', label: 'ВТБ' },
    { id: 'link_sber', name: 'Сбербанк', cactusMethod: 'link_sber', min: 100, unit: '₽', rec: false, soon: false, img: '23', label: 'Сбербанк' },
    { id: 'card', name: 'Банковская карта', cactusMethod: 'card', min: 100, unit: '₽', rec: false, soon: false, img: '26', label: 'Карта' },
    { id: 'sbp', name: 'СБП', cactusMethod: 'sbp', min: 100, unit: '₽', rec: false, soon: false, img: '23', label: 'СБП' },
    { id: 'usdt-trc20', name: 'Криптовалюта', cactusMethod: 'usdt-trc20', min: 100, unit: '₽', rec: false, soon: false, img: '28', label: 'Крипта' }
  ];

  function getMethodById(id) {
    return PAY_METHODS.find(m => m.id === id) || PAY_METHODS[0];
  }

  const DEPOSIT_BONUSES = [
    { id: 'welcome100', title: '+100% к первому депозиту', short: 'Мин. депозит 100 ₽ • +1 осколок руны', percent: 100, minDep: 100, maxBonus: 5000, wager: 'x3', payout: 'x2', img: '2.jpg', imgBase: '2', badge: 'Приветственный' },
    { id: 'daily10', title: '+10% к депозиту дня', short: 'Мин. депозит 100 ₽ • Вейджер x1', percent: 10, minDep: 100, maxBonus: 1500, wager: 'x1', payout: 'x1', img: '16.jpg', imgBase: '16', badge: 'Сегодня' }
  ];

  function getAvailableBonuses() {
    return DEPOSIT_BONUSES.filter(b => !appState.usedBonuses.includes(b.id));
  }

  function rollPayOffset() {
    return 1 + Math.floor(Math.random() * 9); // +1..+9 RUB non-round offset to distinguish transfer
  }

  let depState = {
    step: 1,
    methodId: 'link_tbank',
    amount: 500,
    uniqueOffset: rollPayOffset(),
    useUniqueOffset: true,
    bonusToggle: true,
    selectedBonusId: null,
    promoOpen: false,
    orderId: '',
    paySecs: 900,
    loaderTimeout: null,
    appliedPromoCode: null,
    appliedPromoPct: 0,
    submittingCactus: false
  };

  function getFinalPayAmount() {
    const base = Math.max(0, Number(depState.amount || 0));
    if (base <= 0) return 0;
    return depState.useUniqueOffset ? (base + Number(depState.uniqueOffset || 3)) : base;
  }

  function toggleUniqueOffset() {
    depState.useUniqueOffset = !depState.useUniqueOffset;
    if (depState.useUniqueOffset && !depState.uniqueOffset) {
      depState.uniqueOffset = rollPayOffset();
    }
    refreshDepositView();
  }

  function getClientDailyOffers() {
    const key = getMskDateKey();
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
      hash = ((hash << 5) - hash) + key.charCodeAt(i);
      hash |= 0;
    }
    const idx = Math.abs(hash);
    const pctList = [
      { id: 'daily_pct_1', title: '+10% к депозиту дня', percent: 10, minDep: 100, maxBonus: 1500, wager: 'x15', badge: 'Обновление дня', img: '16.jpg', imgBase: '16', bonusSpins: 0 },
      { id: 'daily_pct_2', title: '+7% к депозиту дня', percent: 7, minDep: 100, maxBonus: 1200, wager: 'x15', badge: 'Обновление дня', img: '16.jpg', imgBase: '16', bonusSpins: 1 },
      { id: 'daily_pct_3', title: '+15% к депозиту дня', percent: 15, minDep: 100, maxBonus: 2000, wager: 'x15', badge: 'Обновление дня', img: '16.jpg', imgBase: '16', bonusSpins: 0 }
    ];
    const shardList = [
      { id: 'daily_sh_3', title: 'Пополни от 100 ₽ → 3 осколка рун', percent: 0, minDep: 100, maxBonus: 0, wager: '—', badge: 'Дар дня', img: '12.jpg', imgBase: '12', bonusSpins: 3 },
      { id: 'daily_sh_5', title: 'Пополни от 100 ₽ → 5 осколков рун', percent: 0, minDep: 100, maxBonus: 0, wager: '—', badge: 'Дар дня', img: '12.jpg', imgBase: '12', bonusSpins: 5 },
      { id: 'daily_sh_10', title: 'Пополни от 100 ₽ → 10 осколков рун', percent: 0, minDep: 100, maxBonus: 0, wager: '—', badge: 'Дар дня', img: '12.jpg', imgBase: '12', bonusSpins: 10 }
    ];
    return [pctList[idx % pctList.length], shardList[(idx >> 1) % shardList.length]];
  }

  function getAllSelectableBonuses() {
    const personal = Array.isArray(appState.personalOffers) ? appState.personalOffers : [];
    const combined = [...personal, ...DEPOSIT_BONUSES, ...getClientDailyOffers()];
    return combined.filter(b => !appState.usedBonuses.includes(b.id));
  }

  function openDepositModal(preselectBonusId) {
    if (!requireAuth('Пополнение')) return;
    depState.uniqueOffset = rollPayOffset();
    depState.useUniqueOffset = true;
    const avail = getAllSelectableBonuses();
    if (preselectBonusId && avail.some(b => b.id === preselectBonusId)) {
      depState.selectedBonusId = preselectBonusId;
      depState.bonusToggle = true;
      depState.step = 2;
      const bObj = avail.find(b => b.id === preselectBonusId);
      depState.amount = Math.max(100, Number(bObj.minDep || 100));
    } else {
      depState.step = 1;
      depState.amount = 500;
      depState.selectedBonusId = avail.length ? avail[0].id : null;
    }
    depState.promoOpen = false;
    depState.submittingCactus = false;
    openModal('deposit');
  }

  function selectPayMethod(id) {
    const m = getMethodById(id);
    if (!m || m.soon) {
      showTopRightToast('Скоро', (m ? m.name : 'Способ') + ' скоро станет доступен', true);
      return;
    }
    depState.methodId = m.id;
    depState.uniqueOffset = rollPayOffset();
    depState.useUniqueOffset = true;
    depState.amount = 500;
    const avail = getAllSelectableBonuses();
    if (!depState.selectedBonusId && avail.length) {
      depState.selectedBonusId = avail[0].id;
    }
    depState.step = 2;
    refreshDepositView();
  }

  function backToMethods() {
    depState.step = 1;
    refreshDepositView();
  }

  function toggleDepBonusSwitch() {
    depState.bonusToggle = !depState.bonusToggle;
    refreshDepositView();
  }

  function pickDepBonusCard(id) {
    if (!depState.bonusToggle) depState.bonusToggle = true;
    depState.selectedBonusId = id;
    refreshDepositView();
  }

  function calcDepBonus(amt) {
    let base = 0;
    if (depState.bonusToggle && depState.selectedBonusId) {
      const bObj = getAllSelectableBonuses().find(b => b.id === depState.selectedBonusId);
      if (bObj && amt >= Number(bObj.minDep || 100)) {
        if (Number(bObj.fixedRub || 0) > 0) {
          base = Number(bObj.fixedRub || 0);
        } else {
          base = Math.min(Math.round(amt * Number(bObj.percent || 0) / 100), Number(bObj.maxBonus || 5000));
        }
      }
    }
    if (depState.appliedPromoCode && depState.appliedPromoPct > 0) {
      base += Math.round(amt * depState.appliedPromoPct / 100);
    }
    return base;
  }

  async function applyDepositPromo() {
    const inp = document.getElementById('depPromoInput');
    const code = String((inp && inp.value) || '').trim().toUpperCase();
    if (!code) {
      showTopRightToast('Введите промокод', 'Укажите промокод на пополнение', true);
      return;
    }
    if (!appState.sessionToken) {
      showTopRightToast('Требуется вход', 'Войдите в аккаунт', true);
      return;
    }
    const r = await apiCall('/api/promo/redeem', { code });
    if (!r || !r.ok) {
      showTopRightToast('Ошибка промокода', (r && r.error) || 'Промокод не найден', true);
      return;
    }
    if (r.isDepositPromo) {
      depState.appliedPromoCode = r.code || code;
      depState.appliedPromoPct = Number(r.percent || 0);
      showTopRightToast('Промокод применён', `+${depState.appliedPromoPct}% к этому пополнению!`);
      refreshDepositView();
    } else {
      if (r.user) {
        appState.realBalance = Number(r.user.realBalance || 0);
        appState.bonusBalance = Number(r.user.bonusBalance || 0);
        appState.wagerRequired = Number(r.user.wagerRequired || 0);
        appState.spins = Number(r.user.spins || appState.spins);
        if (r.user.purchasedChestKeys !== undefined) appState.purchasedChestKeys = Number(r.user.purchasedChestKeys || 0);
        if (r.user.runeCounts) appState.runeCounts = r.user.runeCounts;
      }
      saveState();
      showTopRightToast('Промокод активирован', r.message || 'Награда начислена!');
      refreshDepositView();
    }
  }

  function clearDepositPromo() {
    depState.appliedPromoCode = null;
    depState.appliedPromoPct = 0;
    refreshDepositView();
  }

  function setDepAmount(val, rerender) {
    const maxCap = 150000;
    let n = parseFloat(String(val || '0').replace(',', '.'));
    if (isNaN(n)) n = 0;
    depState.amount = Math.max(0, Math.min(maxCap, Math.floor(n)));
    if (rerender) {
      refreshDepositView();
    } else {
      const payAmt = getFinalPayAmount();
      const payEl = document.getElementById('depPayBadgeVal');
      const btnEl = document.getElementById('depGoPayBtn');
      if (payEl) payEl.textContent = payAmt + ' ₽';
      if (btnEl) btnEl.textContent = 'Оплатить ' + payAmt + ' ₽';
    }
  }

  async function startPaymentGeneration() {
    if (depState.submittingCactus) return;
    const m = getMethodById(depState.methodId);
    const minReq = 100;
    const maxReq = 150000;

    if (!Number.isFinite(depState.amount) || depState.amount < minReq || depState.amount > maxReq) {
      showTopRightToast('Минимальный депозит 100 ₽', `Минимальный депозит во всех способах — 100 ₽ (до ${maxReq.toLocaleString('ru-RU')} ₽)`, true);
      return;
    }

    const payAmt = getFinalPayAmount();
    const pid = String(appState.publicId || appState.serverId || '');

    depState.submittingCactus = true;
    const btnEl = document.getElementById('depGoPayBtn');
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = 'Переход в CactusPay...';
    }

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (appState.sessionToken) headers['x-session-token'] = appState.sessionToken;

      const resp = await fetch('/api/payments/create', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          amount: payAmt,
          currency: 'RUB',
          method: m ? m.cactusMethod : '',
          player_id: pid,
          sessionToken: appState.sessionToken || ''
        })
      });
      const payload = await resp.json().catch(() => null);
      const payUrl = payload && payload.data && payload.data.url
        ? payload.data.url
        : (payload && payload.response && payload.response.url);

      if (!resp.ok || !payload || payload.status !== 'success' || !payUrl) {
        const errMsg = (payload && (payload.message || payload.error)) || 'Не удалось создать счёт CactusPay';
        showTopRightToast('Ошибка оплаты', errMsg, true);
        depState.submittingCactus = false;
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.textContent = 'Оплатить ' + payAmt + ' ₽';
        }
        return;
      }

      const parsed = new URL(payUrl);
      if (parsed.protocol !== 'https:') {
        showTopRightToast('Ошибка ссылки', 'Некорректный адрес оплаты', true);
        depState.submittingCactus = false;
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.textContent = 'Оплатить ' + payAmt + ' ₽';
        }
        return;
      }

      if (depState.bonusToggle && depState.selectedBonusId && !appState.usedBonuses.includes(depState.selectedBonusId)) {
        appState.usedBonuses.push(depState.selectedBonusId);
        saveState();
      }

      window.location.href = parsed.toString();
    } catch (e) {
      depState.submittingCactus = false;
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = 'Оплатить ' + payAmt + ' ₽';
      }
      showTopRightToast('Ошибка сети', 'Не удалось связаться с сервером оплаты', true);
    }
  }

  function refreshDepositView() {
    const titleEl = document.getElementById('modalTitle');
    const bodyEl = document.getElementById('modalBody');
    if (!titleEl || !bodyEl) return;
    titleEl.textContent = depState.step === 1 ? 'Пополнение счёта' : 'Сумма и бонус';
    bodyEl.innerHTML = renderDepositHTML();
  }

  function renderDepositHTML() {
    const m = getMethodById(depState.methodId);
    const totalShown = Number(appState.realBalance || 0) + Number(appState.bonusBalance || 0);

    if (depState.step === 1) {
      return `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <span style="font-size:12px;color:var(--text-muted);">Выберите банк или способ оплаты</span>
          <div class="dep-bal-mini"><span>Основной счёт</span><strong>${totalShown.toFixed(2)} ₽</strong></div>
        </div>
        <div style="background:rgba(56,189,248,0.1);border:1px solid rgba(56,189,248,0.38);border-radius:11px;padding:8px 11px;margin-bottom:12px;font-size:12px;color:#e0f2fe;font-weight:700;text-align:center;">
          Минимальный депозит во всех способах пополнения — <span style="color:#fde047;">100 ₽</span>
        </div>
        <div class="method-grid-2">
          ${PAY_METHODS.map(pm => `
            <div class="method-tile" onclick="selectPayMethod('${pm.id}')">
              <div class="method-card-art-wrap">
                <img src="${pm.img}.jpg" data-base="${pm.img}" onerror="tryNextExt(this)" alt="${pm.name}">
                ${pm.rec ? '<span class="method-badge-rec">Советуем</span>' : ''}
              </div>
              <div class="method-tile-name">${pm.name}</div>
              <div class="method-tile-min">Мин. депозит 100 ₽</div>
            </div>
          `).join('')}
        </div>
      `;
    }

    const amt = depState.amount;
    const payAmt = getFinalPayAmount();
    const avail = getAllSelectableBonuses();
    const bonusRub = calcDepBonus(payAmt);
    const quickPresets = [100, 500, 1000, 2500];

    return `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
        <button type="button" class="dep-back-btn" onclick="backToMethods()">‹</button>
        <div class="dep-bal-mini"><span>Основной счёт</span><strong>${totalShown.toFixed(2)} ₽</strong></div>
      </div>

      <div class="selected-method-bar" onclick="backToMethods()">
        <div class="selected-method-left">
          <img src="${m.img}.jpg" data-base="${m.img}" onerror="tryNextExt(this)" alt="${m.name}" class="bank-card-mini">
          <strong style="font-size:14px;color:#fff;">${m.name}</strong>
        </div>
        <span style="color:var(--gold);font-size:12.5px;">Изменить ▾</span>
      </div>

      ${avail.length ? `
        <div class="bonus-toggle-row">
          <div>
            <span>Применить бонус</span>
            ${avail.length > 1 ? '<span class="dep-swipe-hint" style="display:block;">Свайпайте бонусы влево / вправо →</span>' : ''}
          </div>
          <div class="ios-switch ${depState.bonusToggle ? 'on' : ''}" onclick="toggleDepBonusSwitch()"></div>
        </div>
        <div class="dep-bonus-swipe">
          ${avail.map(b => `
            <div class="dep-bonus-banner ${depState.bonusToggle && depState.selectedBonusId === b.id ? '' : 'off'}" onclick="pickDepBonusCard('${b.id}')">
              <img src="${b.img}" data-base="${b.imgBase}" onerror="tryNextExt(this)" alt="${b.title}">
              <div class="dep-bonus-banner-text"><strong>${b.title}</strong><span>${b.short}</span></div>
              ${depState.bonusToggle && depState.selectedBonusId === b.id ? '<span class="dep-selected-pill">Выбран</span>' : ''}
            </div>
          `).join('')}
        </div>
      ` : ''}

      <div class="amount-dark-box">
        <div class="amount-inner-field">
          <div class="amount-inner-left">
            <label for="depAmtField">Сумма пополнения (мин. депозит 100 ₽)</label>
            <input type="number" id="depAmtField" min="100" max="150000" step="1" value="${amt}" oninput="setDepAmount(this.value, false)">
          </div>
          <div class="amount-pay-badge">
            <span>Внести</span>
            <strong id="depPayBadgeVal">${payAmt} ₽</strong>
          </div>
        </div>

        <div style="font-size:11px;color:#cbd5e1;margin-bottom:8px;">
          Минимальный депозит — <b>100 ₽</b>. ${depState.useUniqueOffset ? `Система добавила <b>+${depState.uniqueOffset} ₽</b>, чтобы неровную сумму было легче отличить при переводе.` : 'Выбрана точная сумма без добавки.'}
        </div>

        <div class="quick-grid-4">
          ${quickPresets.map(q => `<button type="button" class="quick-btn-dark ${amt === q ? 'active' : ''}" onclick="setDepAmount(${q}, true)">${q} ₽</button>`).join('')}
        </div>

        <div class="dep-optout-row">
          <span>${depState.useUniqueOffset ? ('+' + depState.uniqueOffset + ' ₽ к сумме — так перевод легче отличить') : 'Точная сумма без доплаты'}</span>
          <button type="button" class="dep-optout-btn" onclick="toggleUniqueOffset()">${depState.useUniqueOffset ? 'Отказаться' : 'Вернуть'}</button>
        </div>
      </div>

      <div class="promo-input-box" style="margin:0 0 10px;">
        <input type="text" id="depPromoInput" placeholder="Промокод на пополнение (если есть)" value="${depState.appliedPromoCode || ''}">
        ${depState.appliedPromoCode
          ? `<button type="button" class="promo-apply-btn" style="background:#475569;" onclick="clearDepositPromo()">Сбросить</button>`
          : `<button type="button" class="promo-apply-btn" onclick="applyDepositPromo()">Применить</button>`}
      </div>
      ${depState.appliedPromoCode ? `<div style="font-size:11.5px;color:#4ade80;text-align:center;margin:-4px 0 8px;">Промокод <b>${depState.appliedPromoCode}</b> активен: <b>+${depState.appliedPromoPct}%</b> к депозиту</div>` : ''}
      ${bonusRub > 0 ? `<div style="font-size:12px;color:var(--gold-bright);text-align:center;margin-bottom:10px;">С бонусом: +${bonusRub} ₽ на бонусный счёт</div>` : ''}

      <button type="button" class="hero-btn gold-btn" id="depGoPayBtn" onclick="startPaymentGeneration()">Оплатить ${payAmt} ₽</button>
    `;
  }
  // ===== WITHDRAW MODAL =====
  let wdState = { step: 1, methodId: 'VTB' };
  
let pendingWithdrawCancel = null;
function askCancelWithdraw(wdId, amount) {
  pendingWithdrawCancel = { wdId, amount: Number(amount || 0) };
  document.getElementById('modalTitle').textContent = 'Отмена вывода';
  document.getElementById('modalBody').innerHTML = `
    <p style="margin-bottom:14px;color:#e6dff5;">Вы точно хотите отменить вывод на <b>${Number(amount || 0).toFixed(2)} ₽</b>? Средства вернутся на баланс.</p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
      <button type="button" class="btn-all" style="padding:11px;font-size:13px;" onclick="closeModal()">Нет</button>
      <button type="button" class="hero-btn gold-btn" style="padding:11px;font-size:13px;" onclick="confirmCancelWithdraw()">Да, вернуть</button>
    </div>
  `;
  document.getElementById('modalBackdrop').classList.add('open');
}

async function confirmCancelWithdraw() {
  if (!pendingWithdrawCancel) return;
  const { wdId, amount } = pendingWithdrawCancel;
  pendingWithdrawCancel = null;
  if (appState.sessionToken) {
    const r = await apiCall('/api/withdraw/cancel', { txId: wdId });
    if (r && r.ok && r.user) {
      appState.realBalance = Number(r.user.realBalance || 0);
    } else {
      appState.realBalance = +(Number(appState.realBalance || 0) + amount).toFixed(2);
    }
  } else {
    appState.realBalance = +(Number(appState.realBalance || 0) + amount).toFixed(2);
  }
  appState.withdrawals = (appState.withdrawals || []).filter(item => item.id !== wdId);
  saveState();
  closeModal();
  renderProfileHistories();
  showTopRightToast('Вывод отменён', `+${amount.toFixed(2)} ₽ возвращены на баланс`);
}

  function openWithdrawModal() {
    if (!requireAuth('Вывод средств')) return;
    wdState.step = 1;
    openModal('withdraw');
  }
  function selectWdMethod(id) {
    wdState.methodId = id;
    wdState.step = 2;
    document.getElementById('modalTitle').textContent = 'Вывод: ' + getWithdrawMethodById(id).name;
    document.getElementById('modalBody').innerHTML = renderWithdrawHTML();
  }
  const CRYPTO_RATE_RUB = 74.67;

  function calcWithdrawBreakdown(m, rawVal) {
    const isCrypto = m && m.unit === '$';
    const feeRate = isCrypto ? 0.07 : 0.20;
    const feePct = isCrypto ? 7 : 20;
    const cleanVal = Math.max(0, Number(rawVal || 0));
    const debitRub = isCrypto ? +(cleanVal * CRYPTO_RATE_RUB).toFixed(2) : +cleanVal.toFixed(2);
    const feeRub = +(debitRub * feeRate).toFixed(2);
    const netRub = Math.max(0, +(debitRub - feeRub).toFixed(2));
    const netUsd = +(cleanVal * (1 - feeRate)).toFixed(2);
    return { isCrypto, feePct, cleanVal, debitRub, feeRub, netRub, netUsd };
  }

  function updateWithdrawPreview() {
    const m = getWithdrawMethodById(wdState.methodId);
    const inp = document.getElementById('wdAmountInput');
    const prev = document.getElementById('wdCalcPreview');
    if (!inp || !prev) return;
    const b = calcWithdrawBreakdown(m, inp.value);
    if (b.isCrypto) {
      prev.innerHTML =
        `Спишется с баланса: <b>${b.debitRub.toFixed(2)} ₽</b> (${b.cleanVal.toFixed(2)} $ × ${CRYPTO_RATE_RUB})<br>` +
        `Комиссия крипты <b>7%</b>: <b>-${b.feeRub.toFixed(2)} ₽</b><br>` +
        `К получению: <b style="color:#4ade80;font-size:14px;">${b.netUsd.toFixed(2)} $ (~${b.netRub.toFixed(2)} ₽)</b>`;
    } else {
      prev.innerHTML =
        `Сумма вывода: <b>${b.debitRub.toFixed(2)} ₽</b><br>` +
        `Комиссия 20%: <b>-${b.feeRub.toFixed(2)} ₽</b><br>` +
        `К получению на карту: <b style="color:#4ade80;font-size:14px;">${b.netRub.toFixed(2)} ₽</b>`;
    }
  }

  function openBugReportChat() {
    openChat();
    setTimeout(() => {
      appendChatMsg('bot', 'Выберите тип обращения: <b>Ошибка</b> — и напишите подробную суть ошибки. Администрация проверит и исправит её в ближайшее время!');
      const inp = document.getElementById('chatInput');
      if (inp && !inp.value) inp.value = '[Тип: Ошибка] ';
    }, 220);
  }

  function renderWithdrawHTML() {
    const m = getWithdrawMethodById(wdState.methodId);
    if (wdState.step === 1) {
      return `
        <div class="method-grid-2">
          ${WITHDRAW_METHODS.map(pm => `
            <div class="method-tile" onclick="selectWdMethod('${pm.id}')">
              <div class="method-card-art-wrap"><img src="${pm.img}.jpg" data-base="${pm.img}" onerror="tryNextExt(this)" alt="${pm.name}"></div>
              <div class="method-tile-name">${pm.name}</div>
              <div class="method-tile-min">${pm.unit === '$' ? 'от 5$ до 100$ (комиссия 7%)' : 'от 1 000 ₽ до 20 000 ₽ (ком. 20%)'}</div>
            </div>
          `).join('')}
        </div>
      `;
    }
    const isCrypto = m.unit === '$';
    const defVal = isCrypto ? 10 : 1000;
    const b = calcWithdrawBreakdown(m, defVal);
    return `
      ${!isCrypto ? `
        <label class="set-field-label">Банк получателя (доступны только ВТБ и OZON)</label>
        <select class="set-input" id="wdBankSelect">
          <option value="ВТБ">ВТБ Банк</option>
          <option value="OZON">OZON Банк</option>
        </select>
      ` : ''}
      <label class="set-field-label">${isCrypto ? 'Адрес кошелька BSC USDT (BEP-20, начинается с 0x)' : 'Номер карты ВТБ или OZON (ровно 16 цифр)'}</label>
      <input type="text" class="set-input" id="wdWalletInput" placeholder="${isCrypto ? '0x...' : '2200 0000 0000 0000'}">
      <label class="set-field-label">${isCrypto ? 'Сумма в долларах (от 5$ до 100$)' : 'Сумма вывода (от 1 000 ₽ до 20 000 ₽)'}</label>
      <input type="number" class="set-input" id="wdAmountInput" min="${isCrypto ? 5 : 1000}" max="${isCrypto ? 100 : 20000}" step="${isCrypto ? '0.5' : '1'}" value="${defVal}" oninput="updateWithdrawPreview()">
      <div id="wdCalcPreview" style="background:var(--bg-elevated);border:1px solid var(--border-rune);border-radius:12px;padding:11px 12px;margin-bottom:12px;font-size:12px;line-height:1.55;color:#e6dff5;">
        ${isCrypto
          ? `Спишется с баланса: <b>${b.debitRub.toFixed(2)} ₽</b> (${b.cleanVal.toFixed(2)} $ × ${CRYPTO_RATE_RUB})<br>Комиссия крипты <b>7%</b>: <b>-${b.feeRub.toFixed(2)} ₽</b><br>К получению: <b style="color:#4ade80;font-size:14px;">${b.netUsd.toFixed(2)} $ (~${b.netRub.toFixed(2)} ₽)</b>`
          : `Сумма вывода: <b>${b.debitRub.toFixed(2)} ₽</b><br>Комиссия 20%: <b>-${b.feeRub.toFixed(2)} ₽</b><br>К получению на карту: <b style="color:#4ade80;font-size:14px;">${b.netRub.toFixed(2)} ₽</b>`}
      </div>
      <button class="hero-btn gold-btn" onclick="submitWithdraw()">Создать заявку на вывод</button>
    `;
  }

  async function submitWithdraw() {
    const wallet = String((document.getElementById('wdWalletInput') || {}).value || '').trim();
    const rawAmt = Number((document.getElementById('wdAmountInput') || {}).value || 0);
    const bankName = String((document.getElementById('wdBankSelect') || {}).value || 'ВТБ');
    const m = getWithdrawMethodById(wdState.methodId);
    if (!wallet) {
      showTopRightToast('Укажите реквизиты', 'Введите номер карты или адрес кошелька', true);
      return;
    }
    const isCrypto = m && m.unit === '$';
    if (isCrypto) {
      if (!/^0x[a-fA-F0-9]{40}$/.test(wallet)) {
        showTopRightToast('Некорректный кошелёк', 'Введите корректный адрес BSC (BEP-20), начинающийся с 0x (42 символа)', true);
        return;
      }
      if (rawAmt < 5 || rawAmt > 100) {
        showTopRightToast('Лимит вывода', 'Вывод на крипту доступен от 5$ до 100$', true);
        return;
      }
    } else {
      const digitsOnly = wallet.replace(/[\s\-]/g, '');
      if (!/^\d{16}$/.test(digitsOnly)) {
        showTopRightToast('Некорректная карта', 'Введите ровно 16 цифр карты ВТБ или OZON Банка (без букв)', true);
        return;
      }
      if (rawAmt < 1000 || rawAmt > 20000) {
        showTopRightToast('Лимит вывода', 'Вывод на карту доступен от 1 000 ₽ до 20 000 ₽', true);
        return;
      }
    }
    const b = calcWithdrawBreakdown(m, rawAmt);
    const debitRub = b.debitRub;
    if (Number(appState.realBalance || 0) < debitRub) {
      showTopRightToast('Недостаточно средств', 'На основном балансе недостаточно средств', true);
      return;
    }
    if (appState.sessionToken) {
      const r = await apiCall('/api/withdraw-request', {
        method: m.name,
        amount: debitRub,
        usdAmount: isCrypto ? rawAmt : undefined,
        bankName: isCrypto ? undefined : bankName,
        wallet
      });
      if (r && !r.ok) {
        showTopRightToast('Ошибка вывода', r.error || 'Не удалось создать заявку', true);
        return;
      }
      if (r && r.user) appState.realBalance = Number(r.user.realBalance || 0);
    } else {
      appState.realBalance = +(Number(appState.realBalance || 0) - debitRub).toFixed(2);
    }
    appState.withdrawals = appState.withdrawals || [];
    appState.withdrawals.unshift({
      id: 'WD-' + String(Math.floor(100000 + Math.random() * 900000)),
      methodId: wdState.methodId,
      amount: b.netRub,
      wallet: `${isCrypto ? wallet : (bankName + ' • ' + wallet)} (ком. ${b.feePct}%: -${b.feeRub.toFixed(2)} ₽)`,
      date: getDateNowStr(),
      status: 'wait'
    });
    saveState();
    closeModal();
    showTopRightToast('Заявка на вывод', `К получению: ${isCrypto ? (b.netUsd.toFixed(2) + ' $') : (b.netRub.toFixed(2) + ' ₽')} (комиссия ${b.feePct}%)`);
  }

  // ===== АЛТАРЬ РУН (5 СТОЛБОВ + ЗИМНЯЯ РУНА) =====
  const RUNE_CATALOG = [
    { key: 'fire',   name: 'Огонь',  fullName: 'Руна Огня',    rarity: 'Обычная',     rarClass: 'rar-common',    img: '33',             weight: 40 },
    { key: 'shadow', name: 'Тень',   fullName: 'Руна Тени',    rarity: 'Редкая',      rarClass: 'rar-rare',      img: '34',             weight: 28 },
    { key: 'blood',  name: 'Кровь',  fullName: 'Руна Крови',   rarity: 'Эпическая',   rarClass: 'rar-epic',      img: '35',             weight: 18 },
    { key: 'abyss',  name: 'Бездна', fullName: 'Руна Бездны',  rarity: 'Легендарная', rarClass: 'rar-legendary', img: '36',             weight: 10 },
    { key: 'winter', name: 'Зима',   fullName: 'Зимняя руна',  rarity: '❄️ Зимняя',   rarClass: 'rar-legendary', img: 'ny_rune_winter', weight: 4  }
  ];

  function getRuneCounts() {
    if (!appState.runeCounts) appState.runeCounts = { fire: 0, shadow: 0, blood: 0, abyss: 0, winter: 0 };
    if (appState.runeCounts.winter === undefined) appState.runeCounts.winter = 0;
    return appState.runeCounts;
  }

  function rollKopekPrize(minRub, maxRub) {
    return +(minRub + Math.random() * (maxRub - minRub)).toFixed(2);
  }

  function renderAltarHTML() {
    const rc = getRuneCounts();
    const basicKeys = ['fire', 'shadow', 'blood', 'abyss'];
    const basicCount = basicKeys.filter(k => (rc[k] || 0) >= 1).length;
    const hasWinter = (rc.winter || 0) >= 1;
    const collectedCount = basicCount + (hasWinter ? 1 : 0);
    const has4 = basicCount === 4;
    const has5 = has4 && hasWinter;
    const canCraft = appState.spins > 0;

    return `
      <div class="forge-chamber-v2">
        <div class="forge-ring-bg"></div>
        <div class="forge-anvil-orb" id="forgeOrb" style="position:relative;z-index:2;">✦</div>
        <div class="forge-title" style="position:relative;z-index:2;font-size:17px;letter-spacing:1.2px;">АЛТАРЬ ПЯТИ СТОЛБОВ</div>
        <div class="forge-sub" style="position:relative;z-index:2;">
          4 руны стихий → <b>1–10 ₽</b> на реал • Все 5 рун (с <b>❄️ Зимней</b>) → <b>10–50 ₽</b> на реал!
        </div>
        <div class="altar-progress-pill">
          <span>Зажжено столбов: ${collectedCount} / 5</span>
          <span class="altar-prog-dots">
            ${RUNE_CATALOG.map(r => `<span class="altar-prog-dot ${(rc[r.key] || 0) >= 1 ? 'lit' : ''}"></span>`).join('')}
          </span>
        </div>
      </div>

      <div class="altar-log" id="altarLog">${
        has5
          ? '❄️✨ Все 5 столбов пылают! Доступен Великий Ритуал на 10–50 ₽!'
          : (has4
              ? '✨ 4 столба стихий зажжены! Забери 1–10 ₽ сейчас или добавь Зимнюю руну для 10–50 ₽!'
              : (canCraft
                  ? 'Осколков в кузнице: ' + appState.spins + ' — выкуй руну! Зимнюю руну также можно выбить в Зимнем сундуке.'
                  : 'Нет осколков (0). Получай осколки в Адвенте, миссиях и за депозит, а Зимнюю руну — в Зимнем сундуке.'))
      }</div>

      <div class="altar-pillars-stage">
        ${RUNE_CATALOG.map(r => {
          const qty = rc[r.key] || 0;
          const isWinter = r.key === 'winter';
          return `
            <div class="altar-pillar-col ${qty > 0 ? 'lit' : ''} ${isWinter ? 'winter-col' : ''}">
              <div class="altar-rune-orb">
                ${qty > 0 ? `<span class="altar-pillar-qty">x${qty}</span>` : ''}
                <img src="${r.img}.jpg" data-base="${r.img}" onerror="tryNextExt(this)" alt="${r.fullName}">
              </div>
              <div class="altar-pillar-cap"></div>
              <div class="altar-pillar-shaft">
                <div class="altar-pillar-name">${r.name}</div>
                <div class="altar-pillar-rar">${r.rarity}</div>
              </div>
              <div class="altar-pillar-base"></div>
            </div>
          `;
        }).join('')}
      </div>

      <div class="altar-ritual-grid">
        <button class="altar-ritual-btn r4" ${has4 ? '' : 'disabled'} onclick="claimRitual('4')">
          🔥 Ритуал 4 рун<br><small>Приз 1–10 ₽</small>
        </button>
        <button class="altar-ritual-btn r5" ${has5 ? '' : 'disabled'} onclick="claimRitual('5')">
          ❄️ Ритуал 5 рун<br><small>Приз 10–50 ₽</small>
        </button>
      </div>

      ${canCraft
        ? `<button class="hero-btn gold-btn" onclick="forgeStrikeCraft()">⚒️ Выковать руну (Осколков: ${appState.spins})</button>`
        : `<button class="hero-btn disabled-btn" disabled>Нет осколков для крафта (0)</button>`
      }

      <div class="transmute-box">
        <div class="transmute-head">Переплавка дубликатов</div>
        <div class="transmute-sub">Превращай лишние одинаковые руны в осколки или повышай их редкость.</div>
        <div class="transmute-list">
          ${[
            { key: 'fire_to_shard',   have: rc.fire || 0,   need: 2, txt: '2 Руны Огня → +1 Осколок' },
            { key: 'shadow_to_shard', have: rc.shadow || 0, need: 2, txt: '2 Руны Тени → +1 Осколок' },
            { key: 'blood_to_shard',  have: rc.blood || 0,  need: 2, txt: '2 Руны Крови → +1 Осколок' },
            { key: 'fire_to_shadow',  have: rc.fire || 0,   need: 3, txt: '3 Руны Огня → 1 Руна Тени' },
            { key: 'shadow_to_blood', have: rc.shadow || 0, need: 3, txt: '3 Руны Тени → 1 Руна Крови' },
            { key: 'blood_to_abyss',  have: rc.blood || 0,  need: 4, txt: '4 Руны Крови → 1 Легендарная Бездна' }
          ].map(item => {
            const ok = item.have >= item.need;
            return `
              <div class="transmute-row ${ok ? 'can' : ''}">
                <span>${item.txt} <small style="color:var(--text-muted);">(${item.have}/${item.need})</small></span>
                <button type="button" class="transmute-btn" ${ok ? '' : 'disabled'} onclick="transmuteRune('${item.key}')">Переплавить</button>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function showCraftReveal(rune, isDupe) {
    const old = document.getElementById('craftRevealOverlay');
    if (old) old.remove();
    const div = document.createElement('div');
    div.id = 'craftRevealOverlay';
    div.className = 'craft-reveal-overlay';
    div.innerHTML = `
      <div class="craft-reveal-box">
        <img src="${rune.img}.jpg" data-base="${rune.img}" onerror="tryNextExt(this)" alt="${rune.fullName}">
        <span class="rarity-tag ${rune.rarClass}">${rune.rarity}</span>
        <div style="font-size:17px;font-weight:800;margin-top:8px;">${rune.fullName}</div>
        <div style="font-size:12px;color:var(--text-muted);margin-top:4px;">${isDupe ? 'Дубликат добавлен на столб (можно переплавить)' : 'Новый столб Алтаря зажжён!'}</div>
        <button class="hero-btn gold-btn" style="margin-top:14px;" onclick="document.getElementById('craftRevealOverlay').remove()">Забрать</button>
      </div>
    `;
    document.body.appendChild(div);
  }

  async function transmuteRune(recipeKey) {
    if (appState.sessionToken) {
      const r = await apiCall('/api/runes/transmute', { recipe: recipeKey });
      if (r && r.ok && r.user) {
        appState.spins = r.user.spins;
        appState.runeCounts = r.user.runeCounts;
        saveState();
        document.getElementById('modalBody').innerHTML = renderAltarHTML();
        showTopRightToast('Переплавка завершена', r.message || 'Успешно!');
        return;
      } else if (r && r.error) {
        showTopRightToast('Ошибка переплавки', r.error, true);
        return;
      }
    }
    const rc = getRuneCounts();
    const localMap = {
      fire_to_shard:   () => { if (rc.fire < 2) return false; rc.fire -= 2; appState.spins++; return true; },
      shadow_to_shard: () => { if (rc.shadow < 2) return false; rc.shadow -= 2; appState.spins++; return true; },
      blood_to_shard:  () => { if (rc.blood < 2) return false; rc.blood -= 2; appState.spins++; return true; },
      fire_to_shadow:  () => { if (rc.fire < 3) return false; rc.fire -= 3; rc.shadow++; return true; },
      shadow_to_blood: () => { if (rc.shadow < 3) return false; rc.shadow -= 3; rc.blood++; return true; },
      blood_to_abyss:  () => { if (rc.blood < 4) return false; rc.blood -= 4; rc.abyss++; return true; }
    };
    if (localMap[recipeKey] && localMap[recipeKey]()) {
      saveState();
      document.getElementById('modalBody').innerHTML = renderAltarHTML();
      showTopRightToast('Переплавка завершена', 'Дубликаты успешно переплавлены!');
    }
  }

  function forgeStrikeCraft() {
    const orb = document.getElementById('forgeOrb');
    if (orb) { orb.classList.remove('striking'); void orb.offsetWidth; orb.classList.add('striking'); }
    setTimeout(async () => {
      if (appState.spins <= 0) return;
      if (appState.sessionToken) {
        const r = await apiCall('/api/runes/craft', {});
        if (r && r.ok && r.user) {
          appState.spins = r.user.spins;
          appState.runeCounts = r.user.runeCounts;
          saveState();
          document.getElementById('modalBody').innerHTML = renderAltarHTML();
          const picked = RUNE_CATALOG.find(x => x.key === r.key) || RUNE_CATALOG[0];
          showCraftReveal(picked, !!r.isDupe);
          return;
        }
      }
      appState.spins--;
      const totalW = RUNE_CATALOG.reduce((a, x) => a + x.weight, 0);
      let roll = Math.random() * totalW;
      let picked = RUNE_CATALOG[0];
      for (const item of RUNE_CATALOG) {
        roll -= item.weight;
        if (roll <= 0) { picked = item; break; }
      }
      const rc = getRuneCounts();
      const isDupe = (rc[picked.key] || 0) >= 1;
      rc[picked.key] = (rc[picked.key] || 0) + 1;
      saveState();
      document.getElementById('modalBody').innerHTML = renderAltarHTML();
      showCraftReveal(picked, isDupe);
    }, 220);
  }

  async function claimRitual(mode) {
    const ritualMode = String(mode || '4') === '5' ? '5' : '4';
    const rc = getRuneCounts();
    const basicOk = (rc.fire || 0) >= 1 && (rc.shadow || 0) >= 1 && (rc.blood || 0) >= 1 && (rc.abyss || 0) >= 1;
    const all5Ok = basicOk && (rc.winter || 0) >= 1;
    if (ritualMode === '5' && !all5Ok) {
      showTopRightToast('Недостаточно рун', 'Для Ритуала 5 рун нужны все 5 столбов, включая Зимнюю руну', true);
      return;
    }
    if (ritualMode === '4' && !basicOk) {
      showTopRightToast('Недостаточно рун', 'Для Ритуала 4 рун нужны Огонь, Тень, Кровь и Бездна', true);
      return;
    }
    if (appState.sessionToken) {
      const r = await apiCall('/api/runes/ritual', { mode: ritualMode });
      if (r && r.ok && r.user) {
        appState.realBalance = Number(r.user.realBalance || 0);
        appState.totalWon = Number(r.user.totalWon || 0);
        appState.runeCounts = r.user.runeCounts || rc;
        saveState();
        document.getElementById('modalBody').innerHTML = renderAltarHTML();
        showTopRightToast(
          ritualMode === '5' ? 'Великий Ритуал 5 рун!' : 'Ритуал 4 рун!',
          `+${Number(r.reward || 0).toFixed(2)} ₽ на реальный баланс`
        );
        return;
      } else if (r && r.error) {
        showTopRightToast('Ошибка Ритуала', r.error, true);
        return;
      }
    }
    const prizeRub = ritualMode === '5' ? rollKopekPrize(10, 50) : rollKopekPrize(1, 10);
    rc.fire--; rc.shadow--; rc.blood--; rc.abyss--;
    if (ritualMode === '5') rc.winter--;
    appState.realBalance = +(Number(appState.realBalance || 0) + prizeRub).toFixed(2);
    appState.totalWon = +(Number(appState.totalWon || 0) + prizeRub).toFixed(2);
    saveState();
    document.getElementById('modalBody').innerHTML = renderAltarHTML();
    showTopRightToast(
      ritualMode === '5' ? 'Великий Ритуал 5 рун!' : 'Ритуал 4 рун!',
      `+${prizeRub.toFixed(2)} ₽ на реальный баланс`
    );
  }

  function closeCraftReveal() {
    const el = document.getElementById('craftRevealOverlay');
    if (el) el.classList.remove('open');
  }

  const RANK_TIERS = [
    { name: 'Послушник', minXp: 0, nextXp: 10000, img: '29', perk: 'Кэшбэк 2% (вейджер x15)' },
    { name: 'Страж Теней', minXp: 10000, nextXp: 35000, img: '30', perk: 'Кэшбэк 3% (вейджер x15)' },
    { name: 'Рыцарь Бездны', minXp: 35000, nextXp: 100000, img: '31', perk: 'Кэшбэк 5% (вейджер x15)' },
    { name: 'Владыка ONEX', minXp: 100000, nextXp: 100000, img: '32', perk: 'Кэшбэк 7% (вейджер x15)' }
  ];

  function getCurrentRankInfo(xpVal) {
    const xp = Math.max(0, Number(xpVal || 0));
    let idx = 0;
    for (let i = 0; i < RANK_TIERS.length; i++) {
      if (xp >= RANK_TIERS[i].minXp) idx = i;
    }
    const tier = RANK_TIERS[idx];
    const nextTier = RANK_TIERS[idx + 1] || null;
    const pct = nextTier
      ? Math.min(100, Math.max(0, Math.round(((xp - tier.minXp) / (nextTier.minXp - tier.minXp)) * 100)))
      : 100;
    return { idx, tier, nextTier, xp, pct };
  }

  function updateRankUI() {
    const info = getCurrentRankInfo(appState.xp);
    const nameEl = document.getElementById('profRankName');
    const fillEl = document.getElementById('profXpFill');
    const curEl = document.getElementById('profXpCur');
    const nextEl = document.getElementById('profXpNext');
    const lgImg = document.getElementById('profRankEmblemLg');
    const miniImg = document.getElementById('profAvatarRankImg');
    if (nameEl) nameEl.textContent = info.tier.name;
    if (fillEl) fillEl.style.width = info.pct + '%';
    if (curEl) curEl.textContent = info.xp.toLocaleString('ru-RU') + ' XP';
    if (nextEl) nextEl.textContent = info.nextTier ? (info.nextTier.minXp.toLocaleString('ru-RU') + ' XP') : 'MAX';
    if (lgImg && lgImg.getAttribute('data-base') !== info.tier.img) {
      lgImg.setAttribute('data-base', info.tier.img);
      lgImg.src = info.tier.img + '.jpg';
    }
    if (miniImg && miniImg.getAttribute('data-base') !== info.tier.img) {
      miniImg.setAttribute('data-base', info.tier.img);
      miniImg.src = info.tier.img + '.jpg';
    }
  }

  const ADVENT_REWARDS_UI = [
    { day: 1, img: '33', label: '+3 ₽ бонус (x20)', runeName: 'Руна Огня' },
    { day: 2, img: '34', label: '+1 Осколок руны', runeName: 'Руна Тени' },
    { day: 3, img: '35', label: '+5 ₽ бонус (x20)', runeName: 'Руна Крови' },
    { day: 4, img: '36', label: '+1 Осколок руны', runeName: 'Руна Бездны' },
    { day: 5, img: '34', label: '+10 ₽ бонус (x20)', runeName: 'Руна Тени' },
    { day: 6, img: '35', label: '+2 Осколка рун', runeName: 'Руна Крови' },
    { day: 7, img: '36', label: '+20 ₽ бонус (x20)', runeName: 'Руна Бездны' }
  ];

  function getActiveAdventDay() {
    const todayKey = getMskDateKey();
    const claimedToday = String(appState.adventLastDate || '') === todayKey;
    const streak = Number(appState.adventStreak || 0);
    const curCycleDone = streak % 7;
    const activeDay = claimedToday ? (streak === 0 ? 1 : ((streak - 1) % 7) + 1) : (curCycleDone + 1);
    return { todayKey, claimedToday, curCycleDone, activeDay };
  }

  function renderAdventModalHTML() {
    const { claimedToday, curCycleDone, activeDay } = getActiveAdventDay();
    return `
      <p style="margin-bottom:10px;color:#dfd6f0;">Семидневный календарь наград Ордена. Денежные подарки зачисляются на бонусный счёт с вейджером <b>x20</b> (финальный 7-й день — <b>+20 ₽</b>). Обновление в <b>00:00 МСК</b>.</p>
      <div class="advent-grid">
        ${ADVENT_REWARDS_UI.map(r => {
          const isDone = claimedToday ? (r.day <= activeDay) : (r.day <= curCycleDone);
          const isToday = !claimedToday && r.day === activeDay;
          const cls = `advent-day-card ${r.day === 7 ? 'day7' : ''} ${isDone ? 'done' : ''} ${isToday ? 'today' : ''}`;
          const stText = isDone ? 'Получено ✓' : (isToday ? 'Доступно сегодня' : (r.day > activeDay ? 'Ждёт дня ' + r.day : 'Пройдено'));
          return `
            <div class="${cls}">
              <span class="advent-day-num">День ${r.day} • ${r.runeName}</span>
              <img src="${r.img}.jpg" data-base="${r.img}" onerror="tryNextExt(this)" alt="${r.runeName}" class="advent-rune-thumb">
              <div class="advent-day-val">${r.label}</div>
              <div class="advent-day-st">${stText}</div>
            </div>
          `;
        }).join('')}
      </div>
      ${claimedToday
        ? `<button class="hero-btn disabled-btn" disabled>Подарок за сегодня получен ✓</button>`
        : `<button class="hero-btn gold-btn" onclick="claimAdventDay(${activeDay})">Забрать награду (День ${activeDay})</button>`}
    `;
  }

  function openAdventModal() {
    if (!requireAuth('Адвент-календарь')) return;
    document.getElementById('modalTitle').textContent = '7-дневный Адвент ONEX';
    document.getElementById('modalBody').innerHTML = renderAdventModalHTML();
    document.getElementById('modalBackdrop').classList.add('open');
  }

  async function claimAdventDay(dayNum) {
    if (!requireAuth('Адвент-календарь')) return;
    const { todayKey, claimedToday, activeDay } = getActiveAdventDay();
    const targetDay = Number(dayNum || activeDay);
    if (claimedToday) {
      showTopRightToast('Уже получено', 'Возвращайтесь завтра в 00:00 МСК', true);
      return;
    }
    if (targetDay !== activeDay) {
      showTopRightToast('Недоступно', `Сейчас можно открыть только День ${activeDay}`, true);
      return;
    }
    if (!appState.sessionToken) {
      showTopRightToast('Требуется вход', 'Войдите в аккаунт для получения награды', true);
      return;
    }
    const d = await apiCall('/api/advent/claim', { day: targetDay });
    if (!d || !d.ok) {
      showTopRightToast('Адвент', (d && d.error) || 'Не удалось получить подарок', true);
      return;
    }
    if (d.user) {
      appState.bonusBalance = Number(d.user.bonusBalance || 0);
      appState.wagerRequired = Number(d.user.wagerRequired || 0);
      appState.spins = Number(d.user.spins || 0);
      appState.adventStreak = Number(d.user.adventStreak || 0);
      appState.adventLastDate = d.user.adventLastDate || todayKey;
    }
    saveState();
    document.getElementById('modalBody').innerHTML = renderAdventModalHTML();
    showTopRightToast(`День ${d.day} открыт!`, d.reward ? d.reward.label : 'Награда начислена');
  }

  function renderMissionCard(key, title, desc, cur, target, rewardTxt, claimed) {
    const clamped = Math.min(target, Math.max(0, Number(cur || 0)));
    const pct = Math.round((clamped / target) * 100);
    const isReady = clamped >= target && !claimed;
    return `
      <div class="mission-card-v2 ${isReady ? 'ready' : ''}">
        <div class="mission-top-row">
          <div>
            <strong>${title}</strong>
            <span>${desc}</span>
          </div>
          <span class="mission-reward">${rewardTxt}</span>
        </div>
        <div class="mission-prog-track"><div class="mission-prog-fill" style="width:${pct}%;"></div></div>
        <div class="mission-foot-row">
          <span>Прогресс: <b style="color:#fff;">${clamped} / ${target}</b> (${pct}%)</span>
          ${claimed
            ? `<span style="color:#4ade80;font-weight:800;">Получено ✓</span>`
            : (isReady
                ? `<button type="button" class="mission-claim-btn" onclick="claimMission('${key}')">Забрать</button>`
                : `<span>В процессе</span>`)}
        </div>
      </div>
    `;
  }

  async function claimMission(key) {
    if (!requireAuth('Миссии')) return;
    if (appState.sessionToken) {
      const r = await apiCall('/api/missions/claim', { missionKey: key });
      if (!r || !r.ok) {
        showTopRightToast('Миссия', (r && r.error) || 'Не удалось забрать награду', true);
        return;
      }
      if (r.user) {
        appState.realBalance = Number(r.user.realBalance || 0);
        appState.spins = Number(r.user.spins || 0);
        appState.missions = r.user.missions || appState.missions;
      }
      saveState();
      document.getElementById('modalBody').innerHTML = MODALS.missions.html();
      showTopRightToast('Награда получена!', `+${Number(r.rewardRub || 0).toFixed(2)} ₽ и +${r.rewardSpins || 1} осколок`);
      return;
    }
    const m = appState.missions || {};
    const table = { crash: [10, 'crashClaimed'], miner: [7, 'minerClaimed'], deposit: [10, 'depClaimed'] };
    if (!table[key]) return;
    m[table[key][1]] = true;
    appState.bonusBalance = +(Number(appState.bonusBalance || 0) + table[key][0]).toFixed(2);
    appState.wagerRequired = +(Number(appState.wagerRequired || 0) + table[key][0] * 10).toFixed(2);
    appState.spins = Number(appState.spins || 0) + 1;
    saveState();
    document.getElementById('modalBody').innerHTML = MODALS.missions.html();
    showTopRightToast('Награда зачислена на бонус!', `+${table[key][0].toFixed(2)} ₽ (вейджер x10) и +1 осколок`);
  }

  const MODALS = {
    missions: {
      title: 'Награды за миссии',
      html: () => {
        const m = appState.missions || { crashBets: 0, crashDone: false, crashClaimed: false, minerRounds: 0, minerDone: false, minerClaimed: false, depDone: false, depClaimed: false };
        return `
          <img src="13.jpg" data-base="13" onerror="tryNextExt(this)" class="race-banner-img" alt="Награды за миссии">
          ${renderMissionCard('crash', 'Испытание Бездны', '10 ставок в Бездне (Краш) • Вейджер x10', m.crashBets || 0, 10, '+10 ₽ бонус (x10) • 1 осколок', Boolean(m.crashClaimed))}
          ${renderMissionCard('miner', 'Страницы Гримуара', '5 раундов в Гримуаре • Вейджер x10', m.minerRounds || 0, 5, '+7 ₽ бонус (x10) • 1 осколок', Boolean(m.minerClaimed))}
          ${renderMissionCard('deposit', 'Дар сокровищницы', 'Пополнение от 100 ₽ • Вейджер x10', m.depDone ? 1 : 0, 1, '+10 ₽ бонус (x10) • 1 осколок', Boolean(m.depClaimed))}
          <button class="hero-btn gold-btn" onclick="openModal('altar')">Открыть Алтарь Рун</button>
        `;
      }
    },
    ranks: {
      title: 'Ранги Ордена ONEX',
      html: () => {
        const info = getCurrentRankInfo(appState.xp);
        return RANK_TIERS.map((t, i) => `
          <div class="rank-tier-row ${i === info.idx ? 'current' : ''}">
            <img src="${t.img}.jpg" data-base="${t.img}" onerror="tryNextExt(this)" alt="${t.name}" class="rank-tier-img">
            <div class="rank-tier-info">
              <strong>${i + 1}. ${t.name} (${t.minXp.toLocaleString('ru-RU')} XP)${i === info.idx ? ' • Текущий' : ''}</strong>
              <span>${t.perk}</span>
            </div>
          </div>
        `).join('');
      }
    },
    bonus_rules: {
      title: 'Бонусные условия и кэшбэк',
      html: () => `
        <h4>1. Бонусный баланс и вейджер</h4>
        <p>Бонусные рубли зачисляются на отдельный <b>Бонусный счёт</b>. Для Адвент-календаря действует вейджер <b>x20</b> (до 20 ₽ в 7-й день), для кэшбэка — <b>x15</b>, для миссий — <b>x10</b>.</p>
        <h4>2. Ежедневные предложения и Реферальная программа</h4>
        <p>Предложения обновляются каждый день в <b>00:00 МСК</b>. Реферал засчитывается и активирует подарки <b>только после минимального депозита от 50 ₽ или 2$</b>.</p>
        <h4>3. Как работает кэшбэк</h4>
        <p>Кэшбэк начисляется на бонусный баланс с вейджером <b>x15</b> и зависит от твоего ранга (от <b>2% до 7%</b>). Прогресс отыгрыша, остаток и кнопку отмены бонуса всегда можно посмотреть в <b>Профиль → Бонусы</b>.</p>
      `
    },
    terms: {
      title: 'Общие положения и условия',
      html: () => `
        <h4>1. Возраст и допуск</h4>
        <p>Платформа <b>ONEX</b> предназначена исключительно для совершеннолетних пользователей (<b>18+</b>). Регистрируясь и делая ставки, игрок подтверждает дееспособность и соблюдение правил площадки.</p>
        <h4>2. Учётная запись и баланс</h4>
        <p>Основной и бонусный балансы ведутся раздельно. Все игровые ходы и расчёты фиксируются на стороне сервера. Запрещены мультиаккаунты, попытки обхода лимитов и злоупотребление бонусами.</p>
        <h4>3. Выплаты и споры</h4>
        <p>Заявки на вывод проверяются перед отправкой. При любых спорных ситуациях обращайтесь в чат «Поддержка ONEX» с указанием ID аккаунта.</p>
      `
    },
    responsible: {
      title: 'Ответственная игра',
      html: () => `
        <h4>Игра — это развлечение, а не способ заработка</h4>
        <p>Относитесь к играм ONEX как к досугу. Заранее определяйте сумму, которую готовы потратить без ущерба для бюджета, и не пытайтесь отыграться любой ценой.</p>
        <h4>Полезные правила контроля</h4>
        <p>• Делайте регулярные перерывы и следите за временем сессии.<br>• Не играйте в состоянии усталости или сильных эмоций.<br>• Используйте лимит ставки и при необходимости обратитесь в поддержку для блокировки аккаунта.</p>
      `
    },
    bugs_exploits: {
      title: 'Баги и лазейки',
      html: () => `
        <h4>Аннулирование выигрышей при багах и лазейках</h4>
        <p>Мы вправе аннулировать вам выигрыш из-за нахождения багов. Если вы используете лазейки, выигрыш будет аннулирован полностью, а возвращён только начальный депозит.</p>
        <p style="margin-top:10px;">Спасибо за понимание — это связано с тем, что мы только открылись.</p>
      `
    },
    privacy: {
      title: 'Политика конфиденциальности',
      html: () => `
        <h4>Какие данные обрабатываются</h4>
        <p>Для работы аккаунта и истории операций сохраняются данные профиля (логин/почта, никнейм, ID, история ставок, пополнений и выводов, а также технические метаданные сессии для защиты от злоупотреблений).</p>
        <h4>Защита и передача данных</h4>
        <p>Пароли хранятся в хэшированном виде. Мы не передаём персональные данные третьим лицам без законных оснований, кроме случаев обработки платежей и требований безопасности.</p>
      `
    },
    aml: {
      title: 'AML Policy (Противодействие отмыванию средств)',
      html: () => `
        <h4>Контроль операций</h4>
        <p>Платформа ONEX придерживается принципов противодействия отмыванию средств и мошенническим операциям. Пополнение и вывод должны совершаться самим владельцем аккаунта с собственных реквизитов.</p>
        <h4>Ограничения при нарушениях</h4>
        <p>При выявлении подозрительной активности, транзитных переводов без игровой активности или попыток подмены данных вывод средств может быть приостановлен до выяснения обстоятельств.</p>
      `
    },
    kyc: {
      title: 'KYC Policy (Верификация личности)',
      html: () => `
        <h4>Когда требуется проверка</h4>
        <p>В стандартном режиме игра доступна после входа в аккаунт, однако при крупных выводах, смене реквизитов или спорных операциях служба безопасности может запросить подтверждение личности и принадлежности платёжного средства.</p>
        <h4>Сроки и конфиденциальность</h4>
        <p>Запрошенные сведения используются только для проверки безопасности аккаунта и защиты средств игрока от несанкционированного доступа.</p>
      `
    }
  };

  function openModal(key) {
    const backdrop = document.getElementById('modalBackdrop');
    const titleEl = document.getElementById('modalTitle');
    const bodyEl = document.getElementById('modalBody');
    if (key === 'deposit') refreshDepositView();
    else if (key === 'withdraw') { titleEl.textContent = 'Вывод средств'; bodyEl.innerHTML = renderWithdrawHTML(); }
    else if (key === 'altar') { if (!requireAuth('Алтарь Рун')) return; titleEl.textContent = 'Алтарь Рун ONEX'; bodyEl.innerHTML = renderAltarHTML(); }
    else if (MODALS[key]) { if ((key === 'missions' || key === 'advent') && !requireAuth(MODALS[key].title)) return; titleEl.textContent = MODALS[key].title; bodyEl.innerHTML = MODALS[key].html(); }
    backdrop.classList.add('open');
  }
  function closeModal() { clearTimeout(depState.loaderTimeout); document.getElementById('modalBackdrop').classList.remove('open'); }

  let heroAutoTimer = null;
  function goToHeroSlide(index) {
    const tr = document.getElementById('heroTrack');
    const dots = document.querySelectorAll('#heroDots .hero-dot');
    if (!tr || !dots.length) return;
    const total = dots.length;
    const target = ((index % total) + total) % total;
    tr.scrollTo({ left: target * tr.clientWidth, behavior: 'smooth' });
    dots.forEach((d, i) => d.classList.toggle('active', i === target));
    resetHeroAutoSlide();
  }
  function slideHero(dir) {
    const tr = document.getElementById('heroTrack');
    if (!tr) return;
    const cur = Math.round(tr.scrollLeft / Math.max(1, tr.clientWidth));
    goToHeroSlide(cur + dir);
  }
  function updateHeroDots() {
    const tr = document.getElementById('heroTrack');
    const dots = document.querySelectorAll('#heroDots .hero-dot');
    if (!tr || !dots.length) return;
    const idx = Math.round(tr.scrollLeft / Math.max(1, tr.clientWidth));
    dots.forEach((d, i) => d.classList.toggle('active', i === idx));
  }
  function resetHeroAutoSlide() {
    clearInterval(heroAutoTimer);
    heroAutoTimer = setInterval(() => {
      const tr = document.getElementById('heroTrack');
      const dots = document.querySelectorAll('#heroDots .hero-dot');
      if (!tr || !dots.length || tr.clientWidth <= 0) return;
      const cur = Math.round(tr.scrollLeft / Math.max(1, tr.clientWidth));
      const next = (cur + 1) % dots.length;
      tr.scrollTo({ left: next * tr.clientWidth, behavior: 'smooth' });
      dots.forEach((d, i) => d.classList.toggle('active', i === next));
    }, 8000);
  }
  (function initHeroAutoSlider() {
    const tr = document.getElementById('heroTrack');
    if (tr) {
      tr.addEventListener('touchstart', () => clearInterval(heroAutoTimer), { passive: true });
      tr.addEventListener('touchend', () => resetHeroAutoSlide(), { passive: true });
      tr.addEventListener('pointerdown', () => clearInterval(heroAutoTimer), { passive: true });
      tr.addEventListener('pointerup', () => resetHeroAutoSlide(), { passive: true });
    }
    resetHeroAutoSlide();
  })();

  function syncAuthHeader() {
    const authBtns = document.getElementById('topAuthBtns');
    const walletPill = document.getElementById('topWalletPill');
    if (!authBtns || !walletPill) return;
    authBtns.style.display = appState.loggedIn ? 'none' : 'flex';
    walletPill.style.display = appState.loggedIn ? 'flex' : 'none';
  }

  let regBonusEnabled = true;

  function toggleRegBonusBanner() {
    regBonusEnabled = !regBonusEnabled;
    const card = document.getElementById('regBonusBannerCard');
    const pill = document.getElementById('regBonusPill');
    if (card) {
      card.style.opacity = regBonusEnabled ? '1' : '0.55';
      card.style.filter = regBonusEnabled ? 'none' : 'grayscale(0.75)';
    }
    if (pill) {
      pill.textContent = regBonusEnabled ? 'Выбран' : 'Нажмите чтобы выбрать';
    }
  }

  function openAuthModal(mode) {
    const titleEl = document.getElementById('modalTitle');
    const bodyEl = document.getElementById('modalBody');
    const isReg = mode === 'register';
    titleEl.textContent = isReg ? 'Регистрация' : 'Вход';

    const regBannerHtml = isReg ? `
      <div class="auth-banner-card" id="regBonusBannerCard" onclick="toggleRegBonusBanner()">
        <img src="2.jpg" data-base="2" onerror="tryNextExt(this)" alt="Бонус при регистрации" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0.28;z-index:0;pointer-events:none;">
        <div style="position:relative;z-index:1;">
          <div class="auth-banner-top">
            <span style="font-size:11px;font-weight:700;color:#e6dff5;">Бонус при регистрации</span>
            <span class="auth-banner-pill" id="regBonusPill">${regBonusEnabled ? 'Выбран' : 'Нажмите чтобы выбрать'}</span>
          </div>
          <div class="auth-banner-title">+100% к первому депозиту от 100 рублей</div>
          <div class="auth-banner-sub">Активируется на странице пополнения при депозите от 100 ₽${localStorage.getItem('onex_ref_id') ? '<br><b style="color:#4ade80;">+ Подарок по реф-ссылке: +10 ₽ (x15) и +1 осколок после первого депозита от 50 ₽ / 2$!</b>' : ''}</div>
        </div>
      </div>
    ` : '';

    const switchHtml = isReg
      ? `<div class="auth-switch-link">Уже есть аккаунт? <button type="button" onclick="openAuthModal('login')">Войти по паролю</button></div>`
      : `<div class="auth-switch-link">Нет аккаунта? <button type="button" onclick="openAuthModal('register')">Зарегистрироваться</button></div>`;

    if (isReg) {
      bodyEl.innerHTML = `
        ${regBannerHtml}
        <label class="set-field-label">Почта</label>
        <input type="email" class="set-input" id="authLoginInput" placeholder="name@mail.com" autocomplete="email">
        <label class="set-field-label">Ник</label>
        <input type="text" class="set-input" id="authNickInput" placeholder="Ваш никнейм" autocomplete="nickname">
        <label class="set-field-label">Пароль</label>
        <input type="password" class="set-input" id="authPassInput" placeholder="Пароль (от 4 символов)" autocomplete="new-password">
        <label class="set-field-label">Повтор пароля</label>
        <input type="password" class="set-input" id="authPassRepeatInput" placeholder="Повторите пароль" autocomplete="new-password">
        <button type="button" class="hero-btn gold-btn" onclick="submitDirectRegister()">Зарегистрироваться</button>
        ${switchHtml}
      `;
    } else {
      bodyEl.innerHTML = `
        <label class="set-field-label">Почта</label>
        <input type="email" class="set-input" id="authLoginInput" placeholder="name@gmail.com" autocomplete="email">
        <label class="set-field-label">Пароль</label>
        <input type="password" class="set-input" id="authPassInput" placeholder="Ваш пароль" autocomplete="current-password">
        <button type="button" class="hero-btn gold-btn" onclick="submitAuth('login')">Войти</button>
        ${switchHtml}
      `;
    }
    document.getElementById('modalBackdrop').classList.add('open');
  }

  function logoutUser() {
    personalCashbackAmount = 0;
    appState = Object.assign({}, DEFAULT_STATE, {
      realBalance: 0,
      bonusBalance: 0,
      wagerRequired: 0,
      wagerProgress: 0,
      xp: 0,
      gamesPlayed: 0,
      totalWon: 0,
      referralsCount: 0,
      refEarned: 0,
      lastCashbackDate: '',
      payments: [],
      withdrawals: [],
      notifications: [],
      loggedIn: false,
      sessionToken: ''
    });
    saveState();
    updateCashbackUI();
    switchTab('home');
    showTopRightToast('Выход выполнен', 'Вы вышли из аккаунта');
  }

  function renderProfActiveBonuses() {
    const box = document.getElementById('profActiveBonusesList');
    if (!box) return;
    const bonusBal = Number(appState.bonusBalance || 0);
    const wReq = Number(appState.wagerRequired || 0);
    const wProg = Number(appState.wagerProgress || 0);
    const wLeft = Math.max(0, +(wReq - wProg).toFixed(2));
    const list = appState.activeBonuses || [];

    if (bonusBal <= 0 && wReq <= 0 && !list.length) {
      box.innerHTML = `<div class="prof-card" style="text-align:center;color:var(--text-muted);font-size:12.5px;">Активных бонусов и вейджеров нет.</div>`;
      return;
    }

    const wagerPct = wReq > 0 ? Math.min(100, Math.max(0, Math.round((wProg / wReq) * 100))) : 0;
    const wagerCard = (bonusBal > 0 || wReq > 0) ? `
      <div class="prof-bonus-hero-card">
        <img src="16.jpg" data-base="16" onerror="tryNextExt(this)" alt="Бонус ONEX" class="pb-bg">
        <div class="pb-inner">
          <div class="pb-top">
            <span class="pb-badge">Активный бонус</span>
            <button type="button" class="btn-cancel-bonus" onclick="cancelAllBonuses()">Отказаться от бонуса</button>
          </div>
          <div class="pb-amount">${bonusBal.toFixed(2)} ₽</div>
          <div class="pb-bar-row">
            <div class="pb-bar-track"><div class="pb-bar-fill" style="width:${wagerPct}%;"></div></div>
            <strong style="font-size:12px;color:var(--gold-bright);min-width:34px;text-align:right;">${wagerPct}%</strong>
          </div>
          <div class="pb-bar-meta">
            <span>Отыграно: <b style="color:#fff;">${wProg.toFixed(2)} ₽</b></span>
            <span>Осталось: <b style="color:var(--gold-bright);">${wLeft.toFixed(2)} ₽</b></span>
          </div>
        </div>
      </div>
    ` : '';

    const itemsHtml = list.map(b => `
      <div class="prof-card" style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
        <div>
          <strong style="display:block;font-size:13.5px;color:var(--gold-bright);">${b.title}</strong>
          <span style="font-size:12px;color:#fff;">Сумма: <b>${b.amount} ₽</b> • Вейджер: <b>${b.wager || 'x2'}</b></span>
        </div>
        <button class="btn-cancel-bonus" onclick="cancelActiveBonus('${b.uid}')">Отменить</button>
      </div>
    `).join('');

    box.innerHTML = wagerCard + itemsHtml;
  }

  async function cancelAllBonuses() {
    if (appState.sessionToken) {
      const r = await apiCall('/api/bonuses/cancel', {});
      if (r && r.ok && r.user) {
        appState.bonusBalance = Number(r.user.bonusBalance || 0);
        appState.wagerRequired = Number(r.user.wagerRequired || 0);
        appState.wagerProgress = Number(r.user.wagerProgress || 0);
      }
    }
    appState.bonusBalance = 0;
    appState.wagerRequired = 0;
    appState.wagerProgress = 0;
    appState.activeBonuses = [];
    saveState();
    showTopRightToast('Бонус отменён', 'Бонусный баланс и вейджер обнулены');
  }

  function cancelActiveBonus(uid) {
    const idx = (appState.activeBonuses || []).findIndex(b => b.uid === uid);
    if (idx === -1) return;
    const item = appState.activeBonuses[idx];
    appState.activeBonuses.splice(idx, 1);
    appState.bonusBalance = Math.max(0, Number(appState.bonusBalance || 0) - Number(item.amount || 0));
    if (!appState.activeBonuses.length) {
      appState.wagerRequired = 0;
      appState.wagerProgress = 0;
    }
    saveState();
    showTopRightToast('Бонус отменён', 'Отменено: ' + item.title);
  }

  function getMskNow() { return new Date(Date.now() + 3 * 3600 * 1000); }
  function getMskDateKey() {
    const m = getMskNow();
    const p = n => String(n).padStart(2, '0');
    return `${m.getUTCFullYear()}-${p(m.getUTCMonth() + 1)}-${p(m.getUTCDate())}`;
  }
  let personalCashbackAmount = 0;

  function getAccumulatedCashback() {
    return Math.max(0, Number(personalCashbackAmount || 0));
  }

  async function syncPersonalCashback() {
    if (!appState.loggedIn || !appState.sessionToken) {
      personalCashbackAmount = 0;
      updateCashbackUI();
      return;
    }
    const d = await apiCall('/api/cashback/status');
    if (d && d.ok) {
      personalCashbackAmount = Math.max(0, Number(d.amount || 0));
      if (d.claimedToday) {
        appState.lastCashbackDate = getMskDateKey();
      }
      updateCashbackUI();
    }
  }

  function updateCashbackUI() {
    const btn = document.getElementById('claimCashbackBtn');
    const pill = document.getElementById('cashbackAmountPill');
    const acc = getAccumulatedCashback();
    if (pill) pill.textContent = `Ваш кэшбэк: ${acc.toFixed(2)} ₽`;
    if (btn) {
      const claimedToday = appState.lastCashbackDate === getMskDateKey();
      btn.textContent = claimedToday ? 'Получено ✓' : 'Забрать';
      btn.disabled = claimedToday || acc <= 0;
    }
  }

  async function claimMondayCashback() {
    if (!requireAuth('Кэшбэк')) return;
    if (!appState.sessionToken) {
      showTopRightToast('Требуется вход', 'Войдите в аккаунт для получения кэшбэка', true);
      return;
    }
    const r = await apiCall('/api/cashback/claim', {});
    if (!r || !r.ok || !r.user) {
      showTopRightToast('Кэшбэк недоступен', (r && r.error) || 'Забрать кэшбэк можно только в понедельник по МСК', true);
      return;
    }
    personalCashbackAmount = 0;
    appState.bonusBalance = Number(r.user.bonusBalance || 0);
    appState.wagerRequired = Number(r.user.wagerRequired || 0);
    appState.wagerProgress = Number(r.user.wagerProgress || 0);
    appState.lastCashbackDate = r.user.lastCashbackDate || getMskDateKey();
    appState.activeBonuses = [{ uid: 'cb_' + Date.now(), title: 'Кэшбэк (вейджер x15)', amount: Number(r.amount || 0), wager: 'x15', date: getDateNowStr() }];
    saveState();
    showTopRightToast('Кэшбэк начислен', `+${Number(r.amount || 0).toFixed(2)} ₽ на бонусный баланс (вейджер x15)`);
  }

  async function claimRealAdvent() {
    if (!requireAuth('Адвент-календарь')) return;
    const todayKey = getMskDateKey();
    if (appState.sessionToken) {
      try {
        const res = await fetch('/api/advent/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-session-token': appState.sessionToken }
        });
        const d = await res.json();
        if (d && d.ok && d.user) {
          appState.bonusBalance = Number(d.user.bonusBalance || 0);
          appState.spins = Number(d.user.spins || 0);
          appState.adventStreak = Number(d.user.adventStreak || 0);
          appState.adventLastDate = todayKey;
        }
      } catch (e) {}
    }
    appState.adventLastDate = todayKey;
    saveState();
    openDepositModal('daily10');
  }

  async function apiCall(url, payload) {
    try {
      const headers = { 'x-session-token': appState.sessionToken || '' };
      if (payload) headers['Content-Type'] = 'application/json';
      const opts = payload ? { method: 'POST', headers, body: JSON.stringify(payload) } : { method: 'GET', headers };
      const res = await fetch(url, opts);
      return await res.json().catch(() => null);
    } catch (e) { return null; }
  }

  async function submitDirectRegister() {
    const emailVal = (document.getElementById('authLoginInput').value || '').trim().toLowerCase();
    const nickVal = (document.getElementById('authNickInput').value || '').trim();
    const pass = (document.getElementById('authPassInput').value || '').trim();
    const repPass = (document.getElementById('authPassRepeatInput').value || '').trim();
    if (!emailVal || !emailVal.includes('@')) {
      showTopRightToast('Ошибка почты', 'Введите корректную почту', true);
      return;
    }
    if (nickVal.length < 2) {
      showTopRightToast('Ошибка ника', 'Введите ник (от 2 символов)', true);
      return;
    }
    if (pass.length < 4) {
      showTopRightToast('Слабый пароль', 'Пароль должен быть от 4 символов', true);
      return;
    }
    if (pass !== repPass) {
      showTopRightToast('Ошибка пароля', 'Пароли не совпадают', true);
      return;
    }
    const refId = localStorage.getItem('onex_ref_id') || null;
    const apiRes = await apiCall('/api/auth/register-direct', {
      email: emailVal,
      nickname: nickVal,
      password: pass,
      repeatPassword: repPass,
      refId,
      claimRegBonus: Boolean(regBonusEnabled)
    });
    if (!apiRes || !apiRes.ok || !apiRes.user) {
      showTopRightToast('Ошибка регистрации', (apiRes && apiRes.error) || 'Ошибка регистрации', true);
      return;
    }
    appState.serverId = apiRes.user.id;
    appState.publicId = apiRes.user.publicId;
    appState.sessionToken = apiRes.user.sessionToken || '';
    appState.nickname = nickVal;
    appState.email = emailVal;
    appState.savedEmail = emailVal;
    appState.realBalance = 0;
    appState.bonusBalance = 0;
    appState.wagerRequired = 0;
    appState.wagerProgress = 0;
    appState.xp = 0;
    appState.spins = 0;
    appState.gamesPlayed = 0;
    appState.totalWon = 0;
    appState.referralsCount = 0;
    appState.refEarned = 0;
    appState.loggedIn = true;
    saveState();
    closeModal();
    openDepositModal();
  }

  async function submitAuth(mode) {
    const emailVal = (document.getElementById('authLoginInput').value || '').trim().toLowerCase();
    const pass = (document.getElementById('authPassInput').value || '').trim();
    if (!emailVal || !emailVal.includes('@')) {
      showTopRightToast('Ошибка входа', 'Укажите корректную почту', true);
      return;
    }
    if (pass.length < 4) {
      showTopRightToast('Ошибка входа', 'Укажите пароль (от 4 символов)', true);
      return;
    }
    const apiRes = await apiCall('/api/auth', {
      mode: 'login',
      email: emailVal,
      username: emailVal,
      password: pass
    });
    if (apiRes && apiRes.ok && apiRes.user) {
      appState.savedEmail = emailVal;
      appState.serverId = apiRes.user.id;
      appState.publicId = apiRes.user.publicId;
      appState.sessionToken = apiRes.user.sessionToken || '';
      appState.nickname = apiRes.user.nickname;
      appState.realBalance = apiRes.user.realBalance;
      appState.bonusBalance = apiRes.user.bonusBalance;
      appState.wagerRequired = apiRes.user.wagerRequired || 0;
      appState.wagerProgress = apiRes.user.wagerProgress || 0;
      appState.xp = apiRes.user.xp;
      appState.spins = apiRes.user.spins;
      appState.runeCounts = apiRes.user.runeCounts;
      appState.gamesPlayed = apiRes.user.gamesPlayed || 0;
      appState.totalWon = apiRes.user.totalWon || 0;
      appState.referralsCount = apiRes.user.referralsCount || 0;
      appState.refEarned = apiRes.user.refEarned || 0;
      appState.partnerPct = apiRes.user.partnerPct || 0;
      appState.missions = apiRes.user.missions || appState.missions;
      appState.purchasedChestKeys = Number(apiRes.user.purchasedChestKeys || 0);
      appState.lastChestOpenDate = String(apiRes.user.lastChestOpenDate || '');
      appState.loggedIn = true;
      saveState();
      closeModal();
      showTopRightToast('Готово', 'Вы вошли как ' + appState.nickname);
      return;
    }
    showTopRightToast('Ошибка входа', (apiRes && apiRes.error) || 'Ошибка авторизации', true);
  }

  function openPartnerBotCheck() {
    if (!requireAuth('ONEX Partners')) return;
    const rInfo = getCurrentRankInfo(appState.xp);
    const gamesCnt = Number(appState.gamesPlayed || 0);
    closeModal();
    openChat();
    appendChatMsg('user', 'Подать заявку в ONEX Partners');
    setTimeout(() => {
      appendChatMsg(
        'bot',
        `<b>ONEX Partners</b> открыта для каналов, стримеров, комьюнити и <b>постоянных игроков ONEX</b>!<br><br>` +
        `<b>Преимущества партнёрки:</b><br>` +
        `• Индивидуальный <b>% с депозитов</b> рефералов сразу на реальный баланс<br>` +
        `• Личный именной <b>промокод</b> для друзей и подписчиков<br>` +
        `• <b>Приоритетные выплаты</b> и прямая связь с куратором<br>` +
        `• Подарки рефералам после первого депозита от 50 ₽ / 2$<br><br>` +
        `Ваш ранг: <b>${rInfo.tier.name}</b> • Сыграно раундов: <b>${gamesCnt}</b>.<br>` +
        `Напишите сюда ваш Telegram или ссылку на канал/профиль (если вы постоянный игрок — просто напишите «Постоянный игрок» и сколько друзей готовы приглашать), и Поддержка ONEX рассмотрит заявку!`
      );
    }, 280);
  }

  function updateRealProfileMeta() {
    const idEl = document.getElementById('profIdSpan');
    const displayId = appState.publicId || (appState.serverId ? (100000 + Number(appState.serverId)) : '—');
    if (idEl) idEl.textContent = 'ID: ' + displayId;

    const gEl = document.getElementById('statGamesCount');
    if (gEl) gEl.textContent = String(appState.gamesPlayed || 0);

    const wEl = document.getElementById('statTotalWonVal');
    if (wEl) wEl.textContent = Number(appState.totalWon || 0).toFixed(2) + ' ₽';

    const refCnt = document.getElementById('profRefCount');
    if (refCnt) refCnt.textContent = String(appState.referralsCount || 0);

    const refEarn = document.getElementById('profRefEarned');
    if (refEarn) refEarn.textContent = Number(appState.refEarned || 0).toFixed(2) + ' ₽';

    const refInp = document.getElementById('profRefLinkInput');
    if (refInp && displayId !== '—') refInp.value = window.location.origin + '/?ref=' + displayId;
  }

  async function refreshUserFromServer() {
    if (!appState.sessionToken) {
      try {
        const lsTok = localStorage.getItem('onex_session_token') || '';
        if (lsTok) appState.sessionToken = lsTok;
      } catch (_) {}
    }
    if (!appState.sessionToken) return;
    const d = await apiCall('/api/me');
    if (d && d.ok && d.user) {
      appState.serverId = d.user.id;
      appState.publicId = d.user.publicId;
      appState.nickname = d.user.nickname;
      appState.realBalance = d.user.realBalance;
      appState.bonusBalance = d.user.bonusBalance;
      appState.wagerRequired = d.user.wagerRequired || 0;
      appState.wagerProgress = d.user.wagerProgress || 0;
      appState.xp = d.user.xp;
      appState.spins = d.user.spins;
      appState.runeCounts = d.user.runeCounts;
      appState.gamesPlayed = d.user.gamesPlayed || 0;
      appState.totalWon = d.user.totalWon || 0;
      appState.referralsCount = d.user.referralsCount || 0;
      appState.refEarned = d.user.refEarned || 0;
      appState.partnerPct = d.user.partnerPct || 0;
      appState.missions = d.user.missions || appState.missions;
      appState.usedBonuses = d.user.usedBonuses || [];
      if (Array.isArray(d.personalOffers)) {
        appState.personalOffers = d.personalOffers;
      }
      appState.usedPromos = d.user.usedPromos || [];
      appState.lastCashbackDate = d.user.lastCashbackDate || '';
      if (d.user.purchasedChestKeys !== undefined) appState.purchasedChestKeys = Number(d.user.purchasedChestKeys || 0);
      if (d.user.lastChestOpenDate !== undefined) appState.lastChestOpenDate = String(d.user.lastChestOpenDate || '');
      if (Number(appState.bonusBalance || 0) <= 0 && Number(appState.wagerRequired || 0) <= 0) {
        appState.activeBonuses = [];
      }
      if (Array.isArray(d.payments)) {
        appState.payments = d.payments.map(p => ({
          id: 'DEP-' + p.id,
          methodId: p.method || 'VTB',
          amount: Number(p.amount || 0),
          date: p.created_at || '',
          status: p.status === 'approved' ? 'ok' : (p.status === 'rejected' ? 'err' : 'wait'),
          statusText: p.status === 'approved' ? 'Зачислено' : (p.status === 'rejected' ? 'Отклонено' : 'На проверке')
        }));
      }
      if (Array.isArray(d.withdrawals)) {
        appState.withdrawals = d.withdrawals
          .filter(w => w.status !== 'cancelled')
          .map(w => ({
            id: 'WD-' + w.id,
            methodId: w.method || 'VTB',
            amount: Number(w.amount || 0),
            wallet: w.details || '',
            date: w.created_at || '',
            status: w.status === 'approved' ? 'ok' : (w.status === 'rejected' ? 'err' : 'wait')
          }));
      }
      if (Array.isArray(d.bets)) {
        GAMES_HIST.length = 0;
        d.bets.forEach(b => GAMES_HIST.push({
          id: b.id,
          game: b.game_name || 'Игра',
          bet: Number(b.bet_amount || 0).toFixed(2) + ' ₽',
          coeff: 'x' + Number(b.coeff || 0).toFixed(2),
          win: Number(b.win_amount || 0).toFixed(2) + ' ₽',
          isWin: Number(b.is_win || 0) === 1,
          date: b.created_at || ''
        }));
      }
      if (Array.isArray(d.notifications)) {
        appState.notifications = d.notifications;
      }
      if (d.dailyBuff) renderDailyBuff(d.dailyBuff);
      saveState();
    }
  }

  function toggleSoundPref(checked) {
    appState.soundEnabled = Boolean(checked);
    try { localStorage.setItem('onex_sound_enabled', appState.soundEnabled ? '1' : '0'); } catch (e) {}
    saveState();
    showTopRightToast('Звук', appState.soundEnabled ? 'Звуки игр включены' : 'Звуки игр выключены');
  }

  function updateNotifBadge() {
    const badge = document.getElementById('notifBadge');
    if (!badge) return;
    const list = Array.isArray(appState.notifications) ? appState.notifications : [];
    const unread = list.filter(n => !n.read).length;
    badge.textContent = String(unread);
    badge.style.display = unread > 0 ? 'flex' : 'none';
  }

  async function openNotificationsModal() {
    if (!requireAuth('Уведомления')) return;
    const list = Array.isArray(appState.notifications) ? appState.notifications : [];
    document.getElementById('modalTitle').textContent = 'Уведомления';
    document.getElementById('modalBody').innerHTML = list.length
      ? list.map(n => `
          <div class="notif-item ${n.read ? '' : 'unread'}">
            <div class="notif-item-head">
              <strong>${n.title || 'ONEX'}</strong>
              <span>${n.time || ''}</span>
            </div>
            <p>${n.text || ''}</p>
          </div>
        `).join('')
      : `<div style="text-align:center;padding:24px 8px;color:var(--text-muted);">Новых уведомлений пока нет.</div>`;
    document.getElementById('modalBackdrop').classList.add('open');

    if (list.some(n => !n.read)) {
      list.forEach(n => { n.read = true; });
      saveState();
      if (appState.sessionToken) apiCall('/api/notifications/read', {});
    }
  }

  function renderDailyBuff(buff) {
    if (!buff) return;
    const tEl = document.getElementById('bonusesBuffTitle');
    const dEl = document.getElementById('bonusesBuffDesc');
    const pEl = document.getElementById('bonusesBuffPill');
    if (tEl) tEl.textContent = 'Пророчество дня • ' + (buff.title || 'Печать Ордена');
    if (dEl) dEl.textContent = buff.desc || '';
    if (pEl) pEl.textContent = buff.badge || '×2 XP сегодня';
  }

  async function loadDailyBuff() {
    const d = await apiCall('/api/daily-buff');
    if (d && d.ok && d.buff) renderDailyBuff(d.buff);
  }

  async function loadDynamicTournaments() {
    const d = await apiCall('/api/tournaments');
    if (!d || !d.ok || !Array.isArray(d.tournaments)) return;
    const nowMs = Date.now();
    const localOnly = TOURNAMENTS_DATA.filter(t => String(t.id).startsWith('local_'));
    const mapped = d.tournaments.map(t => ({
      id: 'db_' + t.id,
      status: (t.status === 'done' || Number(t.ends_at || nowMs) <= nowMs) ? 'done' : 'active',
      title: t.title,
      game: t.game_name || 'Бездна (Краш)',
      rule: t.rule || 'Турнир на 3 или 7 дней!',
      prize: t.prize || '150–300 ₽',
      players: Number(t.real_players || 0),
      places: Number(t.places || 10),
      img: t.img_base || '7',
      endsAtMs: Number(t.ends_at || (nowMs + 3 * 86400000)),
      leaders: Array.isArray(t.leaders) && t.leaders.length ? t.leaders : [{ name: 'Пока нет участников', score: '0.0 ₽' }]
    }));
    if (mapped.length > 0) {
      TOURNAMENTS_DATA.length = 0;
      localOnly.forEach(x => TOURNAMENTS_DATA.push(x));
      mapped.forEach(x => TOURNAMENTS_DATA.push(x));
    }
    ensureActiveTournamentsExist();
    persistLocalTournaments();
    renderTournamentsTab();
    renderHomeTournaments();
    const activeCnt = TOURNAMENTS_DATA.filter(t => t.status === 'active').length;
    const badge = document.getElementById('navTournBadge');
    if (badge) { badge.textContent = String(activeCnt); badge.style.display = activeCnt > 0 ? 'flex' : 'none'; }
  }

  let activeWinsFilter = 'all';
  const REAL_WIN_SEEN_IDS = new Set();
  const LIVE_RECENT_WINS = [];
  const LIVE_HIGH_WINS = [];
  const LIVE_SIM_GAMES = [
    { name: 'Бездна (Краш)', img: '3', weight: 26, coeffs: [1.18, 1.32, 1.48, 1.74, 2.05, 2.42, 3.15, 4.60, 6.80, 9.40, 14.20] },
    { name: 'Падение Искры', img: 'game_plinko', weight: 24, coeffs: [1.20, 1.40, 1.60, 2.00, 2.50, 3.00, 4.00, 5.50, 8.00, 13.00] },
    { name: 'Гримуар', img: '5', weight: 18, coeffs: [1.24, 1.48, 1.78, 2.15, 2.68, 3.45, 4.90, 6.80] },
    { name: 'Башня Теней', img: '6', weight: 12, coeffs: [1.32, 1.75, 2.34, 3.12, 4.20, 5.60] },
    { name: 'Весы Бездны', img: 'game_dice', weight: 8, coeffs: [1.25, 1.50, 1.96, 2.45, 3.30, 4.90] },
    { name: 'Плита Пророчеств', img: 'game_keno', weight: 7, coeffs: [1.50, 2.10, 3.20, 4.80, 7.50] },
    { name: 'Печать Затмения', img: 'game_coin', weight: 5, coeffs: [1.92, 3.68, 7.05] }
  ];
  const LIVE_SIM_POOL_USERS = [
    '148****', '219****', '274****', '306****', '342****', '389****', '417****', '452****',
    '491****', '518****', '563****', '594****', '627****', '658****', '684****', '712****',
    '739****', '764****', '791****', '815****', '847****', '873****', '904****', '936****', '968****'
  ];
  let lastSimUser = '';
  let simWinSeq = 1;

  function pickWeightedGame() {
    const total = LIVE_SIM_GAMES.reduce((s, g) => s + g.weight, 0);
    let r = Math.random() * total;
    for (let i = 0; i < LIVE_SIM_GAMES.length; i++) {
      r -= LIVE_SIM_GAMES[i].weight;
      if (r <= 0) return LIVE_SIM_GAMES[i];
    }
    return LIVE_SIM_GAMES[0];
  }

  function makeRealisticSimWin(forceBig) {
    let user = LIVE_SIM_POOL_USERS[Math.floor(Math.random() * LIVE_SIM_POOL_USERS.length)];
    if (user === lastSimUser) {
      user = LIVE_SIM_POOL_USERS[(LIVE_SIM_POOL_USERS.indexOf(user) + 3) % LIVE_SIM_POOL_USERS.length];
    }
    lastSimUser = user;
    const g = pickWeightedGame();
    const bets = forceBig ? [20, 25, 30, 40, 50, 75, 100] : [5, 8, 10, 12, 15, 20, 25, 30, 40, 50];
    const bet = bets[Math.floor(Math.random() * bets.length)];
    let coeffPool = g.coeffs;
    if (forceBig) {
      coeffPool = g.coeffs.filter(c => bet * c >= 52);
      if (!coeffPool.length) coeffPool = [g.coeffs[g.coeffs.length - 1]];
    } else {
      // Slightly bias towards natural everyday multipliers
      const roll = Math.random();
      if (roll < 0.72) coeffPool = g.coeffs.slice(0, Math.max(2, Math.ceil(g.coeffs.length * 0.55)));
      else if (roll < 0.93) coeffPool = g.coeffs.slice(Math.floor(g.coeffs.length * 0.35), Math.max(3, Math.ceil(g.coeffs.length * 0.85)));
    }
    let coeff = coeffPool[Math.floor(Math.random() * coeffPool.length)];
    if (g.name === 'Бездна (Краш)') {
      coeff = +(coeff * (0.94 + Math.random() * 0.14)).toFixed(2);
    }
    let amount = +(bet * coeff).toFixed(1);
    if (forceBig && amount < 52) {
      coeff = +(Math.max(coeff, 55 / bet)).toFixed(2);
      amount = +(bet * coeff).toFixed(1);
    }
    return {
      id: 'sim_' + (simWinSeq++) + '_' + Date.now(),
      masked_user: user,
      game_name: g.name,
      img_base: g.img,
      coeff,
      amount
    };
  }

  function buildWinCardHTML(w, isNew, showCoeff) {
    const digitsOnly = String(w.masked_user || '').replace(/\D/g, '').slice(0, 3) || '751';
    const isGrimoireSlot = /гримуар затмен/i.test(String(w.game_name || ''));
    const imgBase = isGrimoireSlot ? '4' : (w.img_base || '3');
    const gameTitle = w.game_name || 'Бездна (Краш)';
    const coeffHtml = (showCoeff && w.coeff && Number(w.coeff) > 0)
      ? `<span class="win-mult-badge">x${Number(w.coeff).toFixed(2)}</span>`
      : '';
    return `
      <div class="win-card${isNew ? ' win-fly-in' : ''}" data-win-id="${w.id}">
        <img src="${imgBase}.jpg" data-base="${imgBase}" onerror="tryNextExt(this)" alt="${gameTitle}" class="win-thumb">
        <div class="win-info">
          <span class="win-user">${digitsOnly}****</span>
          <span class="win-game">${gameTitle}</span>
          <div>${coeffHtml}<span class="win-amount">${Number(w.amount).toFixed(1)} ₽</span></div>
        </div>
      </div>
    `;
  }

  function prependWinCardToRow(rowId, w, showCoeff, maxItems) {
    const row = document.getElementById(rowId);
    if (!row) return;
    if (row.querySelector(`[data-win-id="${w.id}"]`)) return;
    const temp = document.createElement('div');
    temp.innerHTML = buildWinCardHTML(w, true, showCoeff).trim();
    const card = temp.firstElementChild;
    if (!card) return;
    row.insertBefore(card, row.firstChild);
    while (row.children.length > (maxItems || 16)) {
      row.removeChild(row.lastElementChild);
    }
  }

  function pushLiveWinItem(w, animate) {
    if (!w || !w.id) return;
    LIVE_RECENT_WINS.unshift(w);
    if (LIVE_RECENT_WINS.length > 24) LIVE_RECENT_WINS.length = 24;
    if (animate) {
      prependWinCardToRow('liveBigWinsRow', w, true, 16);
    }
    if (Number(w.amount || 0) >= 50) {
      LIVE_HIGH_WINS.unshift(w);
      if (LIVE_HIGH_WINS.length > 20) LIVE_HIGH_WINS.length = 20;
      if (animate) {
        prependWinCardToRow('liveHighWinsRow', w, true, 14);
      }
    }
    renderTop3Day(LIVE_HIGH_WINS.length >= 3 ? LIVE_HIGH_WINS : LIVE_RECENT_WINS);
  }

  function renderFullLiveWinsRows() {
    const rowRecent = document.getElementById('liveBigWinsRow');
    if (rowRecent && LIVE_RECENT_WINS.length) {
      rowRecent.innerHTML = LIVE_RECENT_WINS.slice(0, 14).map(w => buildWinCardHTML(w, false, true)).join('');
    }
    const rowHigh = document.getElementById('liveHighWinsRow');
    if (rowHigh && LIVE_HIGH_WINS.length) {
      rowHigh.innerHTML = LIVE_HIGH_WINS.slice(0, 12).map(w => buildWinCardHTML(w, false, true)).join('');
    }
    renderTop3Day(LIVE_HIGH_WINS.length >= 3 ? LIVE_HIGH_WINS : LIVE_RECENT_WINS);
  }

  function seedInitialLiveWins() {
    if (LIVE_RECENT_WINS.length > 0) return;
    for (let i = 0; i < 6; i++) {
      const wBig = makeRealisticSimWin(true);
      LIVE_HIGH_WINS.push(wBig);
    }
    for (let i = 0; i < 10; i++) {
      const wReg = makeRealisticSimWin(i === 2 || i === 6);
      LIVE_RECENT_WINS.push(wReg);
    }
    renderFullLiveWinsRows();
  }

  function setWinsFilter(mode) {
    activeWinsFilter = (mode === 'big' || mode === 'mult') ? mode : 'all';
    ['all', 'big', 'mult'].forEach(k => {
      const b = document.getElementById('winsTab-' + k);
      if (b) b.classList.toggle('active', activeWinsFilter === k);
    });
    loadLiveBigWins();
  }

  async function loadLiveBigWins() {
    const d = await apiCall('/api/big-wins?filter=' + encodeURIComponent(activeWinsFilter));
    if (d && d.ok && Array.isArray(d.wins) && d.wins.length) {
      // Prepend only newly arrived real wins from server
      const fresh = d.wins.filter(w => {
        const key = 'r_' + w.id;
        if (REAL_WIN_SEEN_IDS.has(key)) return false;
        REAL_WIN_SEEN_IDS.add(key);
        return true;
      });
      fresh.reverse().forEach(w => {
        pushLiveWinItem({
          id: 'real_' + w.id,
          masked_user: w.masked_user,
          game_name: w.game_name || 'Бездна (Краш)',
          img_base: w.img_base || '3',
          coeff: Number(w.coeff || 0),
          amount: Number(w.amount || 0)
        }, true);
      });
    }
  }

  function renderTop3Day(winsList) {
    const box = document.getElementById('top3DayList');
    if (!box || !Array.isArray(winsList)) return;
    const agg = {};
    winsList.forEach(w => {
      const uid = (String(w.masked_user || '').replace(/\D/g, '').slice(0, 3) || '751') + '****';
      const amt = Number(w.amount || 0);
      if (!agg[uid] || amt > agg[uid].amount) {
        agg[uid] = { user: uid, game: w.game_name || 'ONEX', amount: amt };
      }
    });
    const top3 = Object.values(agg).sort((a, b) => b.amount - a.amount).slice(0, 3);
    if (!top3.length) return;
    box.innerHTML = top3.map((item, idx) => `
      <div class="top3-item rank-${idx + 1}">
        <div class="top3-left">
          <span class="top3-medal">${idx + 1}</span>
          <div class="top3-meta">
            <strong>${item.user}</strong>
            <span>${item.game}</span>
          </div>
        </div>
        <span class="top3-win">${item.amount.toFixed(1)} ₽</span>
      </div>
    `).join('');
  }

  async function loadLiveHighWins() {
    const d = await apiCall('/api/big-wins?filter=big');
    if (d && d.ok && Array.isArray(d.wins) && d.wins.length) {
      d.wins.slice().reverse().forEach(w => {
        const key = 'rh_' + w.id;
        if (REAL_WIN_SEEN_IDS.has(key)) return;
        REAL_WIN_SEEN_IDS.add(key);
        const item = {
          id: 'realh_' + w.id,
          masked_user: w.masked_user,
          game_name: w.game_name || 'Бездна (Краш)',
          img_base: w.img_base || '3',
          coeff: Number(w.coeff || 0),
          amount: Number(w.amount || 0)
        };
        LIVE_HIGH_WINS.unshift(item);
        if (LIVE_HIGH_WINS.length > 20) LIVE_HIGH_WINS.length = 20;
        prependWinCardToRow('liveHighWinsRow', item, true, 14);
      });
      renderTop3Day(LIVE_HIGH_WINS.length >= 3 ? LIVE_HIGH_WINS : LIVE_RECENT_WINS);
    }
  }

  (function startLiveWinsTicker() {
    seedInitialLiveWins();
    let ticksSinceBig = 0;
    function scheduleNext() {
      const delayMs = 2800 + Math.floor(Math.random() * 4400); // natural 2.8s - 7.2s rhythm
      setTimeout(() => {
        if (!document.hidden) {
          ticksSinceBig++;
          const forceBig = ticksSinceBig >= 5 || Math.random() < 0.18;
          if (forceBig) ticksSinceBig = 0;
          const item = makeRealisticSimWin(forceBig);
          pushLiveWinItem(item, true);
        }
        scheduleNext();
      }, delayMs);
    }
    scheduleNext();
  })();

  async function joinTournament(id, title) {
    if (!requireAuth('Турниры')) return;
    if (appState.sessionToken && String(id).startsWith('db_')) {
      const r = await apiCall('/api/tournaments/join', { tournamentId: id });
      if (r && r.ok && r.user) {
        appState.joinedTournaments = r.user.joinedTournaments || appState.joinedTournaments;
      }
    }
    if (!appState.joinedTournaments.includes(id)) {
      appState.joinedTournaments.push(id);
    }
    saveState();
    renderTournamentsTab();
    renderHomeTournaments();
    loadDynamicTournaments();
    showTopRightToast('Вы в турнире!', title + ' — делайте ставки в игре турнира!');
  }

  // Sync balance from slot (grimoire-eclipse (4).html) via storage event & postMessage
  window.addEventListener('storage', (e) => {
    if (e.key === 'onex_state_v3' && e.newValue) {
      try {
        const parsed = JSON.parse(e.newValue);
        if (parsed && typeof parsed === 'object') {
          if (typeof parsed.realBalance === 'number' && Number.isFinite(parsed.realBalance)) {
            appState.realBalance = Math.max(0, Math.round(parsed.realBalance * 100) / 100);
            syncUI();
          }
        }
      } catch (err) {}
    } else if (e.key === LOCAL_TOURNS_STORAGE_KEY) {
      const updated = getInitialTournamentsList();
      TOURNAMENTS_DATA.length = 0;
      updated.forEach(x => TOURNAMENTS_DATA.push(x));
      renderTournamentsTab();
      renderHomeTournaments();
    }
  });

  window.addEventListener('message', (ev) => {
    const d = ev && ev.data;
    if (!d) return;
    if (d.type === 'ONEX_BALANCE_SYNC' && typeof d.balance === 'number' && Number.isFinite(d.balance)) {
      appState.realBalance = Math.max(0, Math.round(d.balance * 100) / 100);
      saveState();
    } else if (d.type === 'ONEX_USER_SYNC') {
      if (d.user && typeof d.user === 'object') {
        if (typeof d.user.realBalance === 'number' && Number.isFinite(d.user.realBalance)) {
          appState.realBalance = Math.max(0, Math.round(d.user.realBalance * 100) / 100);
        }
        if (typeof d.user.bonusBalance === 'number' && Number.isFinite(d.user.bonusBalance)) {
          appState.bonusBalance = Math.max(0, Math.round(d.user.bonusBalance * 100) / 100);
        }
        saveState();
      } else if (typeof d.realBalance === 'number' && Number.isFinite(d.realBalance)) {
        appState.realBalance = Math.max(0, Math.round(d.realBalance * 100) / 100);
        if (typeof d.bonusBalance === 'number' && Number.isFinite(d.bonusBalance)) {
          appState.bonusBalance = Math.max(0, Math.round(d.bonusBalance * 100) / 100);
        }
        saveState();
      }
    }
  });

  (function initLiveOnline() {
    let sid = localStorage.getItem('onex_sid');
    if (!sid) { sid = 's_' + Math.random().toString(36).slice(2); localStorage.setItem('onex_sid', sid); }
    async function pingOnline() {
      const d = await apiCall('/api/online/ping', { sessionId: sid });
      const el = document.getElementById('onlineCountVal');
      if (d && d.ok && el) el.textContent = String(d.online || 1);
    }
    pingOnline();
    setInterval(pingOnline, 10000);
  })();

  (function captureRef() {
    try {
      const p = new URLSearchParams(window.location.search);
      const r = p.get('ref');
      if (r) localStorage.setItem('onex_ref_id', String(r));
    } catch (e) {}
  })();

  syncUI();
  renderTournamentsTab();
  renderHomeTournaments();
  loadDailyBuff();
  refreshUserFromServer(); syncPersonalCashback();
  loadDynamicTournaments();
  loadLiveBigWins();
  loadLiveHighWins();
  setInterval(() => { refreshUserFromServer(); syncPersonalCashback(); loadDynamicTournaments(); loadLiveBigWins(); loadLiveHighWins(); }, 6000);

  // ===== NEW YEAR SNOWFALL =====
  (function initNySnow() {
    const layer = document.getElementById('nySnowLayer');
    if (!layer) return;
    setInterval(() => {
      if (layer.childElementCount > 20) return;
      const el = document.createElement('div');
      el.className = 'ny-snowflake';
      el.textContent = '❄';
      const size = 9 + Math.random() * 9;
      const left = Math.random() * 100;
      const dur = 6 + Math.random() * 5;
      el.style.left = left + 'vw';
      el.style.fontSize = size + 'px';
      el.style.opacity = (0.3 + Math.random() * 0.45).toFixed(2);
      el.style.transition = `transform ${dur}s linear, opacity ${dur}s linear`;
      layer.appendChild(el);
      requestAnimationFrame(() => {
        el.style.transform = `translate(${(Math.random() * 70 - 35).toFixed(0)}px, 105vh) rotate(${(Math.random() * 360).toFixed(0)}deg)`;
        el.style.opacity = '0';
      });
      setTimeout(() => el.remove(), dur * 1000 + 200);
    }, 480);
  })();


  // ===== TELEGRAM CHANNEL LINK (ЗАМЕНИ НА СВОЮ ССЫЛКУ ПРИ НЕОБХОДИМОСТИ) =====
  const ONEX_TG_URL = 'https://t.me/onex_casino001';
  function openTelegramChannel() {
    window.open(ONEX_TG_URL, '_blank', 'noopener,noreferrer');
  }

  // ===== GAME CATEGORY FILTERS =====
  function filterHomeGames(cat) {
    ['all', 'crash', 'fast'].forEach(k => {
      const btn = document.getElementById('gf-' + k);
      if (btn) btn.classList.toggle('active', k === cat);
    });
    const cards = document.querySelectorAll('#homeGamesTrack .game-card');
    cards.forEach(c => {
      const gcat = c.getAttribute('data-gcat') || 'fast';
      c.style.display = (cat === 'all' || gcat === cat) ? '' : 'none';
    });
    const track = document.getElementById('homeGamesTrack');
    if (track) track.scrollTo({ left: 0, behavior: 'smooth' });
  }



  // ===== WINTER CHEST ROULETTE (ONLY WINTER RUNE + EXACT COINS, NO %, WEB AUDIO SOUNDS, MINI WIN POPUP) =====
  const WINTER_CHEST_ITEMS = [
    { id: 'rub_5',    type: 'rub',   amount: 5,   label: '5 ₽',         img: 'ny_coins',  tier: 'common', weight: 34.0 },
    { id: 'rub_10',   type: 'rub',   amount: 10,  label: '10 ₽',        img: 'ny_coins',  tier: 'common', weight: 26.0 },
    { id: 'rub_15',   type: 'rub',   amount: 15,  label: '15 ₽',        img: 'ny_coins',  tier: 'common', weight: 15.0 },
    { id: 'rub_25',   type: 'rub',   amount: 25,  label: '25 ₽',        img: 'ny_coins',    tier: 'good',   weight: 10.0 },
    { id: 'rub_50',   type: 'rub',   amount: 50,  label: '50 ₽',        img: 'ny_coins',    tier: 'good',   weight: 4.0  },
    { id: 'w_rune',   type: 'rune',  amount: 1,   label: 'Зимняя руна', img: 'ny_rune_winter', tier: 'rune',   weight: 8.5  },
    { id: 'rub_100',  type: 'rub',   amount: 100, label: '100 ₽',       img: 'ny_coins',    tier: 'epic',   weight: 1.5  },
    { id: 'rub_250',  type: 'rub',   amount: 250, label: '250 ₽',       img: 'ny_coins',    tier: 'epic',   weight: 0.7  },
    { id: 'rub_500',  type: 'rub',   amount: 500, label: '500 ₽',       img: 'ny_coins',    tier: 'legend', weight: 0.3  }
  ];

  let winterChestBusy = false;
  let winterChestAudioCtx = null;

  function getChestAudioCtx() {
    if (appState.soundEnabled === false) return null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!winterChestAudioCtx) winterChestAudioCtx = new AC();
      if (winterChestAudioCtx.state === 'suspended') winterChestAudioCtx.resume();
      return winterChestAudioCtx;
    } catch (e) { return null; }
  }

  function playChestTickSound(pitchFactor) {
    const ctx = getChestAudioCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const baseFreq = 680 + (pitchFactor || 0) * 260;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.032);
      gain.gain.setValueAtTime(0.095, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.038);
    } catch (e) {}
  }

  function playChestWinSound(isBig) {
    const ctx = getChestAudioCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const notes = isBig ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = isBig ? 'sine' : 'triangle';
        const t = now + i * 0.075;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(isBig ? 0.14 : 0.11, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + (isBig ? 0.48 : 0.34));
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + (isBig ? 0.5 : 0.36));
      });
    } catch (e) {}
  }

  function getTodayMskPrefix() {
    const m = getMskNow();
    const p = n => String(n).padStart(2, '0');
    return `${p(m.getUTCDate())}.${p(m.getUTCMonth() + 1)}.${String(m.getUTCFullYear()).slice(-2)}`;
  }

  function getTodayApprovedDepositTotal() {
    const todayPrefix = getTodayMskPrefix();
    const list = Array.isArray(appState.payments) ? appState.payments : [];
    const sumToday = list
      .filter(p => p.status === 'ok' && String(p.date || '').startsWith(todayPrefix))
      .reduce((acc, p) => acc + Number(p.amount || 0), 0);
    if (sumToday >= 50) return sumToday;
    if (appState.missions && appState.missions.depDone && appState.missions.date === getMskDateKey()) {
      return Math.max(sumToday, 100);
    }
    return sumToday;
  }

  function hasUsedDailyFreeKeyToday() {
    return String(appState.lastChestOpenDate || '') === getMskDateKey();
  }

  function hasDailyFreeKeyAvailable() {
    return !hasUsedDailyFreeKeyToday() && getTodayApprovedDepositTotal() >= 50;
  }

  function getPurchasedKeysCount() {
    return Math.max(0, parseInt(appState.purchasedChestKeys || 0, 10));
  }

  function getAvailableWinterChests() {
    return (hasDailyFreeKeyAvailable() ? 1 : 0) + getPurchasedKeysCount();
  }

  async function buyWinterChestKey() {
    if (!requireAuth('Покупка кейса')) return;
    if (winterChestBusy) return;
    const PRICE = 39.99;
    const buyBtn = document.getElementById('buyChestKeyBtn');
    if (buyBtn) buyBtn.disabled = true;
    try {
      if (appState.sessionToken) {
        const res = await apiCall('/api/chest/buy', {});
        if (!res || !res.ok) {
          showTopRightToast('Ошибка покупки', (res && res.error) || 'Недостаточно средств', true);
          if (res && res.error && res.error.includes('Недостаточно')) openDepositModal();
          return;
        }
        if (res.user) {
          appState.realBalance = Number(res.user.realBalance || 0);
          appState.purchasedChestKeys = Number(res.user.purchasedChestKeys || 0);
          appState.lastChestOpenDate = String(res.user.lastChestOpenDate || '');
        }
        saveState();
        const bodyEl = document.getElementById('modalBody');
        if (bodyEl) bodyEl.innerHTML = renderWinterChestHTML();
        showTopRightToast('Ключ куплен!', `+1 ключ для Зимнего сундука (списано ${PRICE.toFixed(2)} ₽)`);
        return;
      }
      showTopRightToast('Требуется вход', 'Войдите в аккаунт для покупки ключа', true);
    } finally {
      const b2 = document.getElementById('buyChestKeyBtn');
      if (b2) b2.disabled = false;
    }
  }

  function pickWeightedChestItem() {
    const total = WINTER_CHEST_ITEMS.reduce((s, it) => s + it.weight, 0);
    let r = Math.random() * total;
    for (let i = 0; i < WINTER_CHEST_ITEMS.length; i++) {
      r -= WINTER_CHEST_ITEMS[i].weight;
      if (r <= 0) return WINTER_CHEST_ITEMS[i];
    }
    return WINTER_CHEST_ITEMS[0];
  }

  function pickVisualDecoyItem() {
    const pool = [0, 1, 2, 3, 4, 5, 5, 6, 7, 8, 1, 2, 3, 0];
    return WINTER_CHEST_ITEMS[pool[Math.floor(Math.random() * pool.length)]];
  }

  function buildChestSlotHTML(item) {
    const cls = item.tier === 'rune' ? ' tier-rune' : (item.tier === 'epic' ? ' tier-epic' : (item.tier === 'legend' ? ' tier-legend' : ''));
    return `<div class="chest-slot${cls}"><img src="${item.img}.jpg" data-base="${item.img}" decoding="async" onerror="tryNextExt(this)" alt="${item.label}"><span>${item.label}</span></div>`;
  }

  function getChestArrowSvg(posClass) {
    return `
      <svg class="chest-arrow-svg ${posClass}" viewBox="0 0 36 28" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="nyArrGrad_${posClass}" x1="18" y1="0" x2="18" y2="28" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#fde047"/>
            <stop offset="55%" stop-color="#38bdf8"/>
            <stop offset="100%" stop-color="#0284c7"/>
          </linearGradient>
        </defs>
        <path d="M18 27L3 5H12.5L18 12.5L23.5 5H33L18 27Z" fill="url(#nyArrGrad_${posClass})" stroke="#e0f2fe" stroke-width="1.6" stroke-linejoin="round"/>
      </svg>
    `;
  }

  function renderWinterChestHTML() {
    const keysAvail = getAvailableWinterChests();
    const usedDaily = hasUsedDailyFreeKeyToday();

    const contentsHtml = WINTER_CHEST_ITEMS.map(item => {
      const cls = item.tier === 'rune' ? ' tier-rune' : (item.tier === 'epic' ? ' tier-epic' : (item.tier === 'legend' ? ' tier-legend' : ''));
      return `
        <div class="chest-drop-card${cls}">
          <img src="${item.img}.jpg" data-base="${item.img}" decoding="async" onerror="tryNextExt(this)" alt="${item.label}">
          <strong>${item.label}</strong>
        </div>
      `;
    }).join('');

    const openBtn = keysAvail > 0
      ? `<button type="button" class="hero-btn gold-btn" id="openChestGoBtn" onclick="spinWinterChest()">Открыть</button>`
      : `<button type="button" class="hero-btn disabled-btn" id="openChestGoBtn" onclick="openDepositModal()">Открыть</button>`;

    const buyBtn = `<button type="button" class="chest-buy-btn" id="buyChestKeyBtn" onclick="buyWinterChestKey()"><span class="chest-hot-pill">HOT</span>Купить кейс • 39.99 ₽</button>`;

    const condNote = keysAvail > 0
      ? `Доступно ключей: <b>${keysAvail}</b>. Нажмите «Открыть», чтобы запустить кейс.`
      : (usedDaily
          ? `Бесплатный ключ за сегодня использован. Купите кейс за <b>39.99 ₽</b> или сделайте депозит от <b>50 ₽</b> завтра.`
          : `Сделайте депозит от <b>50 ₽</b> (каждый день) для бесплатного ключа или купите кейс за <b>39.99 ₽</b>.`);

    return `
      <div class="chest-stage" id="winterChestStage">
        <div class="chest-count-pill">
          Осталось ключей <span class="pill-dot ${keysAvail > 0 ? 'has-case' : 'no-case'}" id="modalChestCountDot">${keysAvail}</span>
        </div>
        <img src="ny_chest.jpg" data-base="ny_chest" onerror="tryNextExt(this)" alt="Зимний сундук ONEX" class="chest-hero-img">
      </div>

      <div class="chest-roulette-wrap" id="chestRouletteWrap" style="display:none;">
        ${getChestArrowSvg('top')}
        <div class="chest-center-line"></div>
        <div class="chest-roulette-viewport" id="chestRouletteViewport">
          <div class="chest-roulette-track" id="chestRouletteTrack"></div>
        </div>
        ${getChestArrowSvg('bottom')}
      </div>

      <div class="chest-actions-row">
        ${openBtn}
        ${buyBtn}
      </div>
      <div class="chest-cond-small">${condNote}</div>

      <div class="chest-contents-title">Содержимое кейса</div>
      <div class="chest-contents-grid">${contentsHtml}</div>
    `;
  }

  function showChestWinPopup(item) {
    const overlay = document.getElementById('chestWinOverlay');
    const card = document.getElementById('chestWinCard');
    if (!overlay || !card) return;
    const isBig = item.tier === 'epic' || item.tier === 'legend' || item.tier === 'rune';
    card.className = 'chest-win-card' + (isBig ? ' is-big' : '');
    const eyebrow = item.tier === 'legend'
      ? '✦ Легендарный дроп'
      : (item.tier === 'epic' ? '✦ Крупный выигрыш' : (item.tier === 'rune' ? '❄ Редкая находка' : '❄ Выпало из сундука'));
    const subText = item.type === 'rune'
      ? 'Зимняя руна добавлена на 5-й столб Алтаря Рун!'
      : `Сумма <b>+${item.amount} ₽</b> зачислена на ваш основной баланс!`;
    card.innerHTML = `
      <span class="chest-win-eyebrow">${eyebrow}</span>
      <img src="${item.img}.jpg" data-base="${item.img}" onerror="tryNextExt(this)" alt="${item.label}" class="chest-win-img">
      <div class="chest-win-amount">${item.type === 'rub' ? ('+' + item.label) : item.label}</div>
      <div class="chest-win-sub">${subText}</div>
      <button type="button" class="hero-btn gold-btn" onclick="closeChestWinPopup()">Забрать</button>
    `;
    overlay.classList.add('open');
  }

  function closeChestWinPopup() {
    const overlay = document.getElementById('chestWinOverlay');
    if (overlay) overlay.classList.remove('open');
  }

  function openWinterChestModal() {
    if (!requireAuth('Зимний сундук ONEX')) return;
    document.getElementById('modalTitle').textContent = 'Зимний сундук ONEX';
    document.getElementById('modalBody').innerHTML = renderWinterChestHTML();
    document.getElementById('modalBackdrop').classList.add('open');
  }

  async function spinWinterChest() {
    if (winterChestBusy) return;
    if (!requireAuth('Зимний сундук ONEX')) return;
    if (getAvailableWinterChests() <= 0) {
      showTopRightToast('Нет ключей', 'Сделайте депозит от 50 ₽ или купите кейс за 39.99 ₽', true);
      return;
    }

    const wrap = document.getElementById('chestRouletteWrap');
    const track = document.getElementById('chestRouletteTrack');
    const viewport = document.getElementById('chestRouletteViewport');
    const btn = document.getElementById('openChestGoBtn');
    const buyBtn = document.getElementById('buyChestKeyBtn');
    const stage = document.getElementById('winterChestStage');
    if (!track || !viewport || !wrap) return;

    winterChestBusy = true;
    if (btn) { btn.disabled = true; btn.textContent = 'Открываем...'; }
    if (buyBtn) buyBtn.disabled = true;

    const res = await apiCall('/api/chest/open', {});
    if (!res || !res.ok || !res.item) {
      winterChestBusy = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Открыть'; }
      if (buyBtn) buyBtn.disabled = false;
      showTopRightToast('Не удалось открыть', (res && res.error) || 'Нет доступных ключей', true);
      return;
    }

    const winner = res.item;
    const baitItem = res.baitItem || null;
    const baitSide = Number(res.baitSide || 0);
    const serverUser = res.user || null;

    // Immediately reflect spent key in badge (balance/rune will update after animation finishes)
    if (serverUser) {
      appState.purchasedChestKeys = Number(serverUser.purchasedChestKeys || 0);
      appState.lastChestOpenDate = String(serverUser.lastChestOpenDate || '');
    }
    const keysLeftNow = getAvailableWinterChests();
    const dotNow = document.getElementById('modalChestCountDot');
    if (dotNow) {
      dotNow.textContent = String(keysLeftNow);
      dotNow.className = 'pill-dot ' + (keysLeftNow > 0 ? 'has-case' : 'no-case');
    }

    getChestAudioCtx();
    wrap.classList.add('show-spin');
    if (stage) stage.classList.add('opening');

    // Optimized reel: 38 lightweight GPU-composited slots with near-miss bait placement
    const TOTAL_SLOTS = 38;
    const WIN_INDEX = 31;
    const SLOT_STEP = 100;
    const baitIdx = (baitItem && (baitSide === -1 || baitSide === 1)) ? (WIN_INDEX + baitSide) : -1;
    const parts = new Array(TOTAL_SLOTS);
    for (let i = 0; i < TOTAL_SLOTS; i++) {
      let slotItem;
      if (i === WIN_INDEX) slotItem = winner;
      else if (i === baitIdx) slotItem = baitItem;
      else slotItem = pickVisualDecoyItem();
      parts[i] = buildChestSlotHTML(slotItem);
    }
    track.innerHTML = parts.join('');
    track.style.transform = 'translate3d(0, 0, 0)';

    const vpWidth = viewport.clientWidth || 320;
    // If baiting, stop dramatically close to the edge next to the bait item!
    const jitter = baitIdx !== -1
      ? Math.round(baitSide * (30 + Math.random() * 12))
      : Math.floor((Math.random() - 0.5) * 38);
    const targetX = Math.max(0, (WIN_INDEX * SLOT_STEP + 46) - vpWidth * 0.5 + jitter);
    const DURATION = 3900;
    const startTs = performance.now();
    let lastTickIdx = -1;
    let lastSoundMs = 0;

    function animateSpin(now) {
      const t = Math.min(1, (now - startTs) / DURATION);
      const inv = 1 - t;
      const ease = 1 - inv * inv * inv * inv;
      const curX = targetX * ease;
      track.style.transform = `translate3d(${-curX.toFixed(1)}px, 0, 0)`;

      const idxUnderArrow = Math.floor((curX + vpWidth * 0.5) / SLOT_STEP);
      if (idxUnderArrow !== lastTickIdx) {
        lastTickIdx = idxUnderArrow;
        if (now - lastSoundMs > 45) {
          lastSoundMs = now;
          playChestTickSound(1 - ease);
        }
      }

      if (t < 1) {
        requestAnimationFrame(animateSpin);
      } else {
        if (serverUser) {
          appState.realBalance = Number(serverUser.realBalance || 0);
          appState.totalWon = Number(serverUser.totalWon || 0);
          appState.runeCounts = serverUser.runeCounts || appState.runeCounts;
          appState.purchasedChestKeys = Number(serverUser.purchasedChestKeys || 0);
          appState.lastChestOpenDate = String(serverUser.lastChestOpenDate || '');
          appState.gamesPlayed = Number(serverUser.gamesPlayed || appState.gamesPlayed || 0);
        }
        saveState();
        winterChestBusy = false;
        if (stage) stage.classList.remove('opening');
        const isBig = winner.tier === 'epic' || winner.tier === 'legend' || winner.tier === 'rune';
        playChestWinSound(isBig);
        showChestWinPopup(winner);
        if (buyBtn) buyBtn.disabled = false;
        if (btn) {
          const remKeys = getAvailableWinterChests();
          btn.disabled = false;
          btn.textContent = 'Открыть';
          if (remKeys > 0) {
            btn.className = 'hero-btn gold-btn';
            btn.onclick = spinWinterChest;
          } else {
            btn.className = 'hero-btn disabled-btn';
            btn.onclick = openDepositModal;
          }
        }
      }
    }

    requestAnimationFrame(animateSpin);
  }


  </script>
</body>
</html>
