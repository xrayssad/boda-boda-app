/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['"Hanken Grotesk Variable"', 'system-ui', 'sans-serif'] },
      colors: {
        ink: '#000000',
        mute: '#5e5e5e',
        line: '#e2e2e2',
        fill: '#f3f3f3',
        go: '#0b7a3e',
        stop: '#c5221f',
        brand: '#12306f',
      },
      boxShadow: { float: '0 4px 16px rgba(0,0,0,.14)' },
    },
  },
  plugins: [],
};
