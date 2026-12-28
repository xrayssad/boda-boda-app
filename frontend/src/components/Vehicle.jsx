// Side views on a 64x40 grid, drawn in the text colour with one accent.
const WHEEL = (x, r = 7) => (
  <g key={x}><circle cx={x} cy="31" r={r} fill="currentColor" /><circle cx={x} cy="31" r={r * 0.4} fill="var(--hub, #fff)" /></g>
);

const SHAPES = {
  boda: (
    <>
      {WHEEL(14, 8)}{WHEEL(50, 8)}
      <path d="M14 31 24 19h16l10 12" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M22 17h13l5-3 5 1-3 9-8 3H25z" fill="var(--accent, var(--paint))" />
      <path d="M10 14h16a3 3 0 0 1 0 5H14z" fill="currentColor" />
      <path d="m43 23-4-14 5-2" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="46" cy="15" r="3.2" fill="currentColor" />
    </>
  ),
  bajaji: (
    <>
      <path d="M8 31V9q0-4 4-4h24q5 0 8 5l6 11q5 1 6 10z" fill="var(--accent, var(--paint))" />
      <path d="M13 10h11v10H13zM28 10h8q3 0 5 4l4 7H28z" fill="var(--hub, #fff)" />
      <path d="M8 26h47" stroke="currentColor" strokeWidth="2.5" />
      {WHEEL(17, 6.5)}{WHEEL(48, 6.5)}
    </>
  ),
  car: (
    <>
      <path d="M3 30v-7q0-3 4-4l8-2 7-7q2-2 5-2h13q4 0 7 3l6 6 6 2q3 1 3 5v6z" fill="var(--accent, var(--paint))" />
      <path d="m20 17 5-5h7v5zM35 12h6l6 5H35z" fill="var(--hub, #fff)" />
      {WHEEL(16, 6.5)}{WHEEL(49, 6.5)}
    </>
  ),
  xl: (
    <>
      <path d="M3 30V10q0-4 4-4h35q4 0 6 3l6 8 5 2q3 1 3 5v6z" fill="var(--accent, var(--paint))" />
      <path d="M8 11h10v7H8zM21 11h10v7H21zM34 11h8l5 7H34z" fill="var(--hub, #fff)" />
      {WHEEL(16, 6.5)}{WHEEL(49, 6.5)}
    </>
  ),
  parcel: (
    <>
      <path d="m32 3 22 8v18L32 38 10 29V11z" fill="#c99b62" />
      <path d="m32 19 22-8v18L32 38z" fill="#a97c45" />
      <path d="m32 19-22-8 22-8 22 8z" fill="#e0b981" />
      <path d="m20 7 22 8v7l5-2v-7L25 5z" fill="currentColor" />
    </>
  ),
};

// Colours seen on the road: yellow boda vests, green bajaji, blue cars.
const PAINT = { boda: '#ffb703', bajaji: '#0b7247', car: '#1d4fa8', xl: '#d1495b' };

export default function Vehicle({ type, className = 'h-10 w-16' }) {
  return <svg viewBox="0 0 64 40" className={className} aria-hidden="true" style={{ '--paint': PAINT[type] }}>{SHAPES[type] || SHAPES.boda}</svg>;
}
