/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        serif: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        brand: { DEFAULT: 'var(--violet)', soft: 'var(--brand-soft)' },
        azure: { DEFAULT: '#0A88FA', light: '#18B2FF', deep: '#0080FF', soft: '#E8F4FF' },
        amber: { DEFAULT: '#FFA426', soft: '#FFF4E3' },
        meadow: { DEFAULT: '#72C55A', soft: '#EEF8EB' },
        orchid: { DEFAULT: '#C800F5', soft: '#F9E6FE' },
        violet: { DEFAULT: 'var(--violet)' },
        vermilion: { DEFAULT: 'var(--vermilion)' },
        magenta: { DEFAULT: 'var(--magenta)' },
        paper: { DEFAULT: 'var(--paper)' },
        ink: { DEFAULT: 'var(--ink)' },
      },
    },
  },
  plugins: [],
};
