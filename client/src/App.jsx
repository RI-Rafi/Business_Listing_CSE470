import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { apiRequest } from './api/http.js';
import { ChatProvider } from './context/ChatContext.jsx';
import { CartLink, CartProvider } from './features/payments/Cart.jsx';
import FeatureRequestsTab from './features/feature-requests/FeatureRequestsTab.jsx';
import { VerificationTab } from './features/verification/VerificationStatus.jsx';

const HomePage = lazy(() => import('./features/home/pages/HomePage.jsx'));
const AuthPage = lazy(() => import('./features/auth/pages/AuthPage.jsx'));
const loadListings = () => import('./features/listings/pages/ListingsPage.jsx');
const ListingsPage = lazy(loadListings);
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
const ServiceHistoryPage = lazy(() => import('./features/services/pages/ServiceHistoryPage.jsx'));
const SalaryHistoryPage = lazy(() => import('./features/services/pages/SalaryHistoryPage.jsx'));
const MyServicesPage = lazy(() => import('./features/services/pages/MyServicesPage.jsx'));
const FeatureRequestsPage = lazy(() => import('./features/feature-requests/FeatureRequestsPage.jsx'));
const VerificationPage = lazy(() => import('./features/verification/VerificationPage.jsx'));
const VerificationQueue = lazy(() => import('./features/verification/VerificationQueue.jsx'));
const AssistantPage = lazy(() => import('./features/assistant/pages/AssistantPage.jsx'));
const RemindersPage = lazy(() => import('./features/reminders/pages/RemindersPage.jsx'));
const OwnerDashboardPage = lazy(() => import('./features/dashboard/pages/OwnerDashboardPage.jsx'));
const CheckoutPage = lazy(() => import('./features/payments/CheckoutPage.jsx'));
const CartPage = lazy(() => import('./features/payments/CartPage.jsx'));
const PaymentHistory = lazy(() => import('./features/payments/PaymentHistory.jsx'));
const PaymentDetail = lazy(() => import('./features/payments/PaymentDetail.jsx'));

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  }, [pathname, hash]);
  return null;
}

function Layout({ user, onSignOut, featureRevision, refreshFeatures, children }) {
  const [expanded, setExpanded] = useState(false);
  const menu = useRef(null);
  const toggle = useRef(null);
  const location = useLocation();
  useEffect(() => setExpanded(false), [location]);
  useEffect(() => {
    if (!expanded) return;
    function dismiss(event) {
      if (!menu.current?.contains(event.target) && !toggle.current?.contains(event.target)) setExpanded(false);
    }
    function escape(event) {
      if (event.key === 'Escape') {
        setExpanded(false);
        toggle.current?.focus();
      }
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [expanded]);
  return (
    <div className="app-shell">
      <header className="site-header">
        <Link className="brand" to={user ? '/businesses' : '/'} aria-label="Local Listing home">
          <img src="/local-listing-logo.png" alt="" />
          <span>Local Listing</span>
        </Link>
        <nav aria-label="Main navigation">
          <button type="button" className="nav-toggle" ref={toggle} aria-label="Menu"
            aria-controls="nav-pages" aria-expanded={expanded} onClick={() => setExpanded(open => !open)}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d={expanded ? 'M5 5L19 19M19 5L5 19' : 'M3 5H21M3 12H21M3 19H21'} />
            </svg>
          </button>
          <div className="nav-pages" id="nav-pages" ref={menu}>
            <Link to={user ? '/businesses' : '/#businesses'}>Businesses</Link>
            <Link to="/trending">Trending</Link>
            <Link to="/assistant">Assistant</Link>
            <Link to="/map">Map</Link>
            <Link to={user ? '/services' : '/#services'}>Services</Link>
            {user && <>
              <Link to="/bookmarks">Bookmarks</Link>
              <Link to="/deals">Deals</Link>
              <Link to="/reminders">Reminders</Link>
              <Link to="/payments">Orders</Link>
              <button className="nav-signout" onClick={onSignOut}>Sign out</button>
            </>}
          </div>
          {user ? (
            <>
              {user.isMainAdmin && <FeatureRequestsTab revision={featureRevision} />}
              {user.isMainAdmin && <VerificationTab />}
              <CartLink />
              <Link className="button button-small" to="/listings">Profile</Link>
              <Suspense fallback={null}><NotificationBell user={user} onFeatureChange={user.isMainAdmin ? refreshFeatures : null} /></Suspense>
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
  return user ? <ListingsPage key={directory ? 'directory' : 'profile'} user={user} directory={directory} /> : <Navigate to="/login" replace state={{ from: directory ? '/businesses' : '/listings' }} />;
}

function ProtectedFeature({ user, loading, children, from }) {
  if (loading) return <section className="page-section"><p>Loading your account…</p></section>;
  return user ? children : <Navigate to="/login" replace state={{ from }} />;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(localStorage.getItem('local-listing-token')));
  const [sessionError, setSessionError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const navigate = useNavigate();
  const appLocation = useLocation();
  const protectedPage = page => (
    <ProtectedFeature user={user} loading={loading} from={appLocation.pathname + appLocation.search}>
      {page}
    </ProtectedFeature>
  );
  const [featureRevision, setFeatureRevision] = useState(0);
  const refreshFeatures = useCallback(() => setFeatureRevision(value => value + 1), []);

  useEffect(() => {
    const token = localStorage.getItem('local-listing-token');
    if (!token) return;
    if (['/businesses', '/listings'].includes(window.location.pathname)) loadListings().catch(() => {});
    let active = true;
    apiRequest('/auth/me')
      .then(({ user: currentUser }) => {
        if (active && token === localStorage.getItem('local-listing-token')) setUser(currentUser);
      })
      .catch(error => {
        if (!active || token !== localStorage.getItem('local-listing-token')) return;
        if ([401, 403].includes(error.status)) localStorage.removeItem('local-listing-token');
        else setSessionError(true);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]);

  function signOut() {
    setSessionError(false);
    localStorage.removeItem('local-listing-token');
    setUser(null);
    navigate('/');
  }

  function authenticated(nextUser) {
    setSessionError(false);
    setUser(nextUser);
    const from = appLocation.state?.from;
    navigate(typeof from === 'string' && from.startsWith('/') ? from : '/businesses', { replace: true });
  }

  return (
    <ChatProvider user={user}>
      <CartProvider key={user?.id} user={user}>
      <Layout user={user} onSignOut={signOut} featureRevision={featureRevision} refreshFeatures={refreshFeatures}>
        <ScrollToTop />
        {sessionError ? <section className="session-error" role="alert">
          Couldn’t load your account.
          <button className="category-tab" onClick={() => { setLoading(true); setSessionError(false); setAttempt(n => n + 1); }}>Retry</button>
          <button className="nav-signout" onClick={signOut}>Sign out</button>
        </section> :
        <Suspense fallback={<section className="page-section"><p>Loading page…</p></section>}><Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<AuthPage key="login" onAuthenticated={authenticated} />} />
          <Route path="/register" element={<AuthPage key="register" onAuthenticated={authenticated} register />} />
          <Route path="/listings" element={<ProtectedListings user={user} loading={loading} />} />
          <Route path="/services/history" element={protectedPage(<ServiceHistoryPage key="mine" />)} />
          <Route path="/services/salary-history" element={protectedPage(<SalaryHistoryPage key={user?.id} />)} />
          <Route path="/businesses/:businessId/employees" element={protectedPage(<ServiceHistoryPage key={appLocation.pathname} />)} />
          <Route path="/experience/:id" element={<ServiceHistoryPage key={appLocation.pathname} />} />
          <Route path="/services" element={<ProtectedFeature user={user} loading={loading} from="/services"><MyServicesPage /></ProtectedFeature>} />
          <Route path="/businesses" element={<ProtectedListings user={user} loading={loading} directory />} />
          <Route path="/businesses/:businessId" element={<BusinessDetailPage user={user} />} />
          <Route path="/verification" element={
            <ProtectedFeature user={user} loading={loading} from="/verification">
              {user?.isMainAdmin ? <VerificationQueue /> : <Navigate to="/businesses" replace />}
            </ProtectedFeature>
          } />
          <Route path="/verification/:businessId" element={
            <ProtectedFeature user={user} loading={loading} from={appLocation.pathname}>
              <VerificationPage key={appLocation.pathname} user={user} />
            </ProtectedFeature>
          } />
          <Route path="/feature-requests" element={
            <ProtectedFeature user={user} loading={loading} from="/feature-requests">
              {user?.isMainAdmin
                ? <FeatureRequestsPage revision={featureRevision} refresh={refreshFeatures} />
                : <Navigate to="/businesses" replace />}
            </ProtectedFeature>
          } />
          <Route path="/requests/:id" element={<ProtectedFeature user={user} loading={loading} from={appLocation.pathname}><RequestReviewPage /></ProtectedFeature>} />
          <Route path="/businesses/:businessId/website" element={<ShopWebsitePage />} />
          <Route path="/trending" element={<TrendingPage />} />
          <Route path="/assistant" element={<AssistantPage user={user} />} />
          <Route path="/reminders" element={<ProtectedFeature user={user} loading={loading} from="/reminders"><RemindersPage /></ProtectedFeature>} />
          <Route path="/cart" element={protectedPage(<CartPage />)} />
          <Route path="/cart/:businessId/checkout" element={protectedPage(<CheckoutPage key={appLocation.pathname} user={user} />)} />
          <Route path="/checkout/:productId" element={<Navigate to="/cart" replace />} />
          <Route path="/payments" element={protectedPage(<PaymentHistory key={appLocation.search} user={user} />)} />
          <Route path="/admin/transactions" element={protectedPage(user?.role === 'admin' ? <PaymentHistory key="admin" user={user} admin /> : <Navigate to="/payments" replace />)} />
          <Route path="/payments/:id/invoice" element={protectedPage(<PaymentDetail key={appLocation.pathname} />)} />
          <Route path="/payment/:result" element={protectedPage(<PaymentDetail key={appLocation.search} />)} />

          {/* SAF-1: Map Search */}
          <Route path="/map" element={<MapPage />} />

          {/* MAL-1: Bookmarks and Deals */}
          <Route path="/bookmarks" element={<ProtectedFeature user={user} loading={loading} from="/bookmarks"><BookmarksPage /></ProtectedFeature>} />
          <Route path="/deals" element={<DealsPage />} />
          <Route path="/owner/deals" element={<ProtectedFeature user={user} loading={loading} from="/owner/deals"><OwnerDealsPage /></ProtectedFeature>} />
          <Route path="/owner/dashboard" element={<ProtectedFeature user={user} loading={loading} from="/owner/dashboard"><OwnerDashboardPage /></ProtectedFeature>} />

          {/* MAL-4: Notification Trash */}
          <Route path="/notifications/trash" element={<ProtectedFeature user={user} loading={loading} from="/notifications/trash"><TrashPage /></ProtectedFeature>} />

          <Route path="*" element={<NotFoundPage />} />
        </Routes></Suspense>}
      </Layout>
      </CartProvider>
    </ChatProvider>
  );
}
