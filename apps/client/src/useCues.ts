import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlayerView } from '@mafia/shared';

const KEY = 'mafia:cues';
/** Only phases at least this long get a "time is running out" tick. */
const WARN_MIN_PHASE_S = 20;
const WARN_AT_S = 10;

function readOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

type Tone = { f: number; at: number; len: number; gain?: number };

/** Dark, low pair for night. Bright, rising pair for day. A single short tick for the warning. */
const CHIMES: Record<'night' | 'day' | 'warn', Tone[]> = {
  night: [
    { f: 392, at: 0, len: 0.22 },
    { f: 262, at: 0.2, len: 0.4 },
  ],
  day: [
    { f: 523, at: 0, len: 0.18 },
    { f: 784, at: 0.16, len: 0.4 },
  ],
  warn: [{ f: 660, at: 0, len: 0.09, gain: 0.12 }],
};

/**
 * Plays a short chime and buzzes when the phase changes, and ticks once when about 10 seconds are left.
 * The phase timer itself runs on the server. This only reacts to what the server already decided.
 */
export function useCues(view: PlayerView | null) {
  const [on, setOn] = useState(readOn);
  const ctxRef = useRef<AudioContext | null>(null);
  const onRef = useRef(on);
  onRef.current = on;

  // Browsers keep audio locked until a tap. Unlock on the first touch anywhere.
  useEffect(() => {
    const unlock = () => {
      try {
        ctxRef.current ??= new AudioContext();
        if (ctxRef.current.state === 'suspended') void ctxRef.current.resume();
      } catch {
        /* no WebAudio: cues fall back to vibration only */
      }
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const play = useCallback((kind: 'night' | 'day' | 'warn') => {
    if (!onRef.current) return;
    try {
      navigator.vibrate?.(kind === 'warn' ? 30 : [120, 60, 120]);
    } catch {
      /* vibration is not available everywhere */
    }
    const ctx = ctxRef.current;
    if (!ctx || ctx.state !== 'running') return;
    for (const t of CHIMES[kind]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + t.at;
      osc.type = 'sine';
      osc.frequency.value = t.f;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(t.gain ?? 0.25, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + t.len);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + t.len + 0.05);
    }
  }, []);

  // Phase change.
  const lastPhase = useRef<string | null>(null);
  useEffect(() => {
    const phase = view?.phase ?? null;
    const prev = lastPhase.current;
    lastPhase.current = phase;
    if (!phase || prev === null || prev === phase) return; // first snapshot or no change: stay quiet
    if (phase === 'LOBBY') return;
    play(phase === 'NIGHT' ? 'night' : 'day');
  }, [view?.phase, play]);

  // Warning tick near the end. One per phase, never while paused.
  const warnedFor = useRef<number | null>(null);
  const endsAt = view?.phaseEndsAt ?? null;
  const serverNow = view?.serverNow ?? 0;
  const paused = view?.paused ?? false;
  // Length of the phase as first seen. A player who joins mid-phase sees a short one and gets no tick.
  const startedLen = useRef(0);
  const seenEnd = useRef<number | null>(null);
  if (endsAt !== null && endsAt !== seenEnd.current && !paused) {
    seenEnd.current = endsAt;
    startedLen.current = (endsAt - serverNow) / 1000;
  }
  useEffect(() => {
    if (endsAt === null || paused) return;
    const offset = serverNow - Date.now();
    const id = setInterval(() => {
      const left = (endsAt - (Date.now() + offset)) / 1000;
      if (left <= WARN_AT_S && left > 0 && warnedFor.current !== endsAt && startedLen.current >= WARN_MIN_PHASE_S) {
        warnedFor.current = endsAt;
        play('warn');
      }
    }, 500);
    return () => clearInterval(id);
  }, [endsAt, serverNow, paused, play]);

  const toggle = useCallback(() => {
    setOn((v) => {
      const next = !v;
      try {
        localStorage.setItem(KEY, next ? 'on' : 'off');
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  return { cuesOn: on, toggleCues: toggle };
}
