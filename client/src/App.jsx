import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Layout from './Layout.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Providers from './pages/Providers.jsx';
import NewBookingForm from './pages/NewBookingForm.jsx';
import CallPage from './pages/CallPage.jsx';
import BookingResults from './pages/BookingResults.jsx';

export function App() {
  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/providers" element={<Providers />} />
          <Route path="/bookings/new" element={<NewBookingForm />} />
          <Route path="/bookings/:id/call" element={<CallPage />} />
          <Route path="/bookings/:id" element={<BookingResults />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}

export default App;

