// Remembers which groups this browser can open. The token is the key to a group,
// so it stays on this device unless someone shares the group's link.

export interface SavedGroup { id: number; name: string; token: string }

const KEY = 'tab-groups';

export function savedGroups(): SavedGroup[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return []; // storage is blocked or damaged: carry on without it
  }
}

const write = (list: SavedGroup[]) => {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 8))); } catch { /* not remembered, still usable */ }
};

export const saveGroup = (group: SavedGroup) => write([group, ...savedGroups().filter((g) => g.id !== group.id)]);
export const forgetGroup = (id: number) => write(savedGroups().filter((g) => g.id !== id));

/** The part after # never reaches the server, so the token isn't logged anywhere. */
export const shareLink = (group: SavedGroup) => `${location.origin}/#/g/${group.id}/${group.token}`;
