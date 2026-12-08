'use client';

import { useState, type FormEvent } from 'react';
import { useOrganizationId } from '@/hooks/use-organization';
import { canManageProjects } from '@/lib/project-access';
import { chineseMissions, overseasMissionsDirectory } from '@/lib/chinese-missions';

const countries = [...new Set(chineseMissions.map(mission => mission.country))].sort();
const inputClass = 'block w-full rounded-lg border bg-background px-3 py-2 text-sm';
const dateLabel = (value: string) => new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
}).format(new Date(value + 'T00:00:00Z'));
const localDate = () => {
  const today = new Date();
  return [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
};

async function loadImage(file: File) {
  if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 8 * 1024 * 1024) {
    throw new Error('Use a PNG or JPG image under 8 MB.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not read the uploaded image.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height };
  } finally {
    bitmap.close();
  }
}

export default function InvitationLettersPage() {
  const { organization, isReady } = useOrganizationId();
  const [country, setCountry] = useState('');
  const [missionCity, setMissionCity] = useState('');
  const [start, setStart] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  if (!isReady) return <p>Loading.</p>;
  if (!canManageProjects(organization?.role)) return <p>Invitation letters are available to organization owners and administrators.</p>;

  const missions = chineseMissions.filter(mission => mission.country === country);
  const mission = missions.find(item => item.city === missionCity);
  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const get = (key: string) => String(data.get(key) ?? '').trim();
    const end = get('end');
    setError('');
    setNotice('');
    if (!start || !end || end < start) return setError('Enter a valid visit date range.');
    const name = get('name');
    const passport = get('passport').toUpperCase();
    const recipient = mission ? 'Chinese ' + mission.type + ' in ' + mission.city : get('recipient');
    const location = mission ? mission.city + ', ' + mission.country : get('location');
    if (!name || !passport || !recipient || !location || !get('purpose')) return setError('Complete the visitor, mission, and visit details.');
    setBusy(true);
    try {
      const { jsPDF } = await import('jspdf');
      const pdf = new jsPDF({ format: 'a4', unit: 'mm' });
      const seal = data.get('seal');
      const photo = data.get('photo');
      const [sealImage, personImage] = await Promise.all([
        seal instanceof File && seal.size ? loadImage(seal) : undefined,
        photo instanceof File && photo.size ? loadImage(photo) : undefined,
      ]);
      const left = 23;
      const width = 164;
      let y = 28;
      const put = (value: string, size = 11, bold = false) => {
        pdf.setFont('helvetica', bold ? 'bold' : 'normal');
        pdf.setFontSize(size);
        const lines: string[] = pdf.splitTextToSize(value, width);
        for (const line of lines) {
          if (y > 272) { pdf.addPage(); y = 25; }
          pdf.text(line, left, y);
          y += size * 0.45;
        }
      };
      const place = (asset: Awaited<ReturnType<typeof loadImage>>, maxWidth: number, maxHeight: number) => {
        const factor = Math.min(maxWidth / asset.width, maxHeight / asset.height);
        const height = asset.height * factor;
        if (y + height > 274) { pdf.addPage(); y = 25; }
        pdf.addImage(asset.data, 'PNG', left, y, asset.width * factor, height);
        y += height + 5;
      };
      put('Seven Color Trading Co Ltd', 13, true);
      put('info@sevencolortrading.com | www.sevencolortrading.com', 9);
      y += 4;
      pdf.setDrawColor(150, 155, 162);
      pdf.line(left, y, left + width, y);
      y += 12;
      put('Business Invitation Letter', 20, true);
      y += 4;
      put('Date: ' + dateLabel(get('issued')));
      y += 5;
      put('To: ' + recipient, 11, true);
      put(location);
      y += 7;
      put('Dear Sir or Madam,');
      y += 4;
      put('Seven Color Trading Co Ltd invites ' + name + ' to visit our office in China from ' + dateLabel(start) + ' to ' + dateLabel(end) + ' for the business purpose described below.');
      y += 5;
      put('Invited person: ' + name);
      put('Passport number: ' + passport);
      if (get('nationality')) put('Nationality: ' + get('nationality'));
      put('Purpose of visit: ' + get('purpose'));
      if (get('accommodation')) put('Accommodation: ' + get('accommodation'));
      if (personImage) { y += 5; place(personImage, 32, 42); }
      y += 7;
      put('Please contact us if you require further information regarding this invitation.');
      y += 6;
      put('Yours faithfully,');
      put(get('signatory') || 'Authorized representative', 11, true);
      put('Seven Color Trading Co Ltd');
      if (sealImage) { y += 3; place(sealImage, 50, 32); }
      pdf.save('china-business-invitation.pdf');
      setNotice('Invitation PDF generated.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not generate the invitation PDF.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="mx-auto max-w-3xl space-y-4">
    <h1 className="text-2xl font-semibold">Invitation letters</h1>
    <p className="text-sm text-muted-foreground">Generate a business invitation for a customer visiting China. Passport details and uploaded images stay in this browser while you prepare the PDF.</p>
    <form onSubmit={generate} className="grid gap-4 rounded-xl border bg-card p-4 sm:grid-cols-2">
      <label className="text-sm">Customer name as shown on passport<input name="name" className={inputClass} required maxLength={160}/></label>
      <label className="text-sm">Passport number<input name="passport" className={inputClass} required maxLength={32} autoComplete="off" spellCheck={false}/></label>
      <label className="text-sm">Nationality<input name="nationality" className={inputClass} maxLength={80}/></label>
      <label className="text-sm">Letter date<input type="date" name="issued" className={inputClass} required defaultValue={localDate()}/></label>
      <label className="text-sm">Visit starts<input type="date" name="start" className={inputClass} required value={start} onChange={event => setStart(event.target.value)}/></label>
      <label className="text-sm">Visit ends<input type="date" name="end" className={inputClass} required min={start || undefined}/></label>
      <label className="text-sm">Country or territory of the Chinese mission<select className={inputClass} required value={country} onChange={event => { setCountry(event.target.value); setMissionCity(''); }}>
        <option value="">Select country or territory</option>
        {countries.map(item => <option key={item}>{item}</option>)}
        <option value="manual">Other country or territory</option>
      </select></label>
      <label className="text-sm">Chinese embassy or consulate<select className={inputClass} required disabled={!country} value={missionCity} onChange={event => setMissionCity(event.target.value)}>
        <option value="">Select the office</option>
        {missions.map(item => <option key={item.city} value={item.city}>{item.city} — {item.type}</option>)}
        <option value="manual">Enter mission manually</option>
      </select></label>
      {missionCity === 'manual' && <>
        <label className="text-sm">Official mission name<input className={inputClass} name="recipient" required maxLength={140}/></label>
        <label className="text-sm">Mission city and country<input className={inputClass} name="location" required maxLength={140}/></label>
      </>}
      <a className="text-sm underline sm:col-span-2" href={mission?.url ?? overseasMissionsDirectory} target="_blank" rel="noreferrer">Check the official Chinese mission directory</a>
      <label className="text-sm sm:col-span-2">Purpose of visit<textarea name="purpose" className={inputClass} required maxLength={600} rows={3} defaultValue="Office visit, business meetings, and discussions with our sourcing team."/></label>
      <label className="text-sm sm:col-span-2">Accommodation arrangements (optional)<input name="accommodation" className={inputClass} maxLength={250}/></label>
      <label className="text-sm sm:col-span-2">Authorized signatory (optional)<input name="signatory" className={inputClass} maxLength={120}/></label>
      <label className="text-sm">Company seal or signature (optional)<input type="file" name="seal" accept="image/png,image/jpeg" className={inputClass}/></label>
      <label className="text-sm">Customer photo (optional)<input type="file" name="photo" accept="image/png,image/jpeg" className={inputClass}/></label>
      <div className="space-y-2 sm:col-span-2">
        <button className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50" disabled={busy}>{busy ? 'Generating…' : 'Generate PDF'}</button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {notice && <p role="status" className="text-sm">{notice}</p>}
      </div>
    </form>
  </section>;
}
