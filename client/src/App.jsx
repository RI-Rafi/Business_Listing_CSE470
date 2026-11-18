import { Link, Route, Routes } from 'react-router-dom';
import HomePage from './features/home/pages/HomePage.jsx';
import NotFoundPage from './features/home/pages/NotFoundPage.jsx';

function Layout({ children }) {
  return (
    <div className="app-shell">
      <header className="site-header">
        <Link className="brand" to="/">LocalLink</Link>
        <nav aria-label="Main navigation">
          <a href="#businesses">Businesses</a>
          <a href="#services">Services</a>
          <Link className="button button-small" to="/login">Sign in</Link>
        </nav>
      </header>
      <main>{children}</main>
    </div>
  );
}

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<PlaceholderPage title="Account sign in" />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Layout>
  );
}

function PlaceholderPage({ title }) {
  return (
    <section className="page-section">
      <p className="eyebrow">Starter route</p>
      <h1>{title}</h1>
      <p>This route is ready for the authentication feature.</p>
    </section>
  );
}

