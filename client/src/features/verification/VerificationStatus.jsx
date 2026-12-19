import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { apiRequest } from '../../api/http.js';
import './verification.css';

export function useVerificationUpdates() {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener('verification-changed', refresh);
    return () => window.removeEventListener('verification-changed', refresh);
  }, []);
  return revision;
}

export function VerificationTab() {
  const revision = useVerificationUpdates();
  const [count, setCount] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    apiRequest('/admin/verifications/count', { signal: controller.signal })
      .then(result => setCount(result.count)).catch(() => {});
    return () => controller.abort();
  }, [revision]);
  return <NavLink to="/verification" className="verification-tab">Verification
    {count > 0 && <span className="feature-count" aria-label={`${count} pending`}>{count}</span>}
  </NavLink>;
}

export default function VerificationStatus({ shop }) {
  const label = shop.is_verified ? 'Verified' : shop.verification_pending ? 'Verifying' : 'Unverified';
  return <span className={`verification-status ${label.toLowerCase()}`}>{label}</span>;
}
