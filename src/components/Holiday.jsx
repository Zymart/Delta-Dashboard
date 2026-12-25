import { useEffect, useState } from 'react';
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

export function FestiveBanner({ holiday }) {
  const newYear = holiday.theme === 'new-year';
  return (
    <div className="holiday-wrap">
      <div className="holiday-banner">
        <div className="holiday-glow" aria-hidden="true" />
        <div className="holiday-scene" aria-hidden="true" />
        <div className="holiday-snow" aria-hidden="true" />
        <div className="holiday-greeting">
          <p>
            {newYear ? 'Happy' : 'Merry'} <em>{newYear ? 'New Year' : 'Christmas'}</em>
          </p>
          <div>{newYear ? holiday.year : '& Happy New Year'}</div>
        </div>
      </div>
    </div>
  );
}
