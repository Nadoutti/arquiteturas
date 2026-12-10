// Chamadas ao servidor. Em erro, lança ApiError com { status, body }; status 0 = servidor fora do ar.
export class ApiError extends Error {
  constructor(status, body) { super(body?.error ?? 'servidor fora do ar'); this.status = status; this.body = body; }
}

async function call(method, route, query = {}, body, extra = {}) {
  const init = { method, signal: AbortSignal.timeout(15000), ...extra };
  if (body !== undefined) Object.assign(init, { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  let res, data;
  try {
    res = await fetch(`/api/${route}?${new URLSearchParams(query)}`, init);
    data = await res.json();
  } catch {
    throw new ApiError(0, null);
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

export const api = {
  tree: () => call('GET', 'tree'),
  read: (path) => call('GET', 'drawing', { path }),
  write: (path, text, hash, extra) => call('PUT', 'drawing', { path }, { text, hash }, extra),
  folder: (path) => call('POST', 'folder', {}, { path }),
  move: (kind, from, to) => call('POST', 'move', {}, { kind, from, to }),
  trash: (kind, path) => call('POST', 'trash', {}, { kind, path }),
  keep: (path, text) => call('POST', 'keep', {}, { path, text }),
  thumb: (hash) => call('GET', 'thumb', { hash }),
  saveThumb: (hash, data) => call('PUT', 'thumb', { hash }, data),
  theme: () => call('GET', 'theme'),
  importFrom: (path) => call('GET', 'import', { path }),
  complete: (path) => call('GET', 'complete', { path }),
};
