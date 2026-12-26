function buildThemeOverrides(p) {
  return `
:root {
  --mz-primary: ${p.primary};
  --mz-primary-light: ${p.light};
  --mz-primary-bright: ${p.bright};
  --mz-primary-dark: ${p.dark};
  --mz-primary-deep: ${p.deep};
  --mz-accent: ${p.accent};
  --mz-accent-soft: ${p.accentSoft};
  --mz-accent-glow: ${p.glow};
  --mz-bg: ${p.bg};
  --mz-bg-elevated: ${p.bgElevated};
  --mz-bg-card: ${p.bgCard};
  --mz-bg-hover: ${p.bgHover};
  --mz-border: ${p.border};
  --mz-border-strong: ${p.borderStrong};
  --mz-text: ${p.text};
  --mz-text-muted: ${p.textMuted};
  --mz-gradient-primary: ${p.gradient};
  --et_active-color: ${p.light};
  --et_btn-dark-bg-color: ${p.primary};
  --et_btn-dark-bg-color-hover: ${p.light};
  --et_link-color-hover: ${p.accent};
}

/* Global Storefront + Shop + Product + Panels */
body.v-o, .v-o, body.woocommerce, body.etheme-page { --bg: ${p.bg} !important; --o: ${p.primary} !important; --o1: ${p.light} !important; background-color: ${p.bg} !important; }
html.nl-3 .nl-promo--3, .nl-promo--3 { background: ${p.promoBg} !important; border-bottom-color: ${p.borderStrong} !important; }
html.nl-3 .v-o .o-h1, html.nl-3 .nl-promo__p, html.nl-3 .v-o .o-game em, html.nl-3 .v-o .o-stats i,
.o-h1, .o-game em, .o-stats i, .v-o h2 em, .v-o .o-head a,
.etheme-product-grid-title a:hover, .woocommerce-loop-product__title a:hover,
.price ins .amount, .r2k-pf--badge .r2k-pf__time svg, .r2k-btn--primary { color: ${p.light} !important; }
html.nl-3 .v-o .o-nav a.is-on::after, html.nl-3 .v-o .o-nav a:hover::after, .r2k-bar { background: ${p.light} !important; }
html.nl-3 .v-o .btn--primary, .btn--primary, .button.alt, .single_add_to_cart_button, .r2k-buy-now, .checkout-button {
  background: ${p.gradient} !important; border-color: ${p.light} !important; color: #fff !important;
  box-shadow: 0 8px 26px ${p.glow} !important;
}
${p.imgFilter ? `html.nl-3 .v-o .o-bg, .o-hero .o-bg, .o-game-tile, .o-why .o-bg, .o-why__bg, .o-why .im { filter: ${p.imgFilter} !important; }` : ''}
html.nl-3 .v-o .o-beams i, .o-beams i { background: linear-gradient(180deg, ${p.glow}, transparent) !important; }
.nav-btn.active { background: ${p.glow} !important; border-color: ${p.borderStrong} !important; }
.mz-input:focus, .mz-select:focus, .r2k-lic-tile.is-selected { border-color: ${p.light} !important; box-shadow: 0 0 0 1px ${p.light} !important; }
.r2k-bs--s1, .r2k-bs--s3, html.nl-3 .r2k-bs.r2k-bs--s1, html.nl-3 .r2k-bs.r2k-bs--s3 { background: ${p.gradient} !important; color: #fff !important; box-shadow: 0 -4px 16px ${p.glow} !important; }
.product-image-wrapper:has(.r2k-bs--s3), .etheme-product-grid-image:has(.r2k-bs--s3) { box-shadow: 0 0 0 2px ${p.light}, 0 0 26px ${p.glow} !important; }
.r2k-bs--s2, .r2k-pf--badge .r2k-pf__chip { color: ${p.light} !important; border-color: ${p.borderStrong} !important; background: ${p.glow} !important; }
::-webkit-scrollbar-thumb { background: ${p.primary} !important; border-radius: 10px; }
${p.hideChristmas ? '.nl-hat, .nl-pile, .nl-snow, .nl-snowall, .nl-top { display: none !important; }' : ''}
`;
}

const THEMES = {
  blue: {
    id: 'blue',
    name: 'Bleu Clair (Mizak Service)',
    css: buildThemeOverrides({
      primary: '#0ea5e9', light: '#38bdf8', bright: '#7dd3fc', dark: '#0284c7', deep: '#0c4a6e',
      accent: '#7dd3fc', accentSoft: '#bae6fd', glow: 'rgba(56, 189, 248, 0.30)',
      bg: '#050c18', bgElevated: '#0a1628', bgCard: '#0e1e36', bgHover: '#142847',
      border: 'rgba(125, 211, 252, 0.22)', borderStrong: 'rgba(56, 189, 248, 0.45)',
      text: '#f0f9ff', textMuted: '#93c5fd',
      gradient: 'linear-gradient(135deg, #0284c7 0%, #38bdf8 100%)',
      promoBg: 'linear-gradient(90deg, #041224 0%, #0c4a6e 50%, #041224 100%)',
      imgFilter: 'hue-rotate(205deg) saturate(1.15) brightness(1.06)',
      hideChristmas: true,
    }),
  },
  christmas: {
    id: 'christmas',
    name: 'Noël (Festif)',
    css: buildThemeOverrides({
      primary: '#e91622', light: '#fc434c', bright: '#fca5a5', dark: '#991b1b', deep: '#450a0a',
      accent: '#ef4444', accentSoft: '#fecaca', glow: 'rgba(233, 22, 34, 0.32)',
      bg: '#0c0708', bgElevated: '#140c0c', bgCard: '#190f10', bgHover: '#251718',
      border: 'rgba(233, 22, 34, 0.25)', borderStrong: 'rgba(252, 67, 76, 0.45)',
      text: '#f8fafc', textMuted: '#cbd5e1',
      gradient: 'linear-gradient(135deg, #e91622 0%, #b8111d 100%)',
      promoBg: 'linear-gradient(90deg, #160709 0%, #3b0a10 50%, #160709 100%)',
      imgFilter: '',
      hideChristmas: false,
    }),
  },
  halloween: {
    id: 'halloween',
    name: 'Halloween (Orange & Violet)',
    css: buildThemeOverrides({
      primary: '#f97316', light: '#fb923c', bright: '#fdba74', dark: '#c2410c', deep: '#431407',
      accent: '#a855f7', accentSoft: '#d8b4fe', glow: 'rgba(249, 115, 22, 0.32)',
      bg: '#0c0612', bgElevated: '#150b20', bgCard: '#1d102c', bgHover: '#28163d',
      border: 'rgba(249, 115, 22, 0.28)', borderStrong: 'rgba(168, 85, 247, 0.50)',
      text: '#faf5ff', textMuted: '#d8b4fe',
      gradient: 'linear-gradient(135deg, #ea580c 0%, #f97316 60%, #9333ea 100%)',
      promoBg: 'linear-gradient(90deg, #160922 0%, #4a1508 50%, #160922 100%)',
      imgFilter: 'hue-rotate(28deg) saturate(1.35) contrast(1.06)',
      hideChristmas: true,
    }),
  },
  easter: {
    id: 'easter',
    name: 'Pâques (Pastel)',
    css: buildThemeOverrides({
      primary: '#c084fc', light: '#d8b4fe', bright: '#f0abfc', dark: '#9333ea', deep: '#581c87',
      accent: '#67e8f9', accentSoft: '#a5f3fc', glow: 'rgba(192, 132, 252, 0.30)',
      bg: '#110b1c', bgElevated: '#1a122b', bgCard: '#23183b', bgHover: '#2d204a',
      border: 'rgba(192, 132, 252, 0.25)', borderStrong: 'rgba(103, 232, 249, 0.45)',
      text: '#fdf4ff', textMuted: '#e9d5ff',
      gradient: 'linear-gradient(135deg, #a855f7 0%, #ec4899 100%)',
      promoBg: 'linear-gradient(90deg, #1b102e 0%, #4c1d95 50%, #1b102e 100%)',
      imgFilter: 'hue-rotate(270deg) saturate(1.1)',
      hideChristmas: true,
    }),
  },
  summer: {
    id: 'summer',
    name: 'Été (Tropical)',
    css: buildThemeOverrides({
      primary: '#06b6d4', light: '#22d3ee', bright: '#67e8f9', dark: '#0891b2', deep: '#164e63',
      accent: '#facc15', accentSoft: '#fef08a', glow: 'rgba(34, 211, 238, 0.30)',
      bg: '#04131a', bgElevated: '#08202c', bgCard: '#0c2b3a', bgHover: '#11384b',
      border: 'rgba(34, 211, 238, 0.22)', borderStrong: 'rgba(250, 204, 21, 0.45)',
      text: '#ecfeff', textMuted: '#a5f3fc',
      gradient: 'linear-gradient(135deg, #0891b2 0%, #22d3ee 100%)',
      promoBg: 'linear-gradient(90deg, #041824 0%, #0e7490 50%, #041824 100%)',
      imgFilter: 'hue-rotate(180deg) saturate(1.2)',
      hideChristmas: true,
    }),
  },
};

module.exports = { THEMES };
