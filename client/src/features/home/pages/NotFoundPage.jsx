import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <section className="page-section">
      <p className="eyebrow">404</p>
      <h1>That page does not exist.</h1>
      <Link className="text-link" to="/">Return home →</Link>
    </section>
  );
}

