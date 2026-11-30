import type {Scene} from './types.ts';
import {playbackStatus, sceneOf} from './playback-status.ts';

// The shared, confirmed playback state drives the character, never optimistic clicks.
export function playbackScene({online, current, loading}: {
  online: boolean;
  current: {state: string} | null | undefined;
  loading?: unknown;
}): Scene {
  return sceneOf(playbackStatus({authenticated: true, online, current, loading}));
}
