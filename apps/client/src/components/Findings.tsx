import type { PlayerView } from '@mafia/shared';

/** The Detective's private results. Renders nothing for anyone else. */
export default function Findings({ view }: { view: PlayerView }) {
  if (view.you.role !== 'detective' || view.you.investigations.length === 0) return null;
  const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? '?';
  return (
    <div className="rounded-xl bg-neutral-900 p-3 text-sm">
      <p className="mb-1 font-semibold">Your findings (only you see this):</p>
      <ul>
        {view.you.investigations.map((i) => (
          <li key={i.day}>
            Night {i.day}: {nameOf(i.targetId)} is {i.isMafia ? 'MAFIA' : 'not Mafia'}
          </li>
        ))}
      </ul>
    </div>
  );
}
