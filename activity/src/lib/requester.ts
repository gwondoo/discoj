import type {Track} from './types.ts';

export interface Person { id: string; name: string; avatar: string }

// Discord's default avatar for users without one (new username system: (id >> 22) % 6).
export function defaultAvatar(id: string) {
  try { return `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(id) >> 22n) % 6n)}.png`; }
  catch { return 'https://cdn.discordapp.com/embed/avatars/0.png'; }
}

// The server sends what the bot's member cache knows; people in the Activity fill the gaps.
// Without a name there is nothing worth showing (DESIGN-v2.md 1.3).
export function requesterOf(track: Track | undefined, crowd: {id: string, name: string, avatar: string | null}[]): Person | null {
  const by = track?.requestedBy;
  if (!by) return null;
  const fan = crowd.find(person => person.id === by.id);
  const name = by.name ?? fan?.name;
  if (!name) return null;
  return {id: by.id, name, avatar: by.avatar ?? fan?.avatar ?? defaultAvatar(by.id)};
}
