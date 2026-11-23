const OPEN_VSX = 'https://open-vsx.org';

export async function getExtension(id) {
  const dot = id.indexOf('.');
  const response = await fetch(
    `${OPEN_VSX}/api/${encodeURIComponent(id.slice(0, dot))}/${encodeURIComponent(id.slice(dot + 1))}`,
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

export async function searchExtensions(query, signal) {
  const response = await fetch(`${OPEN_VSX}/api/-/search?${new URLSearchParams({ query, size: '8' })}`, { signal });
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()).extensions || [];
}
