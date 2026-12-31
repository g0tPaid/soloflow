'use client';

import { useState, type FormEvent } from 'react';
import '@fontsource/noto-sans-sc/400.css';
import { module2LegalIdentity, sourcingCompanyUscc } from '@flowbooks/shared';
import { useOrganizationId } from '@/hooks/use-organization';
import { canManageProjects } from '@/lib/project-access';
import { getInvitationSeal } from '@/lib/invitation-seal';
import { chineseMissions, overseasMissionsDirectory } from '@/lib/chinese-missions';

const countries = [...new Set(chineseMissions.map(mission => mission.country))].sort();
const inputClass = 'block w-full rounded-lg border bg-background px-3 py-2 text-sm';
const companyName = 'Seven Color Trading Co Ltd';
const officeAddress = '福建省厦门市湖里区昌宾路79号路边店面安杰七彩';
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

async function loadLetterhead() {
  const chineseName = module2LegalIdentity.chineseName;
  const [response] = await Promise.all([
    fetch('/icons/invitation-letter-logo.jpg'),
    document.fonts.load('40px "Noto Sans SC"', chineseName + officeAddress),
  ]);
  if (!response.ok) throw new Error('Could not load the Sourcing Center logo.');
  const bitmap = await createImageBitmap(await response.blob());
  const logo = document.createElement('canvas');
  logo.width = logo.height = 600;
  const image = logo.getContext('2d', { willReadFrequently: true });
  try {
    if (!image) throw new Error('Could not prepare the letterhead.');
    // Crop the outer margin of the supplied square logo before removing its white matte.
    const inset = bitmap.width * 0.12;
    image.drawImage(bitmap, inset, inset, bitmap.width - 2 * inset, bitmap.height - 2 * inset, 0, 0, 600, 600);
    const pixels = image.getImageData(0, 0, 600, 600);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const lightestBackgroundComponent = Math.min(pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]);
      if (lightestBackgroundComponent >= 247) pixels.data[i + 3] = 0;
    }
    image.putImageData(pixels, 0, 0);
  } finally {
    bitmap.close();
  }
  return { logo: logo.toDataURL('image/png'), name: drawChinese(chineseName), address: drawChinese(officeAddress) };
}

/** The PDF's built-in Helvetica cannot render Chinese, so draw the text as an image at print resolution. */
function drawChinese(text: string) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare the Chinese letterhead text.');
  const font = '80px "Noto Sans SC", sans-serif';
  context.font = font;
  canvas.width = Math.ceil(context.measureText(text).width) + 12;
  canvas.height = 112;
  // Resizing the canvas resets its settings.
  context.font = font;
  context.fillStyle = '#343b45';
  context.fillText(text, 6, 86);
  return { data: canvas.toDataURL('image/png'), ratio: canvas.width / canvas.height };
}

export default function InvitationLettersPage() {
  const { organization, isReady } = useOrganizationId();
  const [country, setCountry] = useState('');
  const [missionCity, setMissionCity] = useState('');
  const [start, setStart] = useState('');
  const [withSeal, setWithSeal] = useState(true);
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
      const pdf = new jsPDF({ format: 'a4', unit: 'mm', compress: true });
      const photo = data.get('photo');
      const [sealImage, personImage, letterhead] = await Promise.all([
        withSeal ? getInvitationSeal(organization?.id ?? '', data.get('seal')).then(loadImage) : undefined,
        photo instanceof File && photo.size ? loadImage(photo) : undefined,
        loadLetterhead(),
      ]);
      const left = 23;
      const width = 164;
      let y = 57;
      const nextPage = () => {
        pdf.addPage();
        y = 26;
      };
      const put = (value: string, size = 11, bold = false) => {
        pdf.setFont('helvetica', bold ? 'bold' : 'normal');
        pdf.setFontSize(size);
        pdf.setTextColor(32, 39, 49);
        const lines: string[] = pdf.splitTextToSize(value, width);
        for (const line of lines) {
          if (y > 265) nextPage();
          pdf.text(line, left, y);
          y += size * 0.45;
        }
      };
      const place = (asset: Awaited<ReturnType<typeof loadImage>>, maxWidth: number, maxHeight: number) => {
        const factor = Math.min(maxWidth / asset.width, maxHeight / asset.height);
        const height = asset.height * factor;
        if (y + height > 266) nextPage();
        pdf.addImage(asset.data, 'PNG', left, y, asset.width * factor, height);
        y += height + 5;
      };
      const companyX = left + 36;
      pdf.addImage(letterhead.logo, 'PNG', left, 13, 29, 29);
      pdf.setTextColor(32, 39, 49);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(14);
      pdf.text(companyName, companyX, 21);
      pdf.addImage(letterhead.name.data, 'PNG', companyX, 23, letterhead.name.ratio * 5.6, 5.6);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      pdf.text('Unified Social Credit Code: ' + sourcingCompanyUscc, companyX, 33.5);
      pdf.addImage(letterhead.address.data, 'PNG', companyX, 36, letterhead.address.ratio * 4.6, 4.6);
      pdf.setDrawColor(216, 27, 41);
      pdf.setLineWidth(0.65);
      pdf.line(left, 45, left + width, 45);
      put('Business Invitation Letter', 20, true);
      y += 4;
      put('Date: ' + dateLabel(get('issued')));
      y += 5;
      put('To: ' + recipient, 11, true);
      put(location);
      y += 7;
      put('Dear Sir or Madam,');
      y += 4;
      put(companyName + ' invites ' + name + ' to visit our office in China from ' + dateLabel(start) + ' to ' + dateLabel(end) + ' for the business purpose described below.');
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
      if (sealImage && y > 200) nextPage();
      put('Yours faithfully,');
      put(get('signatory') || 'Authorized representative', 11, true);
      put(companyName);
      if (sealImage) { y += 3; place(sealImage, 108, 40); }
      const pages = pdf.getNumberOfPages();
      for (let page = 1; page <= pages; page++) {
        pdf.setPage(page);
        pdf.setDrawColor(216, 220, 226);
        pdf.setLineWidth(0.25);
        pdf.line(left, 275, left + width, 275);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9);
        pdf.setTextColor(80, 88, 100);
        const contactLine = [module2LegalIdentity.email, module2LegalIdentity.website, '+86 180 5926 2730'].join('  |  ');
        pdf.text(contactLine, left, 281);
        if (pages > 1) pdf.text(page + ' / ' + pages, left + width, 281, { align: 'right' });
      }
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
      <label className="text-sm">Customer photo (optional)<input type="file" name="photo" accept="image/png,image/jpeg" className={inputClass}/></label>
      <div className="space-y-2 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={withSeal} onChange={event => setWithSeal(event.target.checked)}/>Add company seal and signature</label>
        {withSeal && <label className="block">Use a different seal (optional)<input type="file" name="seal" accept="image/png,image/jpeg" className={inputClass}/></label>}
      </div>
      <div className="space-y-2 sm:col-span-2">
        <button className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50" disabled={busy}>{busy ? 'Generating…' : 'Generate PDF'}</button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {notice && <p role="status" className="text-sm">{notice}</p>}
      </div>
    </form>
  </section>;
}
