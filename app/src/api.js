/*
 * api.js - one place that talks to the backend.
 * ================================================================
 * Every request goes through `api()`, which:
 *   - joins the path onto the configured server address
 *   - sends the session token when there is one
 *   - gives up after 10 s so an unreachable laptop shows a message
 *     instead of a spinner that never ends
 *   - throws an Error whose message is the server's own "error"
 *     field, so the screens can show it verbatim
 *
 * Change DEFAULT_SERVER (or edit it on the sign-in screen) to point
 * at the laptop's IPv4 address:  http://<laptop-ip>:3000
 */

export const DEFAULT_SERVER = 'http://172.20.10.2:3000';
export const TIMEOUT_MS = 10000;

export const withServer = (server, path) =>
  `${String(server || DEFAULT_SERVER).replace(/\/+$/, '')}${path}`;

function startTimeout() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

/**
 * @param {string} server  base address, e.g. http://192.168.0.10:3000
 * @param {string} path    path, e.g. /api/profile
 * @param {object} [opts]  { method, body, token, timeout }
 */
export async function api(server, path, opts = {}) {
  const { method = 'GET', body, token, timeout = true } = opts;
  const { signal, done } = timeout ? startTimeout() : { signal: undefined, done() {} };

  let res;
  try {
    res = await fetch(withServer(server, path), {
      method,
      signal,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    done();
    if (e && e.name === 'AbortError')
      throw new Error('The server did not answer in time. Check the address below.');
    throw new Error('Cannot reach the server. Check the address and that the '
                  + 'phone and the laptop are on the same Wi-Fi.');
  }
  done();

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/* ------------------------------------------------------------------ */
/* Endpoint helpers - kept together so the screens read like prose.    */
/* ------------------------------------------------------------------ */

export const auth = {
  login: (server, body) =>
    api(server, '/api/auth/login', { method: 'POST', body }),
  register: (server, body) =>
    api(server, '/api/auth/register', { method: 'POST', body }),
  me: (server, token) => api(server, '/api/auth/me', { token }),
};

export const live = {
  latest: (server, token) => api(server, '/api/latest', { token }),
  latestStacks: (server, token) => api(server, '/api/latest/stacks', { token }),
  alerts: (server, token, query = '?limit=20') =>
    api(server, '/api/alerts' + query, { token }),
  fan: (server, token) => api(server, '/api/fan', { token }),
  treat: (server, token) => api(server, '/api/treat', { token }),
  stats: (server, token) => api(server, '/api/stats', { token }),
  rules: (server, token) => api(server, '/api/rules', { token }),
  resolveAlert: (server, token, body) =>
    api(server, '/api/alerts/resolve', { method: 'POST', token, body }),
  startTreatment: (server, token, body) =>
    api(server, '/api/treat/start', { method: 'POST', token, body }),
  endTreatment: (server, token) =>
    api(server, '/api/treat/end', { method: 'POST', token, body: {} }),
};

export const profile = {
  get: (server, token) => api(server, '/api/profile', { token }),
};

export const history = {
  list: (server, token, query) => api(server, '/api/history' + query, { token }),
};

export const stores = {
  list: (server, token) => api(server, '/api/stores', { token }),
  create: (server, token, body) =>
    api(server, '/api/stores', { method: 'POST', token, body }),
  update: (server, token, id, body) =>
    api(server, `/api/stores/${id}`, { method: 'PUT', token, body }),
  remove: (server, token, id) =>
    api(server, `/api/stores/${id}`, { method: 'DELETE', token }),
  addStack: (server, token, storeId, body) =>
    api(server, `/api/stores/${storeId}/stacks`, { method: 'POST', token, body }),
  updateStack: (server, token, id, body) =>
    api(server, `/api/stacks/${id}`, { method: 'PUT', token, body }),
  removeStack: (server, token, id) =>
    api(server, `/api/stacks/${id}`, { method: 'DELETE', token }),
};

/* Administrator-only cross-client view. The admin does not need a
   store of their own for this to work: it is built from the users,
   stores and readings tables directly. */
export const admin = {
  clients: (server, token) => api(server, '/api/admin/clients', { token }),
  client: (server, token, id) =>
    api(server, `/api/admin/clients/${id}`, { token }),
};
