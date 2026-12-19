import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api from '../api/client.js';
import FlashMessages from '../components/FlashMessages.jsx';

export function CallPage() {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const isLive = searchParams.get('live') === 'true';

  const [booking, setBooking] = useState(null);
  const [flashes, setFlashes] = useState(() =>
    (location.state?.warnings || []).map((w) => ({ category: 'warning', text: w }))
  );
  const [statusBadge, setStatusBadge] = useState('● In progress');
  const [statusMsg, setStatusMsg] = useState(
    'The AI agent is negotiating on your behalf. This page checks for updates automatically.'
  );
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    api
      .getBooking(id)
      .then((res) => setBooking(res.booking))
      .catch((err) => setFlashes([{ category: 'error', text: err.message }]));
  }, [id]);

  // Live polling loop: 5s interval, 15min max wait (mirrors call.html)
  useEffect(() => {
    if (!isLive) return undefined;

    let cancelled = false;
    let timer = null;
    const startTime = Date.now();
    const maxWaitMs = 15 * 60 * 1000;
    const pollInterval = 5000;

    const poll = async () => {
      if (cancelled) return;
      if (Date.now() - startTime > maxWaitMs) {
        setStatusMsg(
          "The call is taking longer than expected. Click 'View results' when you're ready."
        );
        return;
      }
      try {
        const res = await api.getBookingStatus(id);
        if (cancelled) return;
        if (res.done) {
          setStatusBadge('✓ Call complete');
          setStatusMsg('Call finished! Loading your results…');
          timer = setTimeout(() => {
            if (!cancelled) navigate(`/bookings/${id}`);
          }, 1200);
          return;
        }
      } catch {
        // retry on network error
      }
      timer = setTimeout(poll, pollInterval);
    };

    timer = setTimeout(poll, 3000);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [id, isLive, navigate]);

  const handleStartCall = async (e) => {
    e.preventDefault();
    setStarting(true);
    try {
      const res = await api.startCall(id);
      setFlashes([{ category: 'success', text: `✓ Call initiated! Call SID: ${res.call_sid}` }]);
      setSearchParams({ live: 'true' });
    } catch (err) {
      setFlashes([{ category: 'error', text: err.message }]);
    } finally {
      setStarting(false);
    }
  };

  if (!booking) {
    return (
      <>
        <FlashMessages messages={flashes} />
        <p className="muted">Loading booking…</p>
      </>
    );
  }

  return (
    <>
      <FlashMessages messages={flashes} />

      {isLive ? (
        <>
          <p className="eyebrow" id="call-status-badge">
            {statusBadge}
          </p>
          <h1>AI agent is calling…</h1>
          <p className="lead">
            {booking.title} &nbsp;·&nbsp; {booking.phone}
          </p>

          <div className="card" style={{ marginTop: 22 }}>
            <div className="wave" aria-hidden="true">
              {Array.from({ length: 32 }).map((_, i) => (
                <i key={i} />
              ))}
            </div>
            <p className="muted" style={{ marginTop: 16, fontSize: '0.9rem' }}>
              {statusMsg}
            </p>
            <div className="btn-row" style={{ marginTop: 12 }}>
              <Link to={`/bookings/${id}`} className="btn">
                View results
              </Link>
              <Link to="/" className="btn ghost">
                Back to dashboard
              </Link>
            </div>
          </div>
        </>
      ) : (
        <>
          <p className="eyebrow">Ready to call</p>
          <h1>Start AI call</h1>
          <p className="lead">
            {booking.title} &nbsp;·&nbsp; {booking.phone}
          </p>

          <div className="card" style={{ marginTop: 22 }}>
            <h3>Booking summary</h3>
            <p className="muted">
              <strong>Provider:</strong> {booking.title} ({booking.target_type})
              <br />
              <strong>Duration:</strong> {booking.required_duration_min} minutes
              <br />
              <strong>Must book by:</strong> {String(booking.max_date || '').slice(0, 10)}
              {booking.special_instructions && (
                <>
                  <br />
                  <strong>Instructions:</strong> {booking.special_instructions}
                </>
              )}
            </p>

            <form onSubmit={handleStartCall} style={{ marginTop: 16 }}>
              <button type="submit" className="btn" disabled={starting}>
                {starting ? 'Starting…' : '▶ Start AI Call Now'}
              </button>
              <Link to="/" className="btn ghost" style={{ marginLeft: 10 }}>
                Cancel
              </Link>
            </form>
          </div>

          <div className="card" style={{ marginTop: 24 }}>
            <h3>What happens next?</h3>
            <ul className="plain">
              <li>
                🤖 The AI agent will call <strong>{booking.phone}</strong>
              </li>
              <li>💬 It will negotiate a time that fits your calendar</li>
              <li>✅ Once confirmed, results will appear on the results page automatically</li>
            </ul>
          </div>
        </>
      )}
    </>
  );
}

export default CallPage;

