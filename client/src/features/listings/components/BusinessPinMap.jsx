import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import pinIcon from 'leaflet/dist/images/marker-icon.png';
import pinIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import { addBusinessMapTiles, DHAKA_CENTER } from '../../map-search/business-map.js';

export default function BusinessPinMap({ initial, onConfirm }) {
  const container = useRef(null);
  const startingPin = useRef(initial);
  const mapRef = useRef(null);
  const [devicePoint, setDevicePoint] = useState(null);
  const [locationUnavailable, setLocationUnavailable] = useState(false);
  const [draft, setDraft] = useState(null);
  const [hint, setHint] = useState('Finding your location… You can also tap the map.');

  useEffect(() => {
    const start = startingPin.current;
    const map = L.map(container.current).setView(start || DHAKA_CENTER, start ? 16 : 12);
    mapRef.current = map;
    addBusinessMapTiles(map);
    let active = true;
    let marker;
    let deviceDot;
    let watchId;
    function place(point) {
      if (marker) marker.setLatLng(point);
      else {
        marker = L.marker(point, {
          draggable: true, autoPan: true, title: 'Business location',
          icon: L.icon({ iconUrl: pinIcon, iconRetinaUrl: pinIcon2x, iconSize: [25, 41], iconAnchor: [12, 41] }),
        }).addTo(map);
        marker.on('dragend', () => place(marker.getLatLng()));
      }
      const { lat, lng } = marker.getLatLng().wrap();
      setDraft({ lat, lng });
      setHint('Drag the pin or tap the map to move it.');
    }
    map.on('click', event => place(event.latlng));
    function locationFailed() {
      if (!active) return;
      deviceDot?.remove();
      deviceDot = undefined;
      setDevicePoint(null);
      setLocationUnavailable(true);
      if (marker) return;
      if (start) place(start);
      else setHint('Tap the map to place the pin.');
    }
    if (navigator.geolocation) {
      watchId = navigator.geolocation.watchPosition(({ coords }) => {
        if (!active) return;
        const point = [coords.latitude, coords.longitude];
        if (deviceDot) deviceDot.setLatLng(point);
        else deviceDot = L.circleMarker(point, {
          className: 'device-location-dot', radius: 8, color: '#fff', weight: 3,
          fillColor: '#1769da', fillOpacity: 1, interactive: false,
        }).addTo(map);
        setDevicePoint(point);
        setLocationUnavailable(false);
        if (!marker) {
          // The picker can unmount immediately when the owner confirms the pin.
          map.setView(point, 16, { animate: false });
          place(point);
        }
      }, locationFailed, { timeout: 10000, maximumAge: 60000, enableHighAccuracy: true });
    } else {
      locationFailed();
    }
    return () => {
      active = false;
      if (watchId !== undefined) navigator.geolocation.clearWatch(watchId);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  return (
    <>
      <div ref={container} className="business-pin-map" aria-label="Business location map" />
      {devicePoint && <button type="button" className="category-tab device-location-control"
        onClick={() => mapRef.current?.setView(devicePoint, 16, { animate: false })}>Show my location</button>}
      {locationUnavailable && <small>Your device location is unavailable.</small>}
      <small role="status">{hint}</small>
      <button type="button" className="button button-small" disabled={!draft} onClick={() => onConfirm(draft)}>Use this location</button>
    </>
  );
}
