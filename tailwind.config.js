/**
 * Contri tokens. Every colour is a CSS variable defined in
 * src/index.css (light on :root, dark on html[data-theme='dark']), stored as an
 * RGB triplet so Tailwind opacity modifiers (bg-brand/10) keep working.
 */
const token = (name) => `rgb(var(--c-${name}) / <alpha-value>)`

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        canvas: token('canvas'), // page ground
        surface: token('surface'), // lists, sheets, fields
        inset: token('inset'), // stubs, tracks, quiet fills
        line: { DEFAULT: token('line'), strong: token('line-strong') },
        ink: { DEFAULT: token('ink'), 2: token('ink-2'), 3: token('ink-3') },
        brand: { DEFAULT: token('brand'), tint: token('brand-tint') },
        'on-brand': token('on-brand'),
        // Money semantics: credit = you get back, debit = you owe. Never decorative.
        credit: { DEFAULT: token('credit'), tint: token('credit-tint') },
        debit: { DEFAULT: token('debit'), tint: token('debit-tint') },
        warn: { DEFAULT: token('warn'), tint: token('warn-tint') },
        // Always-dark brand block (hero panels) in both themes.
        panel: { DEFAULT: token('panel'), ink: token('panel-ink') },
      },
      // Amber fills stay bright in both themes; amber text needs a darker ink on light surfaces.
      backgroundColor: { brand: { DEFAULT: token('brand-fill'), tint: token('brand-tint') } },
      fontFamily: {
        sans: ['Inter', 'Roboto', 'system-ui', '-apple-system', '"Segoe UI"', 'sans-serif'],
        display: ['Inter', 'Roboto', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        // Fixed product scale (rem so it follows the Android font-size setting).
        '2xs': ['0.75rem', { lineHeight: '1rem' }], // 12 — floor
        xs: ['0.8125rem', { lineHeight: '1.125rem' }], // 13 — labels
        sm: ['0.875rem', { lineHeight: '1.25rem' }], // 14
        base: ['1rem', { lineHeight: '1.5rem' }], // 16 — body, inputs
        lg: ['1.125rem', { lineHeight: '1.5rem' }], // 18 — title
        xl: ['1.375rem', { lineHeight: '1.75rem' }], // 22 — headline
        '2xl': ['1.75rem', { lineHeight: '2.125rem' }], // 28 — display
        '3xl': ['2.25rem', { lineHeight: '2.5rem' }], // 36 — the one hero amount
        '4xl': ['2.25rem', { lineHeight: '2.5rem' }],
      },
      borderRadius: {
        sm: '0.375rem', // 6 — badges, chips
        DEFAULT: '0.75rem',
        md: '0.75rem', // 12 — small controls
        lg: '0.75rem',
        xl: '1rem', // 16 — buttons, fields
        '2xl': '1.375rem', // 22 — cards
        '3xl': '1.5rem', // 24 — sheets, dialogs
        sheet: '1.5rem',
      },
      boxShadow: {
        // Level 2 only: things that float over content.
        float: 'var(--shadow-float)',
        modal: 'var(--shadow-float)',
        sm: 'none',
        DEFAULT: 'none',
        md: 'var(--shadow-float)',
        card: 'none',
        elevated: 'none',
      },
      // Ledger motion tokens (values live in index.css :root).
      transitionDuration: { DEFAULT: '160ms', quick: 'var(--motion-quick)', base: 'var(--motion-base)', slow: 'var(--motion-slow)' },
      transitionTimingFunction: { DEFAULT: 'cubic-bezier(0.2, 0, 0, 1)', standard: 'var(--ease-standard)', enter: 'var(--ease-enter)', exit: 'var(--ease-exit)' },
      transitionDelay: { stagger: 'var(--stagger)' },
    },
  },
  plugins: [],
}
