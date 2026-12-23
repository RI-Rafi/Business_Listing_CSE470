import { useState } from 'react';
import { elapsed } from './WorkMonths.jsx';

// The graphic is created locally from the visible summary alone.
async function imageFile({ name, business, role, finishedSeconds, jobs }) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 700;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  gradient.addColorStop(0, '#102e59');
  gradient.addColorStop(1, '#155e77');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#ffffff16';
  ctx.lineWidth = 36;
  for (const radius of [180, 260, 340]) {
    ctx.beginPath();
    ctx.arc(1140, 70, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  function line(text, y, size, color = '#fff', x = 72, max = 1050) {
    ctx.fillStyle = color;
    ctx.font = 'bold ' + size + 'px system-ui';
    ctx.fillText(text, x, y, max);
  }
  line('LOCAL LISTING    /    SERVICE EXPERIENCE', 95, 26, '#8ce5d5');
  line(name, 220, 74);
  line(role, 290, 40, '#b9e3ff');
  line(business, 368, 48);
  ctx.fillStyle = '#ffffff38';
  ctx.fillRect(72, 440, 1056, 2);
  line(elapsed(finishedSeconds), 550, 60, '#fff', 72, 600);
  line('TIME WORKED', 610, 25, '#8ce5d5');
  line(String(jobs), 550, 60, '#fff', 745);
  line('COMPLETED SERVICES', 610, 25, '#8ce5d5', 745);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Image unavailable');
  return new File([blob], 'service-experience.png', { type: 'image/png' });
}

export default function ExperienceCard({ person, shareable = false }) {
  const [notice, setNotice] = useState('');
  async function share(download) {
    setNotice('');
    try {
      const file = await imageFile(person);
      if (!download && navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'My experience at ' + person.business });
        return;
      }
      const link = document.createElement('a');
      link.download = file.name;
      link.href = URL.createObjectURL(file);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      setNotice('PNG saved. You can attach it to a social post.');
    } catch (error) {
      if (error.name !== 'AbortError') setNotice('Sharing is unavailable here. Try downloading the card.');
    }
  }
  return <div>
    <div className="experience-card">
      <small>Local Listing &nbsp; / &nbsp; Service experience</small>
      <h2>{person.name}</h2>
      <p>{person.role}</p>
      <h3>{person.business}</h3>
      <div>
        <span><b>{elapsed(person.finishedSeconds)}</b>Time worked</span>
        <span><b>{person.jobs}</b>Completed services</span>
      </div>
    </div>
    {shareable && <>
      <div className="work-actions">
        <button className="button button-small" onClick={() => share(false)}>Share card</button>
        <button className="category-tab" onClick={() => share(true)}>Download PNG</button>
      </div>
      <small>Only finished work is included. Sharing the image leaves your privacy setting unchanged.</small>
      {notice && <p role="status">{notice}</p>}
    </>}
  </div>;
}
