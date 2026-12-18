/** @type {import('tailwindcss').Config} */

/*
 * Pitchline palette.
 * Light mode uses the clean cool-grey palette from the brand guide. Dark mode keeps the
 * app's existing neutral backgrounds and uses the Pitchline blue/navy accents.
 * Shades 600+ are darkened enough to carry white text / sit on white at WCAG AA contrast.
 */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        slate: { 50: '#F6F7F9', 100: '#F0F2F5', 200: '#E5E7EB', 300: '#D1D5DB', 400: '#9AA7BF', 500: '#4B5563', 600: '#374151', 700: '#2A3448', 800: '#232323', 900: '#1c1c1e', 950: '#000000' },
        brand: { 50: '#EFF6FF', 100: '#DBEAFE', 200: '#BFDBFE', 300: '#93C5FD', 400: '#60A5FA', 500: '#2563EB', 600: '#1D4ED8', 700: '#1E40AF', 800: '#1E3A8A', 900: '#172554', 950: '#0B1220' },
        green: { 50: '#EDF8F1', 100: '#D8F0DE', 200: '#B1E1BF', 300: '#86D59C', 400: '#4ADE80', 500: '#15803D', 600: '#166534', 700: '#14532D', 800: '#166534', 900: '#14532D', 950: '#052E16' },
        red: { 50: '#FEF2F2', 100: '#FEE2E2', 200: '#FECACA', 300: '#FCA5A5', 400: '#F87171', 500: '#EF4444', 600: '#B91C1C', 700: '#991B1B', 800: '#7F1D1D', 900: '#450A0A', 950: '#2A0505' },
        amber: { 50: '#FFFBEB', 100: '#FEF3C7', 200: '#FDE68A', 300: '#FCD34D', 400: '#FBBF24', 500: '#F59E0B', 600: '#D97706', 700: '#B45309', 800: '#92400E', 900: '#78350F', 950: '#451A03' },
        // extra system tints, used for sidebar / stat icon tiles
        sys: { teal: '#30b0c7', cyan: '#32ade6', indigo: '#5856d6', purple: '#af52de', pink: '#ff2d55', yellow: '#ffcc00', mint: '#00c7be', gray: '#8e8e93' },
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', '"SF Pro Text"', '"SF Pro Display"', '"Helvetica Neue"', 'Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['"SF Mono"', 'ui-monospace', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
      borderRadius: { '4xl': '2rem' },
      boxShadow: {
        // Soft, layered shadows plus a hairline edge
        card: '0 0 0 0.5px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04), 0 2px 8px rgba(0,0,0,0.03)',
        pop: '0 0 0 0.5px rgba(0,0,0,0.08), 0 10px 30px -5px rgba(0,0,0,0.18), 0 4px 10px -4px rgba(0,0,0,0.08)',
        sheet: '0 0 0 0.5px rgba(0,0,0,0.1), 0 30px 80px -10px rgba(0,0,0,0.35)',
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
        'sheet-in': 'sheet-in 320ms cubic-bezier(0.32, 0.72, 0, 1)',
        'fade-in': 'fade-in 200ms ease-out',
        'drop-in': 'drop-in 420ms cubic-bezier(0.32, 0.72, 0, 1)',
        'rise-in': 'rise-in 420ms cubic-bezier(0.32, 0.72, 0, 1)',
        ring: 'ring 1.4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
