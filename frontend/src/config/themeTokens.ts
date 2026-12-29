export const THEME_TOKENS = {
  colors: {
    pageBg: '#09090B',
    surfaceBg: '#121216',
    subtleBg: '#18181E',
    accentPrimary: '#F5C518',
    accentPrimaryText: '#09090B',
    activePillBg: '#FAFAFA',
    activePillText: '#09090B',
    borderSubtle: 'rgba(255, 255, 255, 0.08)',
    borderHover: 'rgba(255, 255, 255, 0.22)',
  },

  radius: {
    control: '6px',
    card: '8px',
    modal: '12px',
  },

  layout: {
    itemsPerPage: 25,
    heroAutoPlayMs: 5000,
    minSpinnerMs: 340,
  },
} as const;

export function applyThemeTokensToRoot(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--ui-bg-page', THEME_TOKENS.colors.pageBg);
  root.style.setProperty('--ui-bg-surface', THEME_TOKENS.colors.surfaceBg);
  root.style.setProperty('--ui-bg-subtle', THEME_TOKENS.colors.subtleBg);
  root.style.setProperty('--ui-accent', THEME_TOKENS.colors.accentPrimary);
  root.style.setProperty('--ui-accent-fg', THEME_TOKENS.colors.accentPrimaryText);
  root.style.setProperty('--ui-pill-active-bg', THEME_TOKENS.colors.activePillBg);
  root.style.setProperty('--ui-pill-active-fg', THEME_TOKENS.colors.activePillText);
  root.style.setProperty('--ui-border', THEME_TOKENS.colors.borderSubtle);
  root.style.setProperty('--ui-border-hover', THEME_TOKENS.colors.borderHover);
  root.style.setProperty('--ui-radius-control', THEME_TOKENS.radius.control);
  root.style.setProperty('--ui-radius-card', THEME_TOKENS.radius.card);
  root.style.setProperty('--ui-radius-modal', THEME_TOKENS.radius.modal);
}

