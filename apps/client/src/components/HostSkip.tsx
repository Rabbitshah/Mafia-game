import { useEffect, useState } from 'react';
import type { PlayerView } from '@mafia/shared';
import { errorText } from '../errors';
import { useHostActions } from './HostActions';

const icon = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
const PauseIcon = () => (
  <svg {...icon}>
    <rect x="6" y="5" width="4" height="14" rx="1" />
    <rect x="14" y="5" width="4" height="14" rx="1" />
  </svg>
);
const PlayIcon = () => (
  <svg {...icon}>
    <path d="M7 5l12 7-12 7z" />
  </svg>
);
const SkipIcon = () => (
  <svg {...icon}>
    <path d="M5 5l9 7-9 7z" />
    <path d="M18 5v14" />
  </svg>
);
const PowerIcon = () => (
  <svg {...icon}>
    <path d="M12 3v9" />
    <path d="M6.3 7.3a8 8 0 1 0 11.4 0" />
  </svg>
);

const btn =
  'flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:opacity-50';

/**
 * Host controls, shown at the bottom of every in-game screen. Same props as before, so no screen changed.
 * Pause and Skip are one tap. Closing the room needs a second tap, because it ends the game for everyone.
 */
export default function HostSkip({ view, onSkip }: { view: PlayerView; onSkip: () => Promise<string | null> }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const actions = useHostActions();

  // An armed "Close room" disarms itself so a stray tap later cannot end the game.
  useEffect(() => {
    if (!confirmClose) return;
    const id = setTimeout(() => setConfirmClose(false), 5000);
    return () => clearTimeout(id);
  }, [confirmClose]);

  if (view.selfId !== view.hostId) return null;

  const run = async (fn: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(true);
    const e = await fn();
    setErr(e ? errorText(e) : null);
    setBusy(false);
  };

  return (
    <section aria-label="Host controls" className="rounded-2xl border border-neutral-800 bg-neutral-900/80 p-3">
      <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-neutral-400">
        <span className="rounded bg-red-900 px-1.5 py-0.5 text-[10px] text-red-100">HOST</span>
        Controls
        {view.paused && <span className="ml-auto rounded bg-sky-900 px-2 py-0.5 text-[10px] text-sky-100">PAUSED</span>}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {actions && (
          <button
            type="button"
            disabled={busy}
            className={`${btn} ${view.paused ? 'border-sky-500 bg-sky-800 text-white' : 'border-neutral-700 text-neutral-200 hover:bg-neutral-800'}`}
            onClick={() => run(actions.pause)}
          >
            {view.paused ? <PlayIcon /> : <PauseIcon />}
            {view.paused ? 'Resume' : 'Pause'}
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          className={`${btn} border-neutral-700 text-neutral-200 hover:bg-neutral-800`}
          onClick={() => run(onSkip)}
        >
          <SkipIcon />
          Skip ahead
        </button>
        {actions?.close && (
          <button
            type="button"
            disabled={busy}
            className={`${btn} col-span-2 ${
              confirmClose ? 'border-red-400 bg-red-700 text-white' : 'border-red-900 text-red-300 hover:bg-red-950'
            }`}
            onClick={() => (confirmClose ? run(actions.close!) : setConfirmClose(true))}
          >
            <PowerIcon />
            {confirmClose ? 'Tap again to close the room for everyone' : 'Close room'}
          </button>
        )}
      </div>
      {err && (
        <p role="alert" className="mt-2 text-center text-sm text-red-400">
          {err}
        </p>
      )}
    </section>
  );
}
