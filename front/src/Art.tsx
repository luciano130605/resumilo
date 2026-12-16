export function Art() {
  return (
    <svg className="art" viewBox="0 0 420 220" aria-hidden="true">
      <g transform="rotate(-4 210 110)">
        <rect x="40" y="18" width="300" height="190" rx="10" fill="#fff" />
        {[0, 1, 2, 3, 4, 5, 6].map((i) => <line key={i} x1="62" x2="324" y1={58 + i * 20} y2={58 + i * 20} stroke="#cfd8ff" strokeWidth="2" />)}
        <line x1="86" x2="86" y1="24" y2="202" stroke="#ff8aa0" strokeWidth="2" />
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <circle key={i} cx="40" cy={36 + i * 22} r="7" fill="#1b3fd8" stroke="#fff" strokeWidth="3" />)}
        <rect x="96" y="44" width="150" height="16" rx="3" fill="#ffe23d" />
        <path d="M98 54 q20-12 40 0 t40 0 t40 0 t36-2" stroke="#0d1547" strokeWidth="4" fill="none" strokeLinecap="round" />
        <path d="M98 94 q16-10 32 0 t32 0 t32 0 t32 0 t40 0" stroke="#0d1547" strokeWidth="3" fill="none" strokeLinecap="round" opacity=".7" />
        <path d="M98 134 q16-10 32 0 t32 0 t32 0" stroke="#0d1547" strokeWidth="3" fill="none" strokeLinecap="round" opacity=".7" />
        <path d="M98 174 q16-10 32 0 t28 0" stroke="#0d1547" strokeWidth="3" fill="none" strokeLinecap="round" opacity=".7" />
      </g>
      <g transform="translate(318 58) rotate(28)">
        <rect x="0" y="0" width="26" height="120" rx="6" fill="#ffe23d" /><rect x="0" y="0" width="26" height="34" rx="6" fill="#0d1547" />
        <path d="M3 120 L13 142 L23 120Z" fill="#ffe23d" /><path d="M8 131 L13 142 L18 131Z" fill="#c9a900" />
      </g>
      <g transform="translate(330 150)">
        <circle r="36" fill="#0d1547" /><circle r="29" fill="#fff" />
        <path d="M0 0 L0 -21 A21 21 0 0 1 18.2 10.5Z" fill="#ff6b86" />
        <line x1="0" y1="0" x2="0" y2="-22" stroke="#0d1547" strokeWidth="4" strokeLinecap="round" />
        <rect x="-7" y="-46" width="14" height="10" rx="3" fill="#0d1547" />
      </g>
    </svg>
  );
}
