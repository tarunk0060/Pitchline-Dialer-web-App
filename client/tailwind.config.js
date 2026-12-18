/** @type {import('tailwindcss').Config} */

export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        slate: Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((shade) => [shade, `rgb(var(--slate-${shade}) / <alpha-value>)`])),
        brand: Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((shade) => [shade, `rgb(var(--brand-${shade}) / <alpha-value>)`])),
        green: Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((shade) => [shade, `rgb(var(--green-${shade}) / <alpha-value>)`])),
        red: Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((shade) => [shade, `rgb(var(--red-${shade}) / <alpha-value>)`])),
        amber: Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((shade) => [shade, `rgb(var(--amber-${shade}) / <alpha-value>)`])),
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', '"SF Pro Display"', '"Inter"', '"Helvetica Neue"', 'sans-serif'],
        mono: ['"SF Mono"', 'ui-monospace', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
      borderRadius: { '4xl': '2rem' },
      boxShadow: {
        // Soft, layered shadows plus a hairline edge
        card: '0 1px 3px rgba(28,28,30,0.035)',
        pop: '0 8px 24px -8px rgba(0,0,0,0.2)',
        sheet: '0 16px 48px -16px rgba(0,0,0,0.28)',
      },
      transitionTimingFunction: { apple: 'cubic-bezier(0.25, 0.1, 0.25, 1)', spring: 'cubic-bezier(0.32, 0.72, 0, 1)' },
      keyframes: {
        'pop-in': { '0%': { opacity: '0', transform: 'scale(0.96) translateY(-4px)' }, '100%': { opacity: '1', transform: 'scale(1) translateY(0)' } },
        'sheet-in': { '0%': { opacity: '0', transform: 'scale(0.94) translateY(12px)' }, '100%': { opacity: '1', transform: 'scale(1) translateY(0)' } },
        'fade-in': { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
        'drop-in': { '0%': { opacity: '0', transform: 'translateY(-16px) scale(0.96)' }, '100%': { opacity: '1', transform: 'translateY(0) scale(1)' } },
        'rise-in': { '0%': { opacity: '0', transform: 'translateY(16px) scale(0.96)' }, '100%': { opacity: '1', transform: 'translateY(0) scale(1)' } },
        ring: { '0%, 100%': { transform: 'rotate(0)' }, '10%, 30%': { transform: 'rotate(-12deg)' }, '20%, 40%': { transform: 'rotate(12deg)' }, '50%': { transform: 'rotate(0)' } },
      },
      animation: {
        'pop-in': 'pop-in 180ms cubic-bezier(0.32, 0.72, 0, 1)',
        'sheet-in': 'sheet-in 280ms cubic-bezier(0.32, 0.72, 0, 1)',
        'fade-in': 'fade-in 200ms ease-out',
        'drop-in': 'drop-in 280ms cubic-bezier(0.32, 0.72, 0, 1)',
        'rise-in': 'rise-in 240ms cubic-bezier(0.32, 0.72, 0, 1)',
        ring: 'ring 1.4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
