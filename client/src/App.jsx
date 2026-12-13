import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { apiRequest } from './api/http.js';
import { ChatProvider } from './context/ChatContext.jsx';

const HomePage = lazy(() => import('./features/home/pages/HomePage.jsx'));
const AuthPage = lazy(() => import('./features/auth/pages/AuthPage.jsx'));
const ListingsPage = lazy(() => import('./features/listings/pages/ListingsPage.jsx'));
const NotFoundPage = lazy(() => import('./features/home/pages/NotFoundPage.jsx'));
const BusinessDetailPage = lazy(() => import('./features/listings/pages/BusinessDetailPage.jsx'));
const RequestReviewPage = lazy(() => import('./features/listings/pages/RequestReviewPage.jsx'));
const ShopWebsitePage = lazy(() => import('./features/listings/pages/ShopWebsitePage.jsx'));
const MapPage = lazy(() => import('./features/map-search/pages/MapPage.jsx'));
const TrendingPage = lazy(() => import('./features/trending/pages/TrendingPage.jsx'));
const TrendingFloatingButton = lazy(() => import('./components/TrendingFloatingButton.jsx'));
const ShopChatWidget = lazy(() => import('./features/chat/components/ShopChatWidget.jsx'));
const BookmarksPage = lazy(() => import('./features/bookmarks/pages/BookmarksPage.jsx'));
const DealsPage = lazy(() => import('./features/deals/pages/DealsPage.jsx'));
const OwnerDealsPage = lazy(() => import('./features/deals/pages/OwnerDealsPage.jsx'));
const TrashPage = lazy(() => import('./features/notifications/pages/TrashPage.jsx'));
const NotificationBell = lazy(() => import('./features/notifications/components/NotificationBell.jsx'));
const MyServicesPage = lazy(() => import('./features/services/pages/MyServicesPage.jsx'));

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
              <Suspense fallback={null}><NotificationBell user={user} /></Suspense>
              <button className="nav-signout" onClick={onSignOut}>Sign out</button>
            </>
          ) : (
            <Link className="button button-small" to="/login">Sign in</Link>
          )}
        </nav>
      </header>
      <main>{children}</main>
      <Suspense fallback={null}><ShopChatWidget /></Suspense>
      <Suspense fallback={null}><TrendingFloatingButton /></Suspense>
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
  const appLocation = useLocation();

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
    const from = appLocation.state?.from;
    navigate(typeof from === 'string' && from.startsWith('/') ? from : '/businesses', { replace: true });
  }

  return (
    <ChatProvider user={user}>
      <Layout user={user} onSignOut={signOut}>
        <ScrollToTop />
        <Suspense fallback={<section className="page-section"><p>Loading page…</p></section>}><Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<AuthPage onAuthenticated={authenticated} />} />
          <Route path="/register" element={<AuthPage onAuthenticated={authenticated} register />} />
          <Route path="/listings" element={<ProtectedListings user={user} loading={loading} />} />
          <Route path="/services" element={<ProtectedFeature user={user} loading={loading} from="/services"><MyServicesPage /></ProtectedFeature>} />
          <Route path="/businesses" element={<ProtectedListings user={user} loading={loading} directory />} />
          <Route path="/businesses/:businessId" element={<BusinessDetailPage user={user} />} />
          <Route path="/requests/:id" element={<ProtectedFeature user={user} loading={loading} from={appLocation.pathname}><RequestReviewPage /></ProtectedFeature>} />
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
        </Routes></Suspense>
      </Layout>
    </ChatProvider>
  );
}
