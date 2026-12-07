'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ImageUploadField } from '@/components/shared/image-upload-field';
import { updateOrganizationSchema, type UpdateOrganizationInput, parseFxRates, CURRENCIES } from '@flowbooks/shared';
import {
  DEFAULT_INVOICE_ACCENT,
  INVOICE_ACCENT_PRESETS,
  normalizeInvoiceAccent,
  parseBranding,
} from '@/lib/organization-branding';
import type { Organization } from '@/lib/api';
import { cn } from '@/lib/utils';

const textareaClassName = cn(
  'flex min-h-[80px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm',
  'placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
);

const selectClassName = cn(
  'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
);

type Props = {
  organization: Organization;
  onSubmit: (data: UpdateOrganizationInput) => Promise<void>;
};

export function OrganizationSettingsForm({ organization, onSubmit }: Props) {
  const branding = parseBranding(organization.settings?.branding);
  const initialFx = parseFxRates(organization.settings?.fxRates);
  const [logo, setLogo] = useState<string | null | undefined>(organization.logo);
  const [invoiceSignature, setInvoiceSignature] = useState<string | null | undefined>(
    branding.invoiceSignature ?? null,
  );
  const [invoiceOffers, setInvoiceOffers] = useState<(string | null)[]>([
    branding.invoiceOffer1 ?? null,
    branding.invoiceOffer2 ?? null,
    branding.invoiceOffer3 ?? null,
    branding.invoiceOffer4 ?? null,
  ]);
  const [invoiceAccent, setInvoiceAccent] = useState(
    normalizeInvoiceAccent(branding.invoiceAccent),
  );
  const [showInvoiceLogo, setShowInvoiceLogo] = useState(branding.showInvoiceLogo !== false);
  const [whatsappAutoOnboarding, setWhatsappAutoOnboarding] = useState(branding.whatsappAutoOnboarding !== false);
  const [whatsappOnboardingChanged, setWhatsappOnboardingChanged] = useState(false);
  const [portalAnnouncementEnabled, setPortalAnnouncementEnabled] = useState(branding.portalAnnouncementEnabled === true);
  const [portalAnnouncement, setPortalAnnouncement] = useState(typeof branding.portalAnnouncement === 'string' ? branding.portalAnnouncement.slice(0, 500) : '');
  const [portalAnnouncementSpeed, setPortalAnnouncementSpeed] = useState(() => {
    const speed = branding.portalAnnouncementSpeed;
    return typeof speed === 'number' && Number.isInteger(speed) && speed >= 1 && speed <= 10 ? speed : 5;
  });
  const [announcementPublishing, setAnnouncementPublishing] = useState(false);
  const [announcementFeedback, setAnnouncementFeedback] = useState('');
  const [announcementError, setAnnouncementError] = useState('');
  const [announcementPaused, setAnnouncementPaused] = useState(false);
  const previewMessage = portalAnnouncement.replace(/\s+/g,' ').trim() || 'Latest news • Discover our sourcing offers';
  const previewDuration = Math.max(13, Math.min(75, Math.ceil(previewMessage.length / 5.5))) * Math.pow(1.22, 5 - portalAnnouncementSpeed);
  const publishedAnnouncement = branding.portalAnnouncementEnabled === true && Boolean(branding.portalAnnouncement?.trim());
  const hasUnpublishedAnnouncement = portalAnnouncementEnabled !== (branding.portalAnnouncementEnabled === true) || portalAnnouncement.trim() !== (branding.portalAnnouncement ?? '') || portalAnnouncementSpeed !== (branding.portalAnnouncementSpeed ?? 5);
  const [costCurrency, setCostCurrency] = useState(
    (organization.settings?.costCurrency || 'CNY').toUpperCase(),
  );
  const [dashboardCurrency, setDashboardCurrency] = useState(
    (organization.settings?.dashboardCurrency || organization.settings?.currency || 'USD').toUpperCase(),
  );
  const [fxEnabled, setFxEnabled] = useState(organization.settings?.fxEnabled !== false);
  const [vatRegistered, setVatRegistered] = useState(
    Boolean(organization.settings?.taxConfig?.vatRegistered),
  );
  const [filingFrequency, setFilingFrequency] = useState<'quarterly' | 'monthly'>(
    organization.settings?.taxConfig?.filingFrequency === 'monthly' ? 'monthly' : 'quarterly',
  );
  const [defaultEmirate, setDefaultEmirate] = useState(
    organization.settings?.taxConfig?.defaultEmirate ?? '',
  );
  const [cnyPerUsd, setCnyPerUsd] = useState(String(initialFx.CNY ?? 7.25));
  const [eurPerUsd, setEurPerUsd] = useState(String(initialFx.EUR ?? 0.92));
  const [costRatePerUsd, setCostRatePerUsd] = useState(() => {
    const code = (organization.settings?.costCurrency || 'CNY').toUpperCase();
    if (code === 'USD') return '1';
    return String(initialFx[code] ?? 1);
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<UpdateOrganizationInput>({
    resolver: zodResolver(updateOrganizationSchema),
    defaultValues: {
      name: organization.name,
      branding: {
        tagline: branding.tagline ?? '',
        phone: branding.phone ?? '',
        email: branding.email ?? '',
        website: branding.website ?? '',
        instagramUrl: branding.instagramUrl ?? 'https://www.instagram.com/sevencolortrading/',
        trn: branding.trn ?? '',
        bankName: branding.bankName ?? '',
        accountName: branding.accountName ?? '',
        accountNumber: branding.accountNumber ?? '',
        address: {
          line1: branding.address?.line1 ?? '',
          line2: branding.address?.line2 ?? '',
          city: branding.address?.city ?? '',
          state: branding.address?.state ?? '',
          postalCode: branding.address?.postalCode ?? '',
          country: branding.address?.country ?? '',
        },
      },
    },
  });

  async function publishAnnouncement() {
    if (announcementPublishing || submitting) return;
    setAnnouncementFeedback('');
    setAnnouncementError('');
    if (portalAnnouncementEnabled && !portalAnnouncement.trim()) {
      setAnnouncementError('Enter announcement text or turn the banner off.');
      return;
    }
    setAnnouncementPublishing(true);
    try {
      await onSubmit({ branding: { portalAnnouncementEnabled, portalAnnouncement: portalAnnouncement.trim(), portalAnnouncementSpeed } });
      setAnnouncementFeedback(portalAnnouncementEnabled ? 'Announcement published to customer dashboards.' : 'Announcement hidden from customer dashboards.');
    } catch (err) {
      setAnnouncementError(err instanceof Error ? err.message : 'Could not publish announcement.');
    } finally {
      setAnnouncementPublishing(false);
    }
  }

  async function handleSave(data: UpdateOrganizationInput) {
    if (announcementPublishing || submitting) return;
    setSubmitting(true);
    setError('');
    setSaved(false);
    try {
      const cny = Math.max(0.0001, Number(cnyPerUsd) || 7.25);
      const eur = Math.max(0.0001, Number(eurPerUsd) || 0.92);
      const entryCode = costCurrency.toUpperCase();
      const fxRates: Record<string, number> = {
        USD: 1,
        CNY: cny,
        EUR: eur,
      };
      if (entryCode !== 'USD' && entryCode !== 'CNY' && entryCode !== 'EUR') {
        fxRates[entryCode] = Math.max(0.0001, Number(costRatePerUsd) || 1);
      } else if (entryCode === 'CNY') {
        fxRates.CNY = cny;
      } else if (entryCode === 'EUR') {
        fxRates.EUR = eur;
      }
      await onSubmit({
        name: data.name,
        logo: logo ?? null,
        branding: {
          ...data.branding,
          invoiceSignature: invoiceSignature ?? '',
          invoiceOffer1: invoiceOffers[0] ?? '',
          invoiceOffer2: invoiceOffers[1] ?? '',
          invoiceOffer3: invoiceOffers[2] ?? '',
          invoiceOffer4: invoiceOffers[3] ?? '',
          invoiceBanner: '',
          invoiceAccent: normalizeInvoiceAccent(invoiceAccent),
          showInvoiceLogo,
          ...(whatsappOnboardingChanged ? { whatsappAutoOnboarding } : {}),
        },
        costCurrency: entryCode,
        dashboardCurrency: dashboardCurrency.toUpperCase(),
        fxEnabled,
        fxRates,
        taxConfig: {
          vatRegistered,
          filingFrequency,
          defaultEmirate: defaultEmirate.trim() || undefined,
        },
      });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit(handleSave)} className="space-y-6">
      <Card><CardHeader><CardTitle>WhatsApp customer onboarding</CardTitle><CardDescription>On by default for the uniquely identified platform-owner organization when the server integration is enabled.</CardDescription></CardHeader><CardContent><label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-red-600" checked={whatsappAutoOnboarding} onChange={e => { setWhatsappAutoOnboarding(e.target.checked); setWhatsappOnboardingChanged(true); }} /><span><span className="font-medium">Automatically register WhatsApp customers</span><span className="block text-muted-foreground">Existing customers and unknown phone numbers are not automatically sent private links. The phone country is an estimate, not a shipping address. Save settings to apply.</span></span></label></CardContent></Card>
      <Card>
        <CardHeader>
          <CardTitle>Customer dashboard announcements</CardTitle>
          <CardDescription>Manage the small scrolling news and offers banner below the customer card on every private dashboard in this organization.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <label className="flex items-center gap-3 text-sm font-medium"><input type="checkbox" className="h-4 w-4 accent-red-600" checked={portalAnnouncementEnabled} onChange={e=>{setPortalAnnouncementEnabled(e.target.checked);setAnnouncementFeedback('');}}/> Show announcement banner</label>
          <Label htmlFor="portal-announcement">News / offers text</Label>
          <textarea id="portal-announcement" rows={3} maxLength={500} className={textareaClassName} value={portalAnnouncement} onChange={e=>{setPortalAnnouncement(e.target.value);setAnnouncementFeedback('');}} placeholder="Example: New arrivals this week • Ask us about our latest sourcing offers"/>
          <p className="text-xs text-muted-foreground">{portalAnnouncement.length}/500 · Use a bullet (•) to separate updates. Changes below are private until you publish.</p>
          <div className="space-y-2">
            <div className="flex items-center justify-between"><Label htmlFor="portal-announcement-speed">Scrolling speed</Label><strong className="text-sm tabular-nums">{portalAnnouncementSpeed}/10</strong></div>
            <input id="portal-announcement-speed" type="range" min={1} max={10} step={1} value={portalAnnouncementSpeed} onChange={e=>{setPortalAnnouncementSpeed(Number(e.target.value));setAnnouncementFeedback('');}} className="w-full accent-rose-700"/>
            <div className="flex justify-between text-xs text-muted-foreground"><span>Slow</span><span>Normal</span><span>Fast</span></div>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between"><Label>Live preview · private</Label><button type="button" className="text-xs text-primary underline" onClick={()=>setAnnouncementPaused(p=>!p)}>{announcementPaused?'Resume':'Pause'}</button></div>
            <style>{'@keyframes sc-settings-news-right-to-left{0%{left:100%;transform:translateX(0)}100%{left:0;transform:translateX(-100%)}}@media(prefers-reduced-motion:reduce){.sc-settings-ticker{animation:none!important;min-width:0!important;width:auto!important;white-space:normal!important}.sc-settings-ticker [aria-hidden=true]{display:none}}'}</style>
            <div style={{display:'flex',alignItems:'center',gap:8,minHeight:26,padding:'3px 9px',border:'1px solid #ecd9df',borderRadius:12,background:'linear-gradient(110deg,#fff3f6,#fff)',color:'#74243a',fontSize:11,overflow:'hidden'}}>
              <span style={{display:'inline-flex',alignItems:'center',gap:4,flex:'none',fontSize:9,fontWeight:750,letterSpacing:'.07em',color:'#a72543'}}><img src="https://sourcing.center/_next/image?q=75&amp;url=%2Fseven-color-mark-clear.png&amp;w=128" width={14} height={14} alt="" referrerPolicy="no-referrer" style={{objectFit:'contain'}}/>NEWS</span>
              <div style={{flex:1,minWidth:0,overflow:'hidden',whiteSpace:'nowrap'}}><div key={portalAnnouncementSpeed} className="sc-settings-ticker" style={{position:'relative',left:0,display:'block',width:'max-content',direction:'ltr',whiteSpace:'nowrap',animation:'sc-settings-news-right-to-left '+previewDuration+'s linear infinite normal',animationPlayState:announcementPaused?'paused':'running'}}><span style={{display:'block'}}>{previewMessage}</span></div></div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted-foreground">{publishedAnnouncement?'Currently live':'Currently hidden'}{hasUnpublishedAnnouncement?' · Unpublished changes':''}</p><Button type="button" disabled={announcementPublishing||submitting} onClick={()=>void publishAnnouncement()}>{announcementPublishing?'Publishing…':portalAnnouncementEnabled?'Publish announcement':'Hide announcement'}</Button></div>
          {announcementFeedback&&<p role="status" className="text-sm text-emerald-700">{announcementFeedback}</p>}
          {announcementError&&<p role="alert" className="text-sm text-destructive">{announcementError}</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Company profile</CardTitle>
          <CardDescription>
            This information appears on your invoices — logo, name, and contact details.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ImageUploadField
            label="Company logo"
            value={logo}
            onChange={(url) => setLogo(url ?? null)}
          />

          {logo ? (
            <label className="flex cursor-pointer items-start gap-3 rounded-md border border-input bg-muted/20 px-3 py-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-red-600"
                checked={showInvoiceLogo}
                onChange={(e) => setShowInvoiceLogo(e.target.checked)}
              />
              <span>
                <span className="font-medium text-foreground">Show logo on invoices</span>
                <span className="mt-0.5 block text-muted-foreground">
                  When checked, your uploaded company logo appears on printed invoices and PDFs.
                  Uncheck to use the letter badge instead.
                </span>
              </span>
            </label>
          ) : (
            <p className="text-sm text-muted-foreground">
              Upload a logo above to choose whether it appears on invoices.
            </p>
          )}

          <div className="space-y-2">
            <Label htmlFor="name">Company name</Label>
            <Input id="name" {...register('name')} />
            {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="tagline">Tagline (optional)</Label>
            <Input
              id="tagline"
              placeholder="e.g. Premium Kerala Products"
              {...register('branding.tagline')}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="trn">TRN Number</Label>
            <Input
              id="trn"
              placeholder="e.g. 100123456700003"
              {...register('branding.trn')}
            />
            <p className="text-xs text-muted-foreground">
              Tax Registration Number shown on invoices and quotes
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Invoice accent color</CardTitle>
          <CardDescription>
            Used for waves, headings, table headers, and totals on printed invoices and PDFs.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {INVOICE_ACCENT_PRESETS.map((preset) => {
              const selected = invoiceAccent.toUpperCase() === preset.value.toUpperCase();
              return (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => setInvoiceAccent(preset.value)}
                  className={cn(
                    'flex items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors',
                    selected
                      ? 'border-slate-900 bg-slate-50 ring-2 ring-slate-900/10'
                      : 'border-input hover:bg-muted/40',
                  )}
                  aria-pressed={selected}
                >
                  <span
                    className="h-4 w-4 rounded-full border border-black/10"
                    style={{ backgroundColor: preset.value }}
                    aria-hidden
                  />
                  {preset.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-2">
              <Label htmlFor="invoiceAccentPicker">Custom color</Label>
              <input
                id="invoiceAccentPicker"
                type="color"
                value={invoiceAccent}
                onChange={(e) => setInvoiceAccent(normalizeInvoiceAccent(e.target.value))}
                className="h-10 w-14 cursor-pointer rounded-md border border-input bg-transparent p-1"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invoiceAccentHex">Hex</Label>
              <Input
                id="invoiceAccentHex"
                value={invoiceAccent}
                onChange={(e) => {
                  const next = e.target.value.trim();
                  if (/^#[0-9A-Fa-f]{0,6}$/.test(next) || /^[0-9A-Fa-f]{0,6}$/.test(next)) {
                    setInvoiceAccent(next.startsWith('#') ? next : `#${next}`);
                  }
                }}
                onBlur={() => setInvoiceAccent(normalizeInvoiceAccent(invoiceAccent))}
                className="w-32 font-mono uppercase"
                maxLength={7}
                placeholder={DEFAULT_INVOICE_ACCENT}
              />
            </div>
            <div
              className="mb-0.5 flex h-10 min-w-[140px] items-center justify-center rounded-md px-4 text-sm font-semibold text-white shadow-sm"
              style={{ backgroundColor: normalizeInvoiceAccent(invoiceAccent) }}
            >
              Preview
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Business address</CardTitle>
          <CardDescription>Shown on invoices as your company address</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="line1">Address line 1</Label>
            <Input id="line1" {...register('branding.address.line1')} />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="line2">Address line 2</Label>
            <Input id="line2" {...register('branding.address.line2')} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="city">City</Label>
            <Input id="city" {...register('branding.address.city')} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="state">State</Label>
            <Input id="state" {...register('branding.address.state')} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="postalCode">Postal code</Label>
            <Input id="postalCode" {...register('branding.address.postalCode')} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="country">Country</Label>
            <Input id="country" {...register('branding.address.country')} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Dashboard currency</CardTitle>
          <CardDescription>
            Choose which currency the dashboard uses for revenue, expenses, profit, and outstanding
            totals.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2 max-w-sm">
            <Label htmlFor="dashboardCurrency">Display currency</Label>
            <select
              id="dashboardCurrency"
              className={selectClassName}
              value={dashboardCurrency}
              onChange={(e) => setDashboardCurrency(e.target.value.toUpperCase())}
            >
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
          </div>
          {!fxEnabled ? (
            <p className="text-sm text-muted-foreground">
              Exchange rates are off — dashboard totals only include invoices already in{' '}
              {dashboardCurrency}.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Expense cost currency</CardTitle>
          <CardDescription>
            Staff enter purchase and shipping costs in this currency on the Expenses page. Amounts
            convert to each invoice&apos;s sale currency using your exchange rates.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2 max-w-sm">
            <Label htmlFor="costCurrency">Cost entry currency</Label>
            <select
              id="costCurrency"
              className={selectClassName}
              value={costCurrency}
              onChange={(e) => {
                const next = e.target.value.toUpperCase();
                setCostCurrency(next);
                if (next === 'USD') setCostRatePerUsd('1');
                else if (next === 'CNY') setCostRatePerUsd(cnyPerUsd);
                else if (next === 'EUR') setCostRatePerUsd(eurPerUsd);
                else setCostRatePerUsd(String(initialFx[next] ?? 1));
              }}
            >
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Exchange rates</CardTitle>
          <CardDescription>
            Turn rates on to convert mixed-currency invoices on the dashboard and expense costs.
            Rates are units per <strong>1 USD</strong>.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <label className="flex cursor-pointer items-start gap-3 rounded-md border border-input bg-muted/20 px-3 py-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-red-600"
              checked={fxEnabled}
              onChange={(e) => setFxEnabled(e.target.checked)}
            />
            <span>
              <span className="font-medium text-foreground">Use exchange rates</span>
              <span className="mt-0.5 block text-muted-foreground">
                When off, dashboard sums only invoices in your display currency, and expense costs
                are not converted between currencies.
              </span>
            </span>
          </label>

          {fxEnabled ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="cnyPerUsd">CNY per 1 USD</Label>
                <Input
                  id="cnyPerUsd"
                  type="number"
                  min="0.0001"
                  step="any"
                  value={cnyPerUsd}
                  onChange={(e) => {
                    setCnyPerUsd(e.target.value);
                    if (costCurrency === 'CNY') setCostRatePerUsd(e.target.value);
                  }}
                />
                <p className="text-xs text-muted-foreground">Default 7.25</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="eurPerUsd">EUR per 1 USD</Label>
                <Input
                  id="eurPerUsd"
                  type="number"
                  min="0.0001"
                  step="any"
                  value={eurPerUsd}
                  onChange={(e) => {
                    setEurPerUsd(e.target.value);
                    if (costCurrency === 'EUR') setCostRatePerUsd(e.target.value);
                  }}
                />
                <p className="text-xs text-muted-foreground">Default 0.92 (1 USD ≈ 0.92 EUR)</p>
              </div>
              {costCurrency !== 'USD' && costCurrency !== 'CNY' && costCurrency !== 'EUR' && (
                <div className="space-y-2 sm:col-span-2 max-w-sm">
                  <Label htmlFor="costRatePerUsd">{costCurrency} per 1 USD</Label>
                  <Input
                    id="costRatePerUsd"
                    type="number"
                    min="0.0001"
                    step="any"
                    value={costRatePerUsd}
                    onChange={(e) => setCostRatePerUsd(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Required for converting {costCurrency} expense costs
                  </p>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Exchange rates are off. Rate fields are hidden until you turn them back on.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>New Offers (4 images)</CardTitle>
          <CardDescription>
            Shown under &quot;New Offers&quot; on invoices as four sharp <strong>300×300</strong> boxes.
            Each photo is resized to 300×300 on upload so Save works (avoids the 10MB JSON error).
            Click <strong>Save company details</strong> after uploading.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 sm:grid-cols-2">
          {[0, 1, 2, 3].map((index) => (
            <ImageUploadField
              key={index}
              label={`Offer ${index + 1}`}
              variant="signature"
              value={invoiceOffers[index]}
              onChange={(url) =>
                setInvoiceOffers((prev) => {
                  const next = [...prev];
                  next[index] = url ?? null;
                  return next;
                })
              }
            />
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Official signature / company stamp</CardTitle>
          <CardDescription>
            Shown as a <strong>300×300</strong> image on the left of the invoice Subtotal.
            Upload your stamp/signature PNG, then click <strong>Save company details</strong>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ImageUploadField
            label="Signature & stamp"
            variant="signature"
            value={invoiceSignature}
            onChange={(url) => setInvoiceSignature(url ?? null)}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Contact & bank details</CardTitle>
          <CardDescription>Phone, email, website, and bank info for invoices</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="phone">Phone</Label>
            <Input id="phone" placeholder="+91 98765 43210" {...register('branding.phone')} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" {...register('branding.email')} />
            {errors.branding?.email && (
              <p className="text-sm text-destructive">{errors.branding.email.message}</p>
            )}
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="website">Website</Label>
            <Input id="website" placeholder="www.yourcompany.com" {...register('branding.website')} />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="instagramUrl">Instagram page (QR code on invoices)</Label>
            <Input
              id="instagramUrl"
              placeholder="https://www.instagram.com/sevencolortrading/"
              {...register('branding.instagramUrl')}
            />
            <p className="text-xs text-muted-foreground">
              A stylish QR code for this link appears on the top-right of invoice PDFs
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="bankName">Bank name</Label>
            <Input id="bankName" {...register('branding.bankName')} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="accountName">Account name</Label>
            <Input id="accountName" {...register('branding.accountName')} />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="accountNumber">Account number</Label>
            <Input id="accountNumber" {...register('branding.accountNumber')} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>UAE VAT filing</CardTitle>
          <CardDescription>
            Used by the Reports → VAT return worksheet. Company TRN is set in the profile section
            above.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <label className="flex cursor-pointer items-start gap-3 rounded-md border border-input px-3 py-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-red-600"
              checked={vatRegistered}
              onChange={(e) => setVatRegistered(e.target.checked)}
            />
            <span>
              <span className="font-medium text-foreground">VAT registered with the FTA</span>
              <span className="mt-0.5 block text-muted-foreground">
                Turn on if you file VAT-201 returns on EmaraTax.
              </span>
            </span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="filingFrequency">Filing frequency</Label>
              <select
                id="filingFrequency"
                className={selectClassName}
                value={filingFrequency}
                onChange={(e) =>
                  setFilingFrequency(e.target.value === 'monthly' ? 'monthly' : 'quarterly')
                }
              >
                <option value="quarterly">Quarterly (most businesses)</option>
                <option value="monthly">Monthly (turnover above AED 150m)</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="defaultEmirate">Default emirate (Box 1 label)</Label>
              <Input
                id="defaultEmirate"
                placeholder="e.g. Dubai"
                value={defaultEmirate}
                onChange={(e) => setDefaultEmirate(e.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Returns and payment are due within 28 days after each tax period ends.
          </p>
        </CardContent>
      </Card>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {saved && <p className="text-sm text-green-600">Company details saved. They will appear on new invoice PDFs.</p>}

      <Button type="submit" disabled={submitting||announcementPublishing} loading={submitting||announcementPublishing}>
        {submitting ? 'Saving...' : 'Save company details'}
      </Button>
    </form>
  );
}
