/*
 * theme.js - the one place colours, spacing and radii are decided.
 * ================================================================
 * The palette keeps the agricultural green of the proposal but adds
 * a maize-gold accent so warnings read as "look at this" rather than
 * as an error. Every screen and component imports from here, so a
 * re-brand is a one-file change.
 */

export const COLORS = {
  bg: '#F1F4F0',
  surface: '#FFFFFF',
  surfaceAlt: '#F7FAF7',

  primary: '#1F6B45',
  primaryDark: '#123F2A',
  primaryLight: '#E2F0E8',
  accent: '#D99A18',

  normal: '#2E8B57',
  warning: '#E0A800',
  high: '#C0392B',

  text: '#16211B',
  textSoft: '#5D6B63',
  textFaint: '#8B988F',

  border: '#E3E9E3',
  overlay: 'rgba(10, 25, 17, 0.55)',
  onDark: '#FFFFFF',
  onDarkSoft: 'rgba(255,255,255,0.82)',
};

/* The three risk levels the proposal defines, in one lookup so no
   screen has to remember which green is "normal". */
export const RISK = {
  NORMAL: { color: COLORS.normal, label: 'Normal', soft: '#E4F3EB' },
  WARNING: { color: COLORS.warning, label: 'Warning', soft: '#FCF2D9' },
  HIGH: { color: COLORS.high, label: 'High', soft: '#FBE6E3' },
  NO_DATA: { color: COLORS.textFaint, label: 'No data', soft: '#EEF1EE' },
};

export const STATUS = {
  ACTIVE: { color: COLORS.high, label: 'Active', soft: '#FBE6E3' },
  CONFIRMED: { color: COLORS.primary, label: 'Confirmed', soft: '#E2F0E8' },
  FALSE_ALARM: { color: COLORS.textFaint, label: 'False alarm', soft: '#EEF1EE' },
};

export const RADIUS = { sm: 8, md: 14, lg: 20, xl: 28, pill: 999 };

export const SPACING = (n) => n * 4;

export const SHADOW = {
  card: {
    shadowColor: '#0B2417',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 12,
    elevation: 2,
  },
  raised: {
    shadowColor: '#0B2417',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
    elevation: 6,
  },
};

/**
 * Text styles. Typed so screens get real `fontWeight` literals
 * ("800") rather than `string`, which React Native rejects.
 * @type {Record<string, import('react-native').TextStyle>}
 */
export const FONT = {
  h1: { fontSize: 26, fontWeight: '800', letterSpacing: -0.4 },
  h2: { fontSize: 19, fontWeight: '700', letterSpacing: -0.2 },
  h3: { fontSize: 16, fontWeight: '700' },
  body: { fontSize: 14, fontWeight: '400' },
  small: { fontSize: 12, fontWeight: '500' },
  tiny: { fontSize: 11, fontWeight: '600' },
  metric: { fontSize: 26, fontWeight: '800', letterSpacing: -0.5 },
};
