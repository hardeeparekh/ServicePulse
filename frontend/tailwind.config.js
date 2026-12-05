/** @type {import('tailwindcss').Config} */

// Tekion design tokens (from tekion.com's published CSS variables).
const teal = {
  50: '#e5fafb', 100: '#cbfaf7', 200: '#96f5ee', 300: '#5de2d9', 400: '#1edcd3',
  500: '#00c3b4', 600: '#009b8e', 700: '#007468', 800: '#004d45', 900: '#002723',
}
const gray = {
  50: '#f5f7fa', 100: '#eceef3', 200: '#dadce1', 300: '#bbc0cc', 400: '#8a9099', 500: '#636b78',
  600: '#454b56', 700: '#32363f', 800: '#222630', 850: '#1e2230', 900: '#141820', 950: '#0a0c10',
}

// Semantic colours resolve through CSS variables (see src/index.css), so the
// same classes render light on the customer page and dark on staff screens.
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: teal,
        tk: gray,
        surface: { DEFAULT: v('surface'), raised: v('surface-raised'), muted: v('surface-muted') },
        line: { DEFAULT: v('line'), strong: v('line-strong') },
        ink: { DEFAULT: v('ink'), secondary: v('ink-secondary') },
        muted: v('muted'),
        primary: { DEFAULT: v('primary'), fg: v('primary-fg'), hover: v('primary-hover') },
        ok: { bg: v('ok-bg'), fg: v('ok-fg') },
        warn: { bg: v('warn-bg'), fg: v('warn-fg') },
        danger: { bg: v('danger-bg'), fg: v('danger-fg'), strong: '#dc2626' },
        info: { bg: v('info-bg'), fg: v('info-fg') },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgb(34 38 48 / 0.06), 0 1px 3px rgb(34 38 48 / 0.08)',
      },
    },
  },
  plugins: [],
}
