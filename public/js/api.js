// Thin fetch wrapper for the REST API. Always sends/receives JSON and the session cookie.

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details || {};
  }
}

async function request(method, url, body) {
  const opts = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check that it is running and try again.');
  }
  if (res.status === 204) return null;
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON body */ }
  if (!res.ok) throw new ApiError(res.status, data?.error || `Request failed (${res.status}).`, data?.details);
  return data;
}

const qs = (params) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const api = {
  meta: () => request('GET', '/api/meta'),
  me: () => request('GET', '/api/auth/me'),
  login: (email, password) => request('POST', '/api/auth/login', { email, password }),
  register: (name, email, password) => request('POST', '/api/auth/register', { name, email, password }),
  logout: () => request('POST', '/api/auth/logout', {}),
  faqs: (filters) => request('GET', `/api/faqs${qs(filters)}`),
  tickets: (filters) => request('GET', `/api/tickets${qs(filters)}`),
  ticket: (id) => request('GET', `/api/tickets/${encodeURIComponent(id)}`),
  createTicket: (data) => request('POST', '/api/tickets', data),
  updateTicket: (id, data) => request('PATCH', `/api/tickets/${encodeURIComponent(id)}`, data),
  // Empty JSON body so the request carries Content-Type: application/json (the server's CSRF check).
  withdrawTicket: (id) => request('DELETE', `/api/tickets/${encodeURIComponent(id)}`, {}),
  reply: (id, body) => request('POST', `/api/tickets/${encodeURIComponent(id)}/replies`, { body }),
  agents: () => request('GET', '/api/agents'),
};
