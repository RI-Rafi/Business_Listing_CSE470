import { useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { apiRequest } from './api/http.js';
import HomePage from './features/home/pages/HomePage.jsx';
import AuthPage from './features/auth/pages/AuthPage.jsx';
import ListingsPage from './features/listings/pages/ListingsPage.jsx';
import NotFoundPage from './features/home/pages/NotFoundPage.jsx';
import BusinessDetailPage from './features/listings/pages/BusinessDetailPage.jsx';
import ShopWebsitePage from './features/listings/pages/ShopWebsitePage.jsx';
import MapPage from './features/map-search/pages/MapPage.jsx';
import TrendingPage from './features/trending/pages/TrendingPage.jsx';
import TrendingFloatingButton from './components/TrendingFloatingButton.jsx';
import BookmarksPage from './features/bookmarks/pages/BookmarksPage.jsx';
import DealsPage from './features/deals/pages/DealsPage.jsx';
import OwnerDealsPage from './features/deals/pages/OwnerDealsPage.jsx';
import TrashPage from './features/notifications/pages/TrashPage.jsx';
import NotificationBell from './features/notifications/components/NotificationBell.jsx';
import MyServicesPage from './features/services/pages/MyServicesPage.jsx';

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) {
      window.scrollTo(0, 0);
    }
  }, [pathname, hash]);
  return null;
}

function Layout({ user, onSignOut, children }) {
  return (
    <div className="app-shell">
      <header className="site-header">
        <Link className="brand" to={user ? '/businesses' : '/'} aria-label="Local Listing home">
          <img src="/local-listing-logo.png" alt="" />
          <span>Local Listing</span>
        </Link>
        <nav aria-label="Main navigation">
          <Link to={user ? '/businesses' : '/#businesses'}>Businesses</Link>
          <Link to="/trending">Trending</Link>
          <Link to="/map">Map</Link>
          <Link to={user ? '/services' : '/#services'}>Services</Link>
          {user ? (
            <>
              <Link to="/bookmarks">Bookmarks</Link>
              <Link to="/deals">Deals</Link>
              <Link className="button button-small" to="/listings">Profile</Link>
              <NotificationBell user={user} />
              <button className="nav-signout" onClick={onSignOut}>Sign out</button>
            </>
          ) : (
            <Link className="button button-small" to="/login">Sign in</Link>
          )}
        </nav>
      </header>
      <main>{children}</main>
      <TrendingFloatingButton />
    </div>
  );
}

function ProtectedListings({ user, loading, directory = false }) {
  if (loading) return <section className="page-section"><p>Loading your account…</p></section>;
  return user ? <ListingsPage user={user} directory={directory} /> : <Navigate to="/login" replace state={{ from: directory ? '/businesses' : '/listings' }} />;
}

function ProtectedFeature({ user, loading, children, from }) {
  if (loading) return <section className="page-section"><p>Loading your account…</p></section>;
  return user ? children : <Navigate to="/login" replace state={{ from }} />;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(localStorage.getItem('local-listing-token')));
  const navigate = useNavigate();

  useEffect(() => {
    if (!localStorage.getItem('local-listing-token')) return;
    apiRequest('/auth/me')
      .then(({ user: currentUser }) => setUser(currentUser))
      .catch(() => localStorage.removeItem('local-listing-token'))
      .finally(() => setLoading(false));
  }, []);

  function signOut() {
    localStorage.removeItem('local-listing-token');
    setUser(null);
    navigate('/');
  }

  function authenticated(nextUser) {
    setUser(nextUser);
    navigate('/businesses', { replace: true });
  }

  return (
    <Layout user={user} onSignOut={signOut}>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<AuthPage onAuthenticated={authenticated} />} />
        <Route path="/register" element={<AuthPage onAuthenticated={authenticated} register />} />
        <Route path="/listings" element={<ProtectedListings user={user} loading={loading} />} />
        <Route path="/services" element={<ProtectedFeature user={user} loading={loading} from="/services"><MyServicesPage /></ProtectedFeature>} />
        <Route path="/businesses" element={<ProtectedListings user={user} loading={loading} directory />} />
        <Route path="/businesses/:businessId" element={<BusinessDetailPage />} />
        <Route path="/businesses/:businessId/website" element={<ShopWebsitePage />} />
        <Route path="/trending" element={<TrendingPage />} />

        {/* SAF-1: Map Search */}
        <Route path="/map" element={<MapPage />} />

        {/* MAL-1: Bookmarks and Deals */}
        <Route path="/bookmarks" element={<ProtectedFeature user={user} loading={loading} from="/bookmarks"><BookmarksPage /></ProtectedFeature>} />
        <Route path="/deals" element={<DealsPage />} />
        <Route path="/owner/deals" element={<ProtectedFeature user={user} loading={loading} from="/owner/deals"><OwnerDealsPage /></ProtectedFeature>} />

        {/* MAL-4: Notification Trash */}
        <Route path="/notifications/trash" element={<ProtectedFeature user={user} loading={loading} from="/notifications/trash"><TrashPage /></ProtectedFeature>} />

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Layout>
  );
}
