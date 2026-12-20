import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlayerView } from '@mafia/shared';
import type { Room } from 'livekit-client';
import { errorText } from './errors';
import { emitAck } from './socket';

export type VoiceStatus = 'idle' | 'connecting' | 'connected';

/**
 * Voice chat through LiveKit. The server decides who may speak (the mic button only shows that
 * decision). The LiveKit code is loaded on demand, so players who never join voice do not download it.
 */
export function useVoice(view: PlayerView) {
  const roomRef = useRef<Room | null>(null);
  const [status, setStatus] = useState<VoiceStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [wantMic, setWantMic] = useState(false);
  const [micLive, setMicLive] = useState(false);
  const [speaking, setSpeaking] = useState<string[]>([]);
  // Whether LiveKit hears YOU talking right now. Drives the "you are speaking" indicator.
  const [selfSpeaking, setSelfSpeaking] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);

  const enabled = view.voice.enabled;
  const canSpeak = view.voice.canSpeak;
  const phase = view.phase;

  const reset = useCallback(() => {
    roomRef.current = null;
    setStatus('idle');
    setWantMic(false);
    setMicLive(false);
    setSpeaking([]);
    setSelfSpeaking(false);
    setNeedsTap(false);
  }, []);

  const leave = useCallback(() => {
    roomRef.current?.disconnect();
    reset();
  }, [reset]);

  const join = useCallback(async () => {
    if (roomRef.current) return;
    setError(null);
    setStatus('connecting');
    const res = await emitAck<{ url: string; token: string }>('voice:token');
    if (!res.ok) {
      setStatus('idle');
      setError(errorText(res.error));
      return;
    }
    try {
      const { Room, RoomEvent, Track } = await import('livekit-client');
      const room = new Room();
      roomRef.current = room;
      room
        .on(RoomEvent.TrackSubscribed, (track) => {
          if (track.kind === Track.Kind.Audio) document.body.appendChild(track.attach());
        })
        .on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((el) => el.remove()))
        .on(RoomEvent.ActiveSpeakersChanged, (list) => {
          setSpeaking(list.map((p) => p.identity));
          setSelfSpeaking(list.some((p) => p.isLocal));
        })
        .on(RoomEvent.AudioPlaybackStatusChanged, () => setNeedsTap(!room.canPlaybackAudio))
        .on(RoomEvent.Disconnected, () => {
          if (roomRef.current === room) reset();
        });
      await room.connect(res.url, res.token);
      setStatus('connected');
      setNeedsTap(!room.canPlaybackAudio);
    } catch {
      roomRef.current?.disconnect();
      reset();
      setError('Could not connect to voice. Try again.');
    }
  }, [reset]);

  // Open or close the mic to match what the player wants AND what the server allows.
  // The game snapshot (canSpeak) reaches the phone BEFORE LiveKit has applied the new permission, so
  // we only try to publish once LiveKit itself says canPublish is true. We keep the player's wish
  // (wantMic) across the night, so the mic comes back by itself in the morning.
  const [permissionTick, setPermissionTick] = useState(0);
  const micRetries = useRef(0);
  useEffect(() => {
    const room = roomRef.current;
    if (!room || status !== 'connected') return;
    const lp = room.localParticipant;
    const bump = () => setPermissionTick((n) => n + 1);
    const sync = () => setMicLive(lp.isMicrophoneEnabled);
    lp.on('participantPermissionsChanged', bump);
    lp.on('localTrackPublished', sync);
    lp.on('localTrackUnpublished', sync);
    lp.on('trackMuted', sync);
    lp.on('trackUnmuted', sync);
    const onSelfSpeaking = (v: boolean) => setSelfSpeaking(v);
    lp.on('isSpeakingChanged', onSelfSpeaking);

    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const want = wantMic && canSpeak;
    if (!want) {
      if (lp.isMicrophoneEnabled) lp.setMicrophoneEnabled(false).catch(() => {});
      micRetries.current = 0;
      sync();
    } else if (lp.permissions?.canPublish) {
      lp.setMicrophoneEnabled(true)
        .then(() => {
          micRetries.current = 0;
          sync();
        })
        .catch((e: unknown) => {
          if (cancelled) return;
          const name = e instanceof Error ? e.name : '';
          if (['NotAllowedError', 'NotFoundError', 'NotReadableError', 'SecurityError'].includes(name)) {
            // The browser refused the microphone. Give up and tell the player.
            setWantMic(false);
            setError('Microphone is blocked. Allow it in your browser settings, then tap Mic.');
            return;
          }
          // Anything else is probably timing. Try again a few times.
          if (micRetries.current < 5) {
            micRetries.current += 1;
            timer = setTimeout(bump, 1500);
          } else {
            setWantMic(false);
            setError('Could not turn the mic on. Tap Mic to try again.');
          }
        });
    }
    // else: LiveKit has not granted publishing yet. 'participantPermissionsChanged' runs this again.

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      lp.off('participantPermissionsChanged', bump);
      lp.off('localTrackPublished', sync);
      lp.off('localTrackUnpublished', sync);
      lp.off('trackMuted', sync);
      lp.off('trackUnmuted', sync);
      lp.off('isSpeakingChanged', onSelfSpeaking);
    };
  }, [wantMic, canSpeak, status, permissionTick, phase]);

  // Safety net: if the player wants the mic and the server allows it, but the mic is off anyway
  // (LiveKit dropped the track when permission flipped, a phase changed, the browser paused it),
  // kick the effect above every few seconds until it is back on.
  useEffect(() => {
    if (status !== 'connected' || !wantMic || !canSpeak) return;
    const id = setInterval(() => {
      const lp = roomRef.current?.localParticipant;
      if (lp && lp.permissions?.canPublish && !lp.isMicrophoneEnabled) setPermissionTick((n) => n + 1);
    }, 3000);
    return () => clearInterval(id);
  }, [status, wantMic, canSpeak]);

  // Host turned voice off, or we left the room: disconnect.
  useEffect(() => {
    if (!enabled && roomRef.current) leave();
  }, [enabled, leave]);

  // Closing the page or leaving the game room disconnects.
  useEffect(() => leave, [leave]);

  const toggleMic = useCallback(() => setWantMic((v) => !v), []);
  const enableSound = useCallback(async () => {
    await roomRef.current?.startAudio();
    setNeedsTap(!(roomRef.current?.canPlaybackAudio ?? true));
  }, []);

  return {
    status,
    error,
    mic: micLive,
    micWanted: wantMic && canSpeak,
    speaking,
    selfSpeaking: selfSpeaking && micLive,
    needsTap,
    join,
    leave,
    toggleMic,
    enableSound,
  };
}
