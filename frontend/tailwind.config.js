/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
        serif: ['Fraunces', 'Georgia', 'serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        brand: { DEFAULT: 'var(--violet)', soft: 'var(--brand-soft)' },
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
