import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/client.js';
import FlashMessages from '../components/FlashMessages.jsx';

export function Providers() {
  const [providers, setProviders] = useState([]);
  const [flashes, setFlashes] = useState([]);
  const [form, setForm] = useState({
    provider_type: 'Doctor',
    business_name: '',
    phone: '',
    address: '',
    notes: '',
  });

  const load = async () => {
    try {
      const list = await api.getProviders();
      setProviders(list);
    } catch (err) {
      setFlashes([{ category: 'error', text: err.message }]);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await api.addProvider(form);
      setFlashes([
        { category: 'success', text: `✓ Provider '${form.business_name}' saved successfully!` },
      ]);
      setForm({ provider_type: 'Doctor', business_name: '', phone: '', address: '', notes: '' });
      load();
    } catch (err) {
      setFlashes([{ category: 'error', text: err.message }]);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this provider?')) return;
    try {
      await api.deleteProvider(id);
      setFlashes([{ category: 'success', text: 'Provider deleted.' }]);
      load();
    } catch (err) {
      setFlashes([{ category: 'error', text: err.message }]);
    }
  };

  return (
    <>
      <FlashMessages messages={flashes} />

      <p className="eyebrow">Providers</p>
      <h1>My providers</h1>

      <div className="grid" style={{ marginTop: 26 }}>
        {providers.map((provider) => (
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
              Book appointment
            </Link>
            <div className="btn-row">
              <button
                type="button"
                className="btn ghost"
                onClick={() => handleDelete(provider.id)}
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="card" style={{ marginTop: 40 }}>
        <h2>Add a service provider</h2>
        <form onSubmit={handleSubmit}>
          <label htmlFor="t">Provider type</label>
          <select
            id="t"
            value={form.provider_type}
            onChange={(e) => setForm({ ...form, provider_type: e.target.value })}
            required
          >
            <option>Doctor</option>
            <option>Hospital</option>
            <option>Salon</option>
            <option>Barber</option>
            <option>Mechanic</option>
            <option>Dentist</option>
            <option>Other</option>
          </select>

          <label htmlFor="bn">Provider / business name</label>
          <input
            id="bn"
            value={form.business_name}
            onChange={(e) => setForm({ ...form, business_name: e.target.value })}
            placeholder="Downtown Barber"
            required
          />

          <label htmlFor="bp">Phone number</label>
          <input
            id="bp"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            placeholder="+91 XXXXX XXXXX"
            required
          />

          <label htmlFor="ba">Address (optional)</label>
          <input
            id="ba"
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
            placeholder="12 Market Street"
          />

          <label htmlFor="bnote">Anything the AI should know about this provider?</label>
          <textarea
            id="bnote"
            rows="3"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="Ask for Ravi, closed on Mondays."
          />

          <button className="btn" type="submit">
            Save provider
          </button>
        </form>
      </div>
    </>
  );
}

export default Providers;

