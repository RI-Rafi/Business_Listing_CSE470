export default function HourlyRateInput({ value, onChange, disabled }) {
  const rate = Number(value);
  return <label>Base rate (৳ / hour)
    <input type="number" min="0" step="0.01" max="9999999999.99" required value={value}
      disabled={disabled} onChange={event => onChange(event.target.value)} />
    {value !== '' && rate === 0 && <small>At this rate, new work earns no salary.</small>}
    {rate > 0 && rate < 1 && <small>This is {Math.round(rate * 100)} poisha per hour. Enter 100 for ৳100 per hour.</small>}
  </label>;
}
