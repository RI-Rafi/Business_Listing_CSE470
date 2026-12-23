import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import SalaryPayments from './SalaryPayments.jsx';
import '../work.css';

export function elapsed(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  const s = seconds % 60;
  return [h && h + 'h', m && m + 'm', s && s + 's'].filter(Boolean).join(' ') || '0m';
}

export const taka = amount => '৳' + Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const dayLabel = date => new Date(date).toLocaleDateString('en-GB', { dateStyle: 'medium', timeZone: 'Asia/Dhaka' });
export const timeLabel = date => new Date(date).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour12: true });
export const monthLabel = key => new Date(key + '-01').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });
const tasks = { store: 'At the store', selling: 'Selling products' };

export default function WorkMonths({ person, owner = false, onSaved }) {
  const location = useLocation();
  const [selected, setSelected] = useState('');
  const anchor = owner ? 'salary' : 'salary-' + person.business_id;
  function chooseMonth(key) {
    setSelected(key);
    if (owner) requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView({ block: 'nearest' }));
  }
  useEffect(() => {
    if (location.hash !== '#' + anchor) return;
    setSelected(new URLSearchParams(location.search).get('month'));
    const frame = requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView());
    return () => cancelAnimationFrame(frame);
  }, [location, anchor]);
  const month = person.months.find(m => m.key === selected) || person.months[0];
  return <div className="work-log">
    <div className="work-months" role="group" aria-label="Choose month">
      {person.months.map((item, index) =>
        <button key={item.key} type="button" aria-pressed={month === item} onClick={() => chooseMonth(item.key)}>
          <small>{index ? index === 1 ? 'Previous month' : 'Earlier' : 'This month'}</small>
          <strong>{monthLabel(item.key)}</strong>
          {owner && <b>{taka(item.pay / 100)}</b>}
          {owner && item.completedPay > 0 && <span>{item.salary.due
            ? taka(item.salary.due / 100) + ' due' : 'Paid in full'}</span>}
          <span>{item.days.length} {item.days.length === 1 ? 'day' : 'days'} · {elapsed(item.seconds)}</span>
        </button>
      )}
    </div>
    <div id={anchor} className="salary-anchor">
      <SalaryPayments key={month.key} month={month} period={monthLabel(month.key)}
        person={person} onSaved={onSaved} />
    </div>
    <h3>{monthLabel(month.key)} · Daily record</h3>
    {!month.days.length && <p>No work recorded this month.</p>}
    {month.days.map(day => <details className="work-day" key={day.date}>
      <summary><span>{dayLabel(day.date)}</span> · {elapsed(day.seconds)}
        {owner && <strong>{taka(day.pay / 100)}</strong>}
      </summary>
      {day.entries.map((entry, i) => <div className="work-entry" key={i}>
        <div>
          <strong>{tasks[entry.kind] || entry.role || person.role}</strong>
          {entry.active && <span className="work-badge">In progress</span>}
          {entry.customer && <div>{entry.customer}</div>}
          {entry.acceptedAt && <small>Booking accepted {dayLabel(entry.acceptedAt)} · {timeLabel(entry.acceptedAt)}</small>}
          <small>{timeLabel(entry.start)} – {entry.active ? 'ongoing' : timeLabel(entry.end)}</small>
        </div>
        <div><strong>{elapsed(entry.seconds)}</strong>
          {owner && <small>{taka(entry.rate)} / hour</small>}
        </div>
      </div>)}
    </details>)}
    <small>Times in Dhaka · {owner ? 'Daily pay uses the rate recorded for each work period.' : 'Only you and the shop owner can view these times.'}</small>
  </div>;
}
