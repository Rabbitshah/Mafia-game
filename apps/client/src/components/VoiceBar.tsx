import { useState } from 'react';
import type { PlayerView } from '@mafia/shared';
import { errorText } from '../errors';
import { useVoice } from '../useVoice';

/** Why the server is muting you right now. Only called when voice is on and canSpeak is false. */
function mutedReason(view: PlayerView): string {
  const me = view.players.find((p) => p.id === view.selfId);
  if (view.phase === 'NIGHT') return 'Night: everyone is muted';
  if (view.phase === 'ROLE_REVEAL') return 'Muted while roles are shown';
  if (me && !me.alive) return "You're out: listening only";
  return 'Muted';
}

const buttonClass = 'min-h-11 rounded-lg border border-neutral-700 px-4 py-2 text-sm';

export default function VoiceBar({
  view,
  onSwitch,
}: {
  view: PlayerView;
  onSwitch: (enabled: boolean) => Promise<string | null>;
}) {
  const voice = useVoice(view);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const isHost = view.selfId === view.hostId;
  const { available, enabled, canSpeak } = view.voice;

  // Players see nothing until the host turns voice on. The host always sees the switch.
  if (!enabled && !isHost) return null;

  const flip = async () => {
    const e = await onSwitch(!enabled);
    setSwitchError(e ? errorText(e) : null);
  };

  const names = voice.speaking
    .filter((id) => id !== view.selfId)
    .map((id) => view.players.find((p) => p.id === id)?.name)
    .filter(Boolean);

  return (
    <aside
      aria-label="Voice chat"
      className="sticky bottom-0 z-20 flex flex-col gap-2 border-t border-neutral-800 bg-neutral-950/95 px-4 py-2 backdrop-blur"
    >
      {!available ? (
        <p className="text-center text-sm text-neutral-400">Voice chat is not set up on this server.</p>
      ) : (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {enabled && voice.status === 'idle' && (
            <button type="button" className={`${buttonClass} bg-green-800 font-semibold`} onClick={voice.join}>
              Join voice
            </button>
          )}
          {enabled && voice.status === 'connecting' && <span className="text-sm text-neutral-300">Connecting voice...</span>}
          {enabled && voice.status === 'connected' && (
            <>
              <button
                type="button"
                aria-pressed={voice.micWanted}
                disabled={!canSpeak}
                className={`${buttonClass} relative flex items-center gap-2 font-semibold transition-colors duration-200 disabled:opacity-50 ${
                  voice.selfSpeaking
                    ? 'border-green-400 bg-green-700 ring-2 ring-green-400/70'
                    : voice.mic
                      ? 'bg-green-900'
                      : ''
                }`}
                onClick={voice.toggleMic}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-2.5 w-2.5 rounded-full ${
                    voice.selfSpeaking ? 'animate-pulse bg-green-300' : voice.mic ? 'bg-green-500' : 'bg-neutral-600'
                  }`}
                />
                {voice.mic ? 'Mic on' : voice.micWanted ? 'Starting mic...' : 'Mic off'}
              </button>
              <button type="button" className={`${buttonClass} text-neutral-300`} onClick={voice.leave}>
                Leave voice
              </button>
            </>
          )}
          {isHost && (
            <button type="button" className={`${buttonClass} text-neutral-300`} onClick={flip}>
              {enabled ? 'Turn voice off (host)' : 'Turn voice on (host)'}
            </button>
          )}
        </div>
      )}

      {enabled && voice.status === 'connected' && !canSpeak && (
        <p role="status" className="text-center text-sm text-amber-300">
          {mutedReason(view)}
        </p>
      )}
      {voice.needsTap && (
        <button type="button" className={`${buttonClass} border-amber-600 text-amber-200`} onClick={voice.enableSound}>
          Tap to turn on sound
        </button>
      )}
      {enabled && voice.status === 'connected' && voice.mic && (
        <p role="status" className={`text-center text-sm ${voice.selfSpeaking ? 'font-semibold text-green-300' : 'text-neutral-400'}`}>
          {voice.selfSpeaking ? "You're speaking" : 'Mic is live. Others can hear you when you talk.'}
        </p>
      )}
      {names.length > 0 && <p className="text-center text-sm text-neutral-300">Speaking: {names.join(', ')}</p>}
      {(voice.error || switchError) && (
        <p role="alert" className="text-center text-sm text-red-400">
          {voice.error ?? switchError}
        </p>
      )}
    </aside>
  );
}
