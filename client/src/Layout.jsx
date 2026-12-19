import { NavLink, Link } from 'react-router-dom';

export function Layout({ children }) {
  return (
    <>
      <header className="site-header">
        <div className="wrap">
          <Link className="brand" to="/">
            BookApt<span>.ai</span>
          </Link>
          <nav className="nav" aria-label="Primary">
            <NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')}>
              Dashboard
            </NavLink>
            <NavLink to="/providers" className={({ isActive }) => (isActive ? 'active' : '')}>
              Providers
            </NavLink>
            <NavLink to="/bookings/new" className={({ isActive }) => (isActive ? 'active' : '')}>
              Book
            </NavLink>
          </nav>
        </div>
      </header>

      <main>
        <section>
          <div className="wrap">{children}</div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="wrap">BookApt.ai — your AI assistant calls, negotiates and books.</div>
      </footer>
    </>
  );
}

export default Layout;

