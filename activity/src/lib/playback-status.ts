import type {Scene} from './types.ts';

// The one screen state every component reads. See DESIGN-v2.md "1.4 상태 목록".
export type Status = 'connecting' | 'error' | 'disconnected' | 'buffering' | 'needs-host' | 'empty' | 'playing' | 'paused';

export function playbackStatus({authenticated, needsReconnect = false, online, current, loading, items}: {
  authenticated: boolean;
  needsReconnect?: boolean;
  online: boolean;
  current: {state: string} | null | undefined;
  loading?: unknown;
  items?: readonly unknown[];
}): Status {
  if (needsReconnect) return 'error';
  if (!authenticated) return 'connecting';
  // An old playing snapshot must not animate a disconnected view.
  if (!online) return 'disconnected';
  if (loading) return 'buffering';
  if (!current) return items && items.length === 0 ? 'empty' : 'needs-host';
  return current.state === 'playing' ? 'playing' : 'paused';
}

// Server and playback tab are unreachable, so shown playback state is unconfirmed.
export const offline = (status: Status) => status === 'connecting' || status === 'error' || status === 'disconnected';

export function sceneOf(status: Status): Scene {
  if (status === 'playing' || status === 'paused') return status;
  return status === 'buffering' ? 'loading' : 'waiting';
}
