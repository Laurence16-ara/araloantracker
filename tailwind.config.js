/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        // Concept B: one sans for everything, a mono for amounts so columns line up.
        sans: ['"IBM Plex Sans"', 'system-ui', 'sans-serif'],
        serif: ['"IBM Plex Sans"', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        // Concept B palette: near-black on off-white, one green for paid, red only for late.
        paper: '#FBFBF9',
        card: '#FFFFFF',
        ink: { DEFAULT: '#111111', soft: '#4F4F4B', faint: '#6B6B66' },
        line: '#E8E8E3',
        moss: { DEFAULT: '#127A4B', dark: '#0D5C38', light: '#E6F2EB' },
        amber: { DEFAULT: '#A15C07', light: '#FDF1DC' },
        rust: { DEFAULT: '#B42318', light: '#FDECEA' },
      },
      boxShadow: { card: '0 1px 0 rgba(29,27,22,0.04), 0 1px 3px rgba(29,27,22,0.06)' },
    },
  },
  plugins: [],
}
