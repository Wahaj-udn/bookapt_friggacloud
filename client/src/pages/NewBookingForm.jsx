import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../api/client.js';
import FlashMessages from '../components/FlashMessages.jsx';

export function NewBookingForm() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const preselectedId = searchParams.get('provider_id') || '';

  const [providers, setProviders] = useState([]);
  const [flashes, setFlashes] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    provider_id: preselectedId,
    preferred_date: '',
    preferred_time: '',
    secondary_time: '',
    reason: '',
    use_calendar: false,
    calendar_window: 'this_week',
    duration: '45',
  });

  useEffect(() => {
    api
      .getProviders()
      .then((list) => setProviders(list))
      .catch((err) => setFlashes([{ category: 'error', text: err.message }]));
  }, []);

  useEffect(() => {
    if (preselectedId) {
      setForm((prev) => ({ ...prev, provider_id: preselectedId }));
    }
  }, [preselectedId]);

  const preselectedProvider = preselectedId
    ? providers.find((p) => p.id === preselectedId)
    : null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setFlashes([]);
    try {
      const res = await api.createBooking({
        ...form,
        duration: Number(form.duration),
      });
      navigate(`/bookings/${res.booking.id}/call`, {
        state: { warnings: res.warnings || [] },
      });
    } catch (err) {
      setFlashes([{ category: 'error', text: err.message }]);
      setSubmitting(false);
    }
  };

  return (
    <>
      <FlashMessages messages={flashes} />

      <p className="eyebrow">Appointment request</p>
      <h1>What do you need?</h1>

      <form onSubmit={handleSubmit}>
        {preselectedProvider ? (
          <div className="card" style={{ marginTop: 20 }}>
            <span className="pill">
              {String(preselectedProvider.target_type || '').replace(/\b\w/g, (c) =>
                c.toUpperCase()
              )}
            </span>
            <h3 style={{ marginTop: 12 }}>{preselectedProvider.title}</h3>
            <p className="muted" style={{ margin: 0 }}>
              {preselectedProvider.phone}
            </p>
          </div>
        ) : (
          <div className="card" style={{ marginTop: 20 }}>
            <label htmlFor="provider_select">Select Provider</label>
            <select
              id="provider_select"
              value={form.provider_id}
              onChange={(e) => setForm({ ...form, provider_id: e.target.value })}
              required
            >
              <option value="">-- Choose a provider --</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.target_type})
                </option>
              ))}
            </select>
            <p className="muted" style={{ fontSize: '0.9rem' }}>
              Don&apos;t see your provider? <Link to="/providers">Add a new one</Link>
            </p>
          </div>
        )}

        <div className="grid" style={{ marginTop: 24 }}>
          <div className="card">
            <h3>Appointment details</h3>
            <label htmlFor="d">Preferred date</label>
            <input
              type="date"
              id="d"
              value={form.preferred_date}
              onChange={(e) => setForm({ ...form, preferred_date: e.target.value })}
              required
            />
            <label htmlFor="t1">Preferred time</label>
            <input
              type="time"
              id="t1"
              value={form.preferred_time}
              onChange={(e) => setForm({ ...form, preferred_time: e.target.value })}
              required
            />
            <label htmlFor="t2">Secondary preferred time (optional)</label>
            <input
              type="time"
              id="t2"
              value={form.secondary_time}
              onChange={(e) => setForm({ ...form, secondary_time: e.target.value })}
            />
          </div>

          <div className="card">
            <h3>Reason for appointment</h3>
            <textarea
              rows="5"
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              placeholder="Tell the AI what you need help with…"
              required
            />
            <p className="muted" style={{ fontSize: '0.9rem' }}>
              The AI will use this information when speaking with the provider. For example:
              &ldquo;I need a haircut and beard trim.&rdquo;
            </p>
          </div>
        </div>

        <div className="card" style={{ marginTop: 24 }}>
          <h3>What if your preferred times aren&apos;t available?</h3>
          <p className="muted">
            If your preferred times don&apos;t work, we can check your Google Calendar and suggest a
            free time. Your typed date is always allowed — this window only adds later
            alternatives, it never cuts your preferred date short.
          </p>
          <label style={{ display: 'flex', alignItems: 'center', marginBottom: 18 }}>
            <input
              type="checkbox"
              checked={form.use_calendar}
              onChange={(e) => setForm({ ...form, use_calendar: e.target.checked })}
            />
            Use Google Calendar to find alternatives
          </label>
          <label htmlFor="win">How far out the agent may go if preferred times are taken</label>
          <select
            id="win"
            value={form.calendar_window}
            onChange={(e) => setForm({ ...form, calendar_window: e.target.value })}
          >
            <option value="today">Today</option>
            <option value="tomorrow">Tomorrow</option>
            <option value="this_week">This week</option>
          </select>
          <label htmlFor="dur">Preferred appointment duration</label>
          <select
            id="dur"
            value={form.duration}
            onChange={(e) => setForm({ ...form, duration: e.target.value })}
          >
            <option value="30">30 minutes</option>
            <option value="45">45 minutes</option>
            <option value="60">60 minutes</option>
          </select>
        </div>

        <div className="card" style={{ marginTop: 24 }}>
          <h2>Ready to make the call?</h2>
          <p className="muted" style={{ marginTop: 18 }}>
            By starting the call, you authorize the AI agent to contact this provider on your
            behalf.
          </p>
          <div className="btn-row">
            <button type="submit" className="btn" disabled={submitting}>
              {submitting ? 'Creating…' : 'Create booking & prepare call'}
            </button>
            <Link to="/" className="btn ghost">
              Cancel
            </Link>
          </div>
        </div>
      </form>
    </>
  );
}

export default NewBookingForm;

