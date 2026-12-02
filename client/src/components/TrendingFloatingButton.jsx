import { Link, useLocation } from 'react-router-dom';

export default function TrendingFloatingButton() {
  const { pathname } = useLocation();
  const onTrending = pathname === '/trending';

  function handleClick() {
    if (onTrending) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  return (
    <Link
      to="/trending"
      onClick={handleClick}
      className={`trending-fab${onTrending ? ' is-active' : ''}`}
      aria-label="Open trending virtual shops page"
      aria-current={onTrending ? 'page' : undefined}
      title={onTrending ? 'Back to top of Trending' : 'See trending virtual shops'}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
        <polyline points="16 7 22 7 22 13" />
      </svg>
      <span>{onTrending ? 'Trending · Top' : 'Trending'}</span>
    </Link>
  );
}
