import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api from '../api/client.js';
import StatusBadge from '../components/StatusBadge.jsx';
import FlashMessages from '../components/FlashMessages.jsx';

export function BookingResults() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [booking, setBooking] = useState(null);
  const [calls, setCalls] = useState([]);
  const [flashes, setFlashes] = useState([]);
  const [openTranscripts, setOpenTranscripts] = useState({});
  const [busyAction, setBusyAction] = useState(false);

  const load = async () => {
    try {
      const res = await api.getBooking(id);
      setBooking(res.booking);
      setCalls(res.call_history?.calls || []);
    } catch (err) {
      setFlashes([{ category: 'error', text: err.message }]);
    }
  };

  useEffect(() => {
    load();
  }, [id]);

  const handleApproveHold = async () => {
    setBusyAction(true);
    try {
      await api.approveHold(id);
      navigate(`/bookings/${id}/call?live=true`);
    } catch (err) {
      setFlashes([{ category: 'error', text: err.message }]);
      setBusyAction(false);
    }
  };

  const handleDeclineHold = async () => {
    setBusyAction(true);
    try {
      await api.declineHold(id);
      setFlashes([{ category: 'info', text: 'Held offer declined.' }]);
      await load();
    } catch (err) {
      setFlashes([{ category: 'error', text: err.message }]);
    } finally {
      setBusyAction(false);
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

  const latest = calls.length > 0 ? calls[calls.length - 1] : null;
  const reversedCalls = [...calls].reverse();

  return (
    <>
      <FlashMessages messages={flashes} />

      {latest && latest.outcome === 'booked' ? (
        <>
          <p className="eyebrow tick">✓ Booked</p>
          <h1>Appointment confirmed!</h1>
          <p className="lead">
            Your AI agent successfully booked with <strong>{booking.title}</strong>.
          </p>
        </>
      ) : latest && latest.outcome === 'pending_user_approval' ? (
        <>
          <p className="eyebrow" style={{ color: '#f59e0b' }}>
            ⚠ Approval needed
          </p>
          <h1>Hold offer — your input needed</h1>
          <p className="lead">
            The business proposed a time outside your calendar windows. Review and approve below.
          </p>
        </>
      ) : latest ? (
        <>
          <p className="eyebrow">{String(latest.outcome || '').replace(/_/g, ' ')}</p>
          <h1>Booking attempt complete</h1>
          <p className="lead">
            AI agent called <strong>{booking.title}</strong>.
          </p>
        </>
      ) : (
        <>
          <p className="eyebrow">Booking</p>
          <h1>{booking.title}</h1>
          <p className="lead">No call results yet.</p>
        </>
      )}

      {latest && latest.confirmedStart ? (
        <div className="card" style={{ marginTop: 20 }}>
          <h3>{booking.title}</h3>
          <p className="muted" style={{ marginBottom: 8 }}>
            📅 {String(latest.confirmedStart).slice(0, 10)} &nbsp;·&nbsp; 🕐{' '}
            {String(latest.confirmedStart).slice(11, 16)}
            {latest.confirmedEnd ? ` – ${String(latest.confirmedEnd).slice(11, 16)}` : ''}
          </p>
          <p className="tick" style={{ margin: 0 }}>
            ✓ Confirmed by AI agent
          </p>
          {latest.priceMentioned && (
            <p className="muted" style={{ marginTop: 6, fontSize: '0.9rem' }}>
              Price mentioned: {latest.priceMentioned}
            </p>
          )}
          <div className="btn-row" style={{ marginTop: 14 }}>
            <Link to="/bookings/new" className="btn ghost">
              Book another appointment
            </Link>
            <Link to="/" className="btn ghost">
              Dashboard
            </Link>
          </div>
        </div>
      ) : calls.length === 0 ? (
        <div className="card" style={{ marginTop: 20 }}>
          <p className="muted">No calls have been placed for this booking yet.</p>
          <div className="btn-row">
            <Link to={`/bookings/${id}/call`} className="btn">
              Start AI call
            </Link>
          </div>
        </div>
      ) : null}

      {latest && latest.outcome === 'pending_user_approval' && latest.heldOfferStart && (
        <div className="card" style={{ marginTop: 24, borderLeft: '4px solid #f59e0b' }}>
          <h3>⚠ Business proposed a hold</h3>
          <p className="muted">
            Proposed: {String(latest.heldOfferStart).slice(0, 10)} at{' '}
            {String(latest.heldOfferStart).slice(11, 16)}
            {latest.heldOfferEnd ? ` – ${String(latest.heldOfferEnd).slice(11, 16)}` : ''}
          </p>
          {latest.businessConditions && (
            <p className="muted" style={{ fontSize: '0.9rem' }}>
              Conditions: {latest.businessConditions}
            </p>
          )}
          <div className="btn-row">
            <button
              type="button"
              className="btn"
              disabled={busyAction}
              onClick={handleApproveHold}
            >
              Approve &amp; call back
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={busyAction}
              onClick={handleDeclineHold}
            >
              Decline
            </button>
            <Link to={`/bookings/${id}/call`} className="btn ghost">
              Retry with new times
            </Link>
          </div>
        </div>
      )}

      {reversedCalls.length > 0 && (
        <>
          <h2 style={{ marginTop: 48 }}>Call history</h2>
          {reversedCalls.map((call) => {
            const isOpen = Boolean(openTranscripts[call.callSid]);
            return (
              <div className="card" style={{ marginTop: 16 }} key={call.callSid}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <StatusBadge status={call.outcome} />
                  <span className="muted" style={{ fontSize: '0.85rem' }}>
                    {String(call.callSid || '').slice(0, 20)}… · {call.callDurationSeconds || 0}s
                  </span>
                </div>

                {call.summary && <p style={{ marginTop: 12 }}>{call.summary}</p>}

                {call.transcriptText && (
                  <div style={{ marginTop: 12 }}>
                    <button
                      type="button"
                      className="btn ghost"
                      style={{ padding: '6px 14px', fontSize: '0.85rem' }}
                      onClick={() =>
                        setOpenTranscripts((prev) => ({
                          ...prev,
                          [call.callSid]: !prev[call.callSid],
                        }))
                      }
                    >
                      {isOpen ? 'Hide transcript' : 'View transcript'}
                    </button>
                    {isOpen && (
                      <pre
                        style={{
                          marginTop: 10,
                          whiteSpace: 'pre-wrap',
                          fontSize: '0.82rem',
                          background: '#f5f5f7',
                          padding: 12,
                          borderRadius: 8,
                          overflowX: 'auto',
                        }}
                      >
                        {call.transcriptText}
                      </pre>
                    )}
                  </div>
                )}

                <p className="muted" style={{ fontSize: '0.8rem', marginTop: 8 }}>
                  Recorded: {String(call.recordedAt || '').slice(0, 19).replace('T', ' ')}
                </p>
              </div>
            );
          })}
        </>
      )}

      <details style={{ marginTop: 40 }}>
        <summary className="muted" style={{ cursor: 'pointer' }}>
          Booking details
        </summary>
        <div className="card" style={{ marginTop: 12 }}>
          <p className="muted">
            <strong>Provider:</strong> {booking.title} ({booking.target_type})
          </p>
          <p className="muted">
            <strong>Phone:</strong> {booking.phone}
          </p>
          <p className="muted">
            <strong>Max date:</strong> {String(booking.max_date || '').slice(0, 10)}
          </p>
          <p className="muted">
            <strong>Duration:</strong> {booking.required_duration_min} minutes
          </p>
          {booking.special_instructions && (
            <p className="muted">
              <strong>Instructions:</strong> {booking.special_instructions}
            </p>
          )}
          <p className="muted">
            <strong>Status:</strong> {booking.status}
          </p>
        </div>
      </details>
    </>
  );
}

export default BookingResults;

