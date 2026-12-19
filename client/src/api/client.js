async function request(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  getDashboard: () => request('/api/dashboard'),
  getProviders: () => request('/api/providers'),
  addProvider: (payload) =>
    request('/api/providers', { method: 'POST', body: JSON.stringify(payload) }),
  deleteProvider: (id) =>
    request(`/api/providers/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  createBooking: (payload) =>
    request('/api/bookings/create', { method: 'POST', body: JSON.stringify(payload) }),
  getBooking: (id) => request(`/api/bookings/${encodeURIComponent(id)}`),
  startCall: (id) =>
    request(`/api/bookings/${encodeURIComponent(id)}/start-call`, { method: 'POST' }),
  getBookingStatus: (id) => request(`/api/bookings/${encodeURIComponent(id)}/status`),
  approveHold: (id) =>
    request(`/api/bookings/${encodeURIComponent(id)}/approve-hold`, { method: 'POST' }),
  declineHold: (id) =>
    request(`/api/bookings/${encodeURIComponent(id)}/decline-hold`, { method: 'POST' }),

  getCalendarStatus: () => request('/calendar/status'),
  logoutCalendar: () => request('/calendar/logout'),
};

export default api;

