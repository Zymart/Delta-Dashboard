import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { holidayAt } from '../lib/season.js';
import '@fontsource/lobster-two/latin-700-italic.css';
import './holiday.css';

export function useHoliday() {
  const [holiday, setHoliday] = useState(holidayAt);
  useEffect(() => {
    const update = () => {
      const next = holidayAt();
      setHoliday((old) => (old?.theme === next?.theme && old?.year === next?.year ? old : next));
    };
    const timer = setInterval(update, 60000);
    window.addEventListener('focus', update);
    return () => {
      window.removeEventListener('focus', update);
      clearInterval(timer);
    };
  }, []);
  return holiday;
}

export function Brand({ holiday, home }) {
  return (
    <button className="brand" onClick={home} aria-label="ReLife home">
      <svg viewBox="0 0 38 42" width="33" height="36" fill="none" aria-hidden="true">
        <path
          d="M3 4h16a14 14 0 0 1 9 25l7 10h-9l-9-14H11v14H3V17h16a3 3 0 0 0 0-6H3Z"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        {holiday?.theme === 'christmas' && (
          <g transform="translate(8 -1) rotate(-18)" strokeWidth="0">
            <path d="M-10 6Q-9-12 4-11L16-4Q9-5 8-3L12 6Z" fill="#f22e4c" />
            <path d="M6-8 15-4Q8-5 8-3L12 5H6Z" fill="#aa0f31" />
            <rect x="-12" y="1" width="25" height="7" rx="3.5" fill="#fff7eb" />
            <circle cx="16" cy="-4" r="4.4" fill="#fff7eb" />
          </g>
        )}
        {holiday?.theme === 'new-year' && (
          <path d="M28-10 30-2 38 0 30 2 28 10 26 2 18 0 26-2Z" fill="#ffda88" />
        )}
      </svg>
      <span>ReLife</span>
    </button>
  );
}

// A short, bounded burst at the tap point. Only transforms and opacity change
// after launch, with no animation loop or per-frame React state.
function Fireworks({ newYear }) {
  const stage = useRef(null);
  function launch(event) {
    if (!Element.prototype.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const layer = stage.current;
    const { width, height, left, top } = layer.getBoundingClientRect();
    const px = event.clientX - left;
    const py = event.clientY - top;
    // Keyboard activation or the corner icon launches into the open sky.
    const autoAim = !event.detail || (px > width - 52 && py > height - 52);
    const x = autoAim ? width * 0.72 : px;
    const y = autoAim ? height * 0.42 : py;
    const burst = document.createElement('span');
    burst.className = 'sky-burst';
    burst.style.left = x + 'px';
    burst.style.top = y + 'px';
    if (layer.childElementCount >= 3) layer.firstElementChild.remove();
    layer.appendChild(burst);
    const palette = newYear
      ? ['#f7c36c', '#cfacff', '#a2daff', '#ffedb3']
      : ['#ffc963', '#fff7df', '#ff9e93', '#98ffe4'];
    const count = width < 540 ? 16 : 24;
    const phase = Math.random() * Math.PI;
    for (let i = 0; i < count; i++) {
      const spark = document.createElement('i');
      const angle = phase + (Math.PI * 2 * i) / count;
      const radius = height * (i % 2 ? 0.3 : 0.49) * (0.76 + Math.random() * 0.36);
      const dx = Math.cos(angle) * radius;
      const dy = Math.sin(angle) * radius;
      spark.style.color = palette[i % palette.length];
      burst.appendChild(spark);
      const frames = Array.from({ length: 9 }, (_, step) => {
        const t = step / 8;
        const travel = 1 - (1 - t) ** 3;
        const fall = height * 0.26 * t * t;
        const tilt = Math.atan2(dy * 3 * (1 - t) ** 2 + height * 0.52 * t, dx * 3 * (1 - t) ** 2);
        return {
          transform: `translate(${dx * travel}px, ${dy * travel + fall}px) rotate(${tilt}rad) scaleX(${1.3 - t})`,
          opacity: Math.min(1, (1 - t) * 2),
        };
      });
      spark.animate(frames, { duration: 680 + Math.random() * 320, fill: 'forwards' });
    }
    burst.animate([{ opacity: 1 }, { opacity: 0 }], { delay: 920, duration: 100 })
      .onfinish = () => burst.remove();
  }
  return (
    <button type="button" className="sky-launch" onClick={launch} aria-label="Launch fireworks" title="Launch fireworks">
      <span className="sky-stage" ref={stage} aria-hidden="true" />
      <Sparkles size={17} aria-hidden="true" />
    </button>
  );
}

export function FestiveBanner({ holiday }) {
  const newYear = holiday.theme === 'new-year';
  return (
    <div className="holiday-wrap">
      <div className="holiday-banner">
        <div className="holiday-glow" aria-hidden="true" />
        <div className="holiday-scene" aria-hidden="true" />
        <div className="holiday-snow" aria-hidden="true" />
        <div className="holiday-greeting" key={holiday.theme}>
          <p>
            {newYear ? 'Happy' : 'Merry'} <em>{newYear ? 'New Year' : 'Christmas'}</em>
          </p>
          <div>{newYear ? holiday.year : '& Happy New Year'}</div>
        </div>
        <Fireworks newYear={newYear} />
      </div>
    </div>
  );
}
