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
  const [speaking, setSpeaking] = useState<string[]>([]);
  const [needsTap, setNeedsTap] = useState(false);

  const enabled = view.voice.enabled;
  const canSpeak = view.voice.canSpeak;

  const reset = useCallback(() => {
    roomRef.current = null;
    setStatus('idle');
    setWantMic(false);
    setSpeaking([]);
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
        .on(RoomEvent.ActiveSpeakersChanged, (list) => setSpeaking(list.map((p) => p.identity)))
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
  // If the server has not granted publishing yet, LiveKit tells us when it does and this runs again.
  const [permissionTick, setPermissionTick] = useState(0);
  useEffect(() => {
    const room = roomRef.current;
    if (!room || status !== 'connected') return;
    const onPermission = () => setPermissionTick((n) => n + 1);
    room.localParticipant.on('participantPermissionsChanged', onPermission);
    room.localParticipant
      .setMicrophoneEnabled(wantMic && canSpeak)
      .catch(() => {
        // Refused (no permission yet, or the browser blocked the mic). Show the mic as off.
        if (wantMic && canSpeak) setWantMic(false);
      });
    return () => {
      room.localParticipant.off('participantPermissionsChanged', onPermission);
    };
  }, [wantMic, canSpeak, status, permissionTick]);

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

  return { status, error, mic: wantMic && canSpeak, speaking, needsTap, join, leave, toggleMic, enableSound };
}
