import { lazy, Suspense, useEffect, useId, useState } from 'react';

const PinMap = lazy(() => import('./BusinessPinMap.jsx'));

function PinDetails({ pin }) {
  const [label, setLabel] = useState('Looking up this location…');
  useEffect(() => {
    const controller = new AbortController();
    const key = import.meta.env.VITE_GEOAPIFY_KEY;
    async function lookup() {
      let place;
      try {
        if (key) {
          const params = new URLSearchParams({ lat: pin.lat, lon: pin.lng, apiKey: key });
          const response = await fetch('https://api.geoapify.com/v1/geocode/reverse?' + params, { signal: controller.signal });
          if (response.ok) place = (await response.json()).features?.[0]?.properties?.formatted;
        }
      } catch {
        // Coordinates can still be saved when the place lookup is unavailable.
      }
      if (!controller.signal.aborted) setLabel(place || 'Place name unavailable');
    }
    lookup();
    return () => controller.abort();
  }, [pin.lat, pin.lng]);
  return <div className="pin-details"><strong role="status">{label}</strong><small>{pin.lat.toFixed(5)}, {pin.lng.toFixed(5)}</small></div>;
}

export default function BusinessLocationPicker({ location: pin, invalid, onChange }) {
  const [open, setOpen] = useState(false);
  const errorId = useId();
  const labelId = useId();

  return (
    <div className="business-location-field field-wide" role="group" aria-labelledby={labelId}>
      <div className="business-location-summary">
        <span className="required-label" id={labelId}>Map location</span>
        {pin ? <PinDetails key={pin.lat + ',' + pin.lng} pin={pin} /> : <small>No pin selected</small>}
      </div>
      <div className="business-location-actions">
        <button type="button" className="category-tab" data-pick-location aria-expanded={open} aria-describedby={invalid ? errorId : undefined} onClick={() => setOpen(!open)}>
          {open ? 'Close map' : pin ? 'Adjust map pin' : 'Pick location on map'}
        </button>
        {pin && <button type="button" className="clear-pin" onClick={() => { onChange(null); setOpen(false); }}>Clear pin</button>}
      </div>
      {invalid && <small className="pin-error field-wide" id={errorId} role="alert">Choose a map location before saving.</small>}
      {open && <div className="business-pin-editor field-wide">
        <Suspense fallback={<p>Loading map…</p>}>
          <PinMap initial={pin} onConfirm={value => { onChange(value); setOpen(false); }} />
        </Suspense>
      </div>}
    </div>
  );
}
