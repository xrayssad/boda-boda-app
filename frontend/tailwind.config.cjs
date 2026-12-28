/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['"Hanken Grotesk Variable"', 'system-ui', 'sans-serif'], display: ['"Archivo Variable"', 'Arial', 'sans-serif'] },
      colors: {
        ink: '#0b1b40', // logo navy
        sun: '#ffb703', // boda vests and the road line,
        mute: '#525e78',
        line: '#d8dfec',
        fill: '#eef2f9',
        go: '#0b7247',
        stop: '#c5221f',
        brand: '#1d4fa8',
      },
      boxShadow: { float: '0 4px 16px rgba(11,27,64,.18)' },
    },
  },
  plugins: [],
};
