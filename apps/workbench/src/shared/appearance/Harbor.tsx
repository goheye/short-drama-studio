export function Harbor() {
  return (
    <svg className="harbor" viewBox="0 0 620 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="var(--sky)" />
          <stop offset="1" stopColor="var(--horizon)" />
        </linearGradient>
        <linearGradient id="water" x2="0.2" y2="1">
          <stop stopColor="var(--horizon)" />
          <stop offset="1" stopColor="var(--sea)" />
        </linearGradient>
        <filter id="paper">
          <feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="3" stitchTiles="stitch" />
        </filter>
      </defs>
      <path fill="url(#sky)" d="M0 0H620V149H0z" />
      <circle fill="var(--sun)" cx="378" cy="96" r="50" />
      <path
        fill="var(--far)"
        opacity=".72"
        d="M0 84L48 72 85 89 135 81 189 108 219 106 263 124 306 123 344 137 401 135 488 114 534 99 620 76V150H0Z"
      />
      <path
        fill="var(--sea)"
        d="M0 97L43 88 103 107 120 101 201 127 255 128 306 145H0ZM408 142L454 136 486 126 533 128 620 93V149Z"
      />
      <path fill="url(#water)" d="M0 142H620V220H0z" />
      {Array.from({ length: 78 }, (_, i) => (
        <path
          key={i}
          stroke={i % 3 ? 'var(--sun)' : 'var(--sea)'}
          strokeWidth={i % 3 ? 1.6 : 1}
          opacity={i % 3 ? 0.62 : 0.48}
          d={
            'M' +
            (i % 3 ? 339 + ((i * 53) % 60) : (i * 57) % 620) +
            ' ' +
            (143 + ((i * 17) % 78)) +
            'h' +
            (6 + ((i * 3) % 51))
          }
        />
      ))}
      <g fill="var(--rock)">
        <path d="M0 127L63 133 124 154 139 154 171 162 201 164 221 172 291 184 230 187 192 184 124 185 84 179 0 176ZM422 159L431 152 456 149 472 137 504 131 534 130 552 120 620 107V166Z" />
        <path d="M0 175L86 182 106 192 162 193 221 211 306 220H0ZM620 169L585 179 547 178 528 192 489 195 466 209 385 220H620Z" />
        <path d="M470 143L477 77H491L498 141ZM471 74H497V79H471ZM474 61L484 52 494 61ZM475 62H493V74H475Z" />
        <path fill="var(--sun)" d="M479 62H489V72H479ZM479 82H488L494 136H474Z" />
        <path d="M476 92H491V100H475ZM478 112H482V119H478ZM477 130H483V138H477ZM441 141V129L454 118 467 128V141Z" />
        <path fill="var(--sun)" d="M446 130H450V135H446Z" />
        <path d="M274 170H315L307 176H283ZM294 133H295V172H294Z" />
        <path fill="var(--sun)" d="M292 136L275 166H292ZM298 141L309 164H298Z" />
      </g>
      <g stroke="var(--rock)" strokeWidth="2" fill="none">
        {[
          [254, 62],
          [226, 79],
          [279, 49],
          [301, 87],
          [406, 50],
        ].map(([x, y], i) => (
          <path
            key={i}
            transform={'translate(' + x + ' ' + y + ') scale(' + (i % 2 ? 0.62 : 1) + ')'}
            d="M-10 -4Q-4 -4 0 1Q5 -5 11 -5"
          />
        ))}
      </g>
      <rect width="100%" height="100%" filter="url(#paper)" opacity=".13" />
    </svg>
  )
}
