import { createContext, useContext } from 'react';

const p = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

export const CuesContext = createContext<{ on: boolean; toggle: () => void } | null>(null);

/** Turns the phase-change chime and vibration on or off for this phone only. Sits next to the timer. */
export default function CueToggle() {
  const ctx = useContext(CuesContext);
  if (!ctx) return null;
  const { on, toggle: onToggle } = ctx;
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? 'Phase alerts on. Tap to turn off.' : 'Phase alerts off. Tap to turn on.'}
      onClick={onToggle}
      className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full border border-neutral-700 bg-neutral-950/90 text-neutral-200 backdrop-blur transition-colors duration-200 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
    >
      {on ? (
        <svg {...p}>
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" />
        </svg>
      ) : (
        <svg {...p}>
          <path d="M13.7 21a1.9 1.9 0 0 1-3.4 0" />
          <path d="M18 8a6 6 0 0 0-9.3-5M6 8c0 7-3 9-3 9h14" />
          <path d="M3 3l18 18" />
        </svg>
      )}
    </button>
  );
}
