import defaultColors from 'tailwindcss/colors.js'

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        ink:   'rgb(var(--color-ink) / <alpha-value>)',
        dusk:  'rgb(var(--color-dusk) / <alpha-value>)',
        sand:  'rgb(var(--color-sand) / <alpha-value>)',
        cream: 'rgb(var(--color-cream) / <alpha-value>)',
        // Brand / primary action (theme-aware). The numbered teal scale is kept so
        // utilities such as bg-teal-600 continue to exist.
        teal:  { ...defaultColors.teal, DEFAULT: 'rgb(var(--color-teal) / <alpha-value>)' },
        'on-teal': 'rgb(var(--color-on-teal) / <alpha-value>)', // text on brand fills
        positive: 'var(--positive)', // gains, money owed to you
        negative: 'var(--negative)', // debts, over budget
        mint:  '#5EEAD4',  // teal-300  — lighter teal accent
        coral: '#F97316',  // orange-500 — CTA / danger accent
      },
      boxShadow: {
        float:    '0 1px 3px 0 rgb(0 0 0/0.08), 0 1px 2px -1px rgb(0 0 0/0.06)',
        card:     'var(--shadow-soft)',
        elevated: 'var(--shadow-raised)',
        modal:    '0 32px 64px -24px rgb(2 6 23/0.45), 0 2px 8px rgb(2 6 23/0.08)',
      },
      fontFamily: {
        sans:    ['"DM Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['"Space Grotesk"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      backgroundImage: {
        mesh: 'linear-gradient(135deg, rgb(var(--color-cream)) 0%, rgb(var(--color-sand)) 100%)',
      },
      borderRadius: {
        card: '1rem',
      },
    },
  },
  plugins: [],
}
