export function Skyline({ medical }: { medical: boolean }) {
  return (
    <svg className="sky" viewBox="0 0 390 132" aria-hidden="true">
      <defs>
        <pattern id="glass" width="13" height="13" patternUnits="userSpaceOnUse">
          <path fill="#719e9f" d="M1 1h8v7H1z" />
          <path stroke="#b9d7d2" d="M5 1v7" />
        </pattern>
        <linearGradient id="mist">
          <stop stopColor="var(--selected)" />
          <stop offset="1" stopColor="var(--selected)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <circle fill="#f3d5a3" cx="286" cy="48" r="33" />
      <path fill="#c7e0dc" d="M0 95Q60 43 120 82T260 75T390 52V132H0" />
      <path fill="#a1c9c5" d="M0 89L70 69 162 98 262 86 390 59V130H0" />
      <path
        stroke="#648985"
        fill="none"
        d="M117 46q8-2 11 4 6-6 13-4m-2-10q6-1 9 3 4-5 9-3m173-13q7-2 11 3 5-6 12-5"
      />
      {medical ? (
        <g>
          <path fill="#93bcb9" d="M257 70h100v52H257z" />
          <path fill="url(#glass)" d="M279 77h78v41h-78z" />
          <path fill="#729c9d" d="M181 48l20-14h84v89H181z" />
          <path fill="#e6efde" d="M180 41h85v80h-85z" />
          <path fill="url(#glass)" d="M184 50h78v67h-78z" />
          <path fill="#f8f7eb" d="M211 25h35v94h-35z" />
          <path stroke="#c17257" strokeWidth="5" d="M228 32v17m-8-9h17" />
          <path fill="#b7d6cf" d="M219 57h18v50h-18z" />
          <path fill="#417375" d="M210 104h37v21h-37zM201 99h53v5h-53z" />
          <path fill="#e8f0e4" d="M117 80h85v39h-85z" />
          <path fill="url(#glass)" d="M124 86h75v32h-75z" />
        </g>
      ) : (
        <g>
          <path fill="#568386" d="M92 96h189l-23 25H121zM151 77h67v18h-67z" />
          <path fill="#f4f7eb" d="M168 37L119 90H168zM173 18v54h68zM298 113l6-67h14l8 67z" />
          <path fill="#ca8663" d="M299 43l13-14 11 14zM302 70h19v11h-19z" />
        </g>
      )}
      <path fill="#76aaa6" d="M0 119h390v13H0z" />
      {[93, 120, 156, 302, 364, 387].map((x, i) => (
        <g key={x} transform={'translate(' + x + ' 123)'}>
          <path stroke="#3e7171" strokeWidth="2" d="M0 0V-23" />
          <ellipse
            cy={-18 - (i % 3) * 6}
            rx={10 + (i % 2) * 4}
            ry={15 + (i % 3) * 5}
            fill={i % 2 ? '#568984' : '#709f8e'}
          />
        </g>
      ))}
      <path fill="url(#mist)" d="M0 0h178v132H0z" />
    </svg>
  )
}
