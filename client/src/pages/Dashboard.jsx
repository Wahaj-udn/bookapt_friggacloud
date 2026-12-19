import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../api/client.js';
import StatusBadge from '../components/StatusBadge.jsx';
import FlashMessages from '../components/FlashMessages.jsx';

export function Dashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [searchParams] = useSearchParams();

  const flashes = [];
  if (searchParams.get('flash_success')) {
    flashes.push({ category: 'success', text: searchParams.get('flash_success') });
  }
  if (searchParams.get('flash_error')) {
    flashes.push({ category: 'error', text: searchParams.get('flash_error') });
  }
  if (error) {
    flashes.push({ category: 'error', text: error });
  }

  const load = async () => {
    try {
      const res = await api.getDashboard();
      setData(res);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const userName = data?.user_name || 'Wahaj';
  const savedProviders = data?.saved_providers || [];
  const recentBookings = data?.recent_bookings || [];

  return (
    <>
      <FlashMessages messages={flashes} />

      <p className="eyebrow">Dashboard</p>
      <h1>Good morning, {userName}</h1>
      <p className="lead">What would you like to book today?</p>

      <div className="card" style={{ marginTop: 26 }}>
        <h3>Book an appointment</h3>
        <div className="btn-row" style={{ marginTop: 12 }}>
          <Link to="/bookings/new" className="btn">
            + New booking
          </Link>
          <Link to="/providers" className="btn ghost">
            Manage providers
          </Link>
          {data?.calendar_connected ? (
            <button
              type="button"
              className="btn ghost"
              onClick={async () => {
                await api.logoutCalendar();
                load();
              }}
            >
              Calendar connected ({data.calendar_email || 'Google'}) · Disconnect
            </button>
          ) : (
            <a href="/calendar/auth" className="btn ghost">
              Connect Google Calendar
            </a>
          )}
        </div>
      </div>

      <h2 style={{ marginTop: 48 }}>Your saved providers</h2>
      {savedProviders.length > 0 ? (
        <div className="grid">
          {savedProviders.slice(0, 3).map((provider) => (
            <div className="card" key={provider.id}>
              <span className="pill">
                {String(provider.target_type || '').replace(/\b\w/g, (c) => c.toUpperCase())}
              </span>
              <h3 style={{ marginTop: 12 }}>{provider.title}</h3>
              <p className="muted">
                {provider.phone}
                <br />
                Added: {String(provider.created_at || '').slice(0, 10)}
              </p>
              <Link to={`/bookings/new?provider_id=${provider.id}`} className="btn">
                Book with {String(provider.title || '').split(' ')[0]}
              </Link>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">
          No saved providers yet. <Link to="/providers">Add your first provider</Link>
        </p>
      )}

      <h2 style={{ marginTop: 48 }}>Recent bookings</h2>
      {recentBookings.length > 0 ? (
        <div className="grid">
          {recentBookings.map((b) => (
            <div className="card" key={b.id}>
              <StatusBadge status={b.status} />
              <h3 style={{ marginTop: 12 }}>{b.title}</h3>
              <p className="muted">
                {b.phone}
                <br />
                {String(b.created_at || '').slice(0, 10)}
                {b.special_instructions && (
                  <>
                    <br />
                    <em>
                      {b.special_instructions.slice(0, 60)}
                      {b.special_instructions.length > 60 ? '…' : ''}
                    </em>
                  </>
                )}
              </p>
              <div className="btn-row" style={{ marginTop: 6 }}>
                <Link to={`/bookings/${b.id}`} className="btn ghost">
                  View results
                </Link>
                {b.status !== 'done' && b.status !== 'booked' && b.status !== 'in_call' && (
                  <Link to={`/bookings/${b.id}/call`} className="btn">
                    Start call
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">
          No bookings yet. <Link to="/bookings/new">Create your first booking</Link>
        </p>
      )}
    </>
  );
}

export default Dashboard;

