import type { PlayerView } from '@mafia/shared';
import { useCountdown } from '../useCountdown';
import CueToggle from './CueToggle';

export default function Timer({ view }: { view: PlayerView }) {
  const left = useCountdown(view);
  if (left === null) return null;
  const m = Math.floor(left / 60);
  const s = String(left % 60).padStart(2, '0');
  const urgent = !view.paused && left <= 10;
  return (
    <span className="flex items-center gap-2">
      <span
        aria-label="Time left"
        className={`rounded-full px-3 py-1 font-mono text-sm transition-colors duration-200 ${urgent ? 'bg-red-900 text-red-100' : 'bg-neutral-900'}`}
      >
        {m}:{s}
      </span>
      <CueToggle />
    </span>
  );
}
