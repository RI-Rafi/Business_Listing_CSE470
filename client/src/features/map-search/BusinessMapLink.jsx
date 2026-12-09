import { Link } from 'react-router-dom';

export default function BusinessMapLink({ business }) {
  if (business.latitude != null && business.longitude != null) {
    return <Link className="map-link" to={'/map?business=' + business.id}>See on map</Link>;
  }
  if (!business.address?.trim()) return null;
  const query = [business.address, business.city, 'Bangladesh'].filter(Boolean).join(', ');
  return <a className="map-link" href={'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query)}>See on map</a>;
}
