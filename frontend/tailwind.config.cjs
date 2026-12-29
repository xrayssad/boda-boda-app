/** @type {import('tailwindcss').Config} */
// The one place for TwendeGo's colours, type and radii. The palette replaces
// Tailwind's own, so a colour that is not listed here cannot be used by accident.
module.exports = {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      night: '#0B0B0C', // background, and text on orange
      surface: '#161618', // sheets, bars
      raised: '#212124', // inputs, quiet buttons
      line: '#2E2E32', // dividers
      brand: { DEFAULT: '#FF6B00', press: '#D95A00' }, // main action, active route, selected item
      snow: '#F7F5F2', // text
      mute: '#A3A09B', // secondary text, input outlines
      ok: '#2FB170',
      bad: '#FF5A5F',
    },
    borderRadius: { none: '0', DEFAULT: '8px', lg: '8px', sheet: '16px', full: '9999px' },
    fontFamily: { sans: ['"Manrope Variable"', 'system-ui', 'sans-serif'] },
    fontWeight: { normal: '500', medium: '500', semibold: '700', bold: '700', extrabold: '800' },
    extend: {
      fontSize: { xs: ['13px', '16px'] },
      transitionDuration: { DEFAULT: '150ms' },
    },
  },
  plugins: [],
};
