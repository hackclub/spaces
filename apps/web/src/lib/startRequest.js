const KEY = 'spaces-start-request';

export const openPath = (spaceId) => `/open/${spaceId}`;

export function takeStartRequest(spaceId) {
  try {
    const wanted = sessionStorage.getItem(KEY) === String(spaceId);
    sessionStorage.removeItem(KEY);
    return wanted;
  } catch {
    return false;
  }
}

export function startInNewTab(spaceId) {
  try {
    sessionStorage.setItem(KEY, String(spaceId));
  } catch {}
  const tab = window.open(openPath(spaceId), '_blank');
  if (!tab) return false;
  tab.opener = null;
  takeStartRequest(spaceId);
  return true;
}
