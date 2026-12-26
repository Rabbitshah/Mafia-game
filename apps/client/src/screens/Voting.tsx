import { useState } from 'react';
import type { PlayerView } from '@mafia/shared';
import HostSkip from '../components/HostSkip';
import Findings from '../components/Findings';
import RoleCard from '../components/RoleCard';
import Timer from '../components/Timer';
import { errorText } from '../errors';

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
      <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Names of the players who picked a target. Shown as pills so they stay readable on a small screen. */
function VoterPills({ names }: { names: string[] }) {
  if (names.length === 0) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Voted by">
      {names.map((n) => (
        <li key={n} className="rounded-full bg-neutral-800 px-2.5 py-1 text-xs font-medium text-neutral-100">
          {n}
        </li>
      ))}
    </ul>
  );
}

export default function Voting({
  view,
  onVote,
  onSkip,
}: {
  view: PlayerView;
  onVote: (target: string | null) => Promise<string | null>;
  onSkip: () => Promise<string | null>;
}) {
  const [err, setErr] = useState<string | null>(null);
  const v = view.voting;
  if (!v) return null;
  const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? '?';
  const alive = view.players.filter((p) => p.alive);
  const waiting = alive.filter((p) => !v.voted.includes(p.id));
  const doneCount = alive.length - waiting.length;
  const pct = alive.length === 0 ? 0 : Math.round((doneCount / alive.length) * 100);
  const isPublic = v.votes !== null;
  const votersFor = (target: string | null) =>
    (v.votes ?? []).filter((x) => x.targetId === target).map((x) => nameOf(x.voterId));
  const skipChosen = v.submitted && v.chosen === null;

  const cast = async (target: string | null) => {
    const e = await onVote(target);
    setErr(e ? errorText(e) : null);
  };

  const card = (selected: boolean) =>
    `w-full cursor-pointer rounded-xl border-2 px-4 py-3 text-left transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 disabled:cursor-default disabled:opacity-70 ${
      selected ? 'border-amber-400 bg-amber-950' : 'border-neutral-700 bg-neutral-900 active:bg-neutral-800'
    }`;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 p-5">
      <header className="flex items-center justify-between pt-2">
        <h1 className="text-2xl font-bold">{v.round === 2 ? 'Runoff vote' : 'Vote'}</h1>
        <Timer view={view} />
      </header>

      <p className="text-base text-neutral-200">
        {!v.canVote
          ? 'You are dead. You can watch but not vote.'
          : v.round === 2
            ? 'It was a tie. Pick one of the tied players.'
            : 'Who do you think is Mafia? Tap a name. You can change your pick until time runs out.'}
      </p>

      <section aria-label="Voting progress" className="rounded-xl border border-neutral-700 bg-neutral-900 p-3">
        <div className="flex items-baseline justify-between text-sm">
          <span className="font-semibold text-neutral-100" role="status" aria-live="polite">
            {doneCount} of {alive.length} voted
          </span>
          {!isPublic && <span className="text-neutral-400">Picks are secret</span>}
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-neutral-800" aria-hidden="true">
          <div className="h-full rounded-full bg-amber-400 transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-2 text-sm text-neutral-300">
          {waiting.length === 0 ? 'Everyone has voted.' : `Waiting for: ${waiting.map((p) => p.name).join(', ')}`}
        </p>
      </section>

      <ul className="flex flex-col gap-2">
        {v.candidates
          .filter((c) => c.id !== view.selfId)
          .map((c) => {
            const selected = v.chosen === c.id;
            const voters = votersFor(c.id);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  disabled={!v.canVote}
                  aria-pressed={selected}
                  className={`${card(selected)} min-h-14`}
                  onClick={() => cast(c.id)}
                >
                  <span className="flex items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-lg font-semibold">{c.name}</span>
                      {selected && (
                        <span className="flex shrink-0 items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-neutral-950">
                          <CheckIcon />
                          Your pick
                        </span>
                      )}
                    </span>
                    {isPublic && (
                      <span
                        className="flex h-9 min-w-9 shrink-0 items-center justify-center rounded-full bg-neutral-800 px-2 text-base font-bold tabular-nums"
                        aria-label={`${voters.length} votes`}
                      >
                        {voters.length}
                      </span>
                    )}
                  </span>
                  <VoterPills names={voters} />
                </button>
              </li>
            );
          })}
        {v.canVote && (
          <li>
            <button
              type="button"
              aria-pressed={skipChosen}
              className={`${card(skipChosen)} min-h-14 text-neutral-200`}
              onClick={() => cast(null)}
            >
              <span className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-base font-semibold">
                  Skip (vote for nobody)
                  {skipChosen && (
                    <span className="flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-neutral-950">
                      <CheckIcon />
                      Your pick
                    </span>
                  )}
                </span>
                {isPublic && (
                  <span className="flex h-9 min-w-9 items-center justify-center rounded-full bg-neutral-800 px-2 text-base font-bold tabular-nums">
                    {votersFor(null).length}
                  </span>
                )}
              </span>
              <VoterPills names={votersFor(null)} />
            </button>
          </li>
        )}
      </ul>

      {err && (
        <p role="alert" className="text-sm text-red-300">
          {err}
        </p>
      )}

      <div className="mt-auto flex flex-col gap-3 pb-2">
        <Findings view={view} />
        <RoleCard view={view} small />
        <HostSkip view={view} onSkip={onSkip} />
      </div>
    </main>
  );
}
