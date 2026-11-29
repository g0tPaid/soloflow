'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Trigger = { id: string; label: string };
type Template = { name: string; language: string; params: string[] };
type Config = { enabled: Record<string, boolean>; templates: Record<string, Template> };
type Row = {
  id: string; trigger: string; status: string; attempts: number; lastError: string | null;
  recipient: string; customerName: string | null; createdAt: string;
};

export const STATUS_LABELS: Record<string, string> = {
  PENDING_CONFIRMATION: 'Needs your OK',
  QUEUED: 'Queued',
  SENDING: 'Sending',
  SENT: 'Sent',
  FAILED: 'Failed',
  AMBIGUOUS: 'Unsure if delivered',
  CANCELLED: 'Cancelled',
};

export function WhatsAppSettings({ token, organizationId }: { token: string; organizationId: string }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [triggers, setTriggers] = useState<Trigger[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const opts = { token, organizationId };

  const loadRows = useCallback(async () => {
    const res = await apiFetch<{ data: Row[] }>('/whatsapp-automation/outbox', opts);
    setRows(res.data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, organizationId]);

  useEffect(() => {
    let active = true;
    apiFetch<{ config: Config; triggers: Trigger[]; paramSources: string[] }>('/whatsapp-automation/settings', opts)
      .then((res) => { if (active) { setConfig(res.config); setTriggers(res.triggers); setSources(res.paramSources); } })
      .then(loadRows)
      .catch((e: Error) => { if (active) setMessage(e.message); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, organizationId]);

  function patchTemplate(id: string, patch: Partial<Template>) {
    setConfig((c) => c && { ...c, templates: { ...c.templates, [id]: { ...c.templates[id], ...patch } } });
  }

  async function save() {
    if (!config) return;
    setBusy(true); setMessage('');
    try {
      const res = await apiFetch<{ config: Config }>('/whatsapp-automation/settings', { ...opts, method: 'PUT', body: JSON.stringify(config) });
      setConfig(res.config);
      setMessage('Saved.');
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
  }

  async function act(id: string, action: 'confirm' | 'cancel' | 'retry') {
    if (action === 'retry' && !window.confirm('The earlier attempt may already have reached the customer. Send again anyway?')) return;
    setBusy(true); setMessage('');
    try {
      await apiFetch('/whatsapp-automation/outbox/' + id + '/' + action, {
        ...opts, method: 'POST', body: JSON.stringify(action === 'retry' ? { acknowledgeDuplicateRisk: true } : {}),
      });
      await loadRows();
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Action failed.'); } finally { setBusy(false); }
  }

  if (!config) return <p className="text-sm text-muted-foreground">{message || 'Loading…'}</p>;

  return (
    <div className="space-y-4">
      <section className="space-y-2 rounded-lg border p-3">
        <h2 className="text-base font-semibold">WhatsApp messages</h2>
        <p className="text-xs text-muted-foreground">
          Everything is off until you turn it on. Only customers who agreed to WhatsApp and have a number with country code are messaged.
          Each message waits for your OK below before it is sent.
        </p>
        <ul className="divide-y">
          {triggers.map((t) => {
            const tpl = config.templates[t.id];
            const expanded = open === t.id;
            return (
              <li key={t.id} className="py-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex min-w-0 flex-1 items-center gap-2 text-sm font-medium">
                    <input
                      type="checkbox" className="size-4 accent-[#E40046]" aria-label={t.label}
                      checked={config.enabled[t.id] === true}
                      onChange={(e) => setConfig({ ...config, enabled: { ...config.enabled, [t.id]: e.target.checked } })}
                    />
                    <span className="truncate">{t.label}</span>
                  </label>
                  <Button type="button" variant="ghost" size="sm" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : t.id)}>
                    {expanded ? 'Hide' : 'Template'}
                  </Button>
                </div>
                {expanded && (
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <label className="space-y-1 text-xs">Template name
                      <Input value={tpl.name} aria-label={t.label + ' template name'} onChange={(e) => patchTemplate(t.id, { name: e.target.value.trim() })} />
                    </label>
                    <label className="space-y-1 text-xs">Language
                      <Input value={tpl.language} aria-label={t.label + ' language'} onChange={(e) => patchTemplate(t.id, { language: e.target.value.trim() })} />
                    </label>
                    <label className="space-y-1 text-xs sm:col-span-2">Parameters, in order ({'{{1}}'}, {'{{2}}'}…)
                      <Input
                        value={tpl.params.join(', ')} aria-label={t.label + ' parameters'}
                        onChange={(e) => patchTemplate(t.id, { params: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })}
                      />
                      <span className="block text-muted-foreground">Available: {sources.join(', ')}</span>
                    </label>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <div className="flex items-center gap-3">
          <Button type="button" size="sm" onClick={save} disabled={busy}>Save</Button>
          {message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
        </div>
      </section>

      <section className="space-y-2 rounded-lg border p-3">
        <h2 className="text-base font-semibold">Recent messages</h2>
        {rows.length === 0 ? <p className="text-xs text-muted-foreground">Nothing yet.</p> : (
          <ul className="divide-y">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium">{triggers.find((t) => t.id === r.trigger)?.label ?? r.trigger} · {r.customerName ?? 'Customer'}</p>
                  <p className="text-xs text-muted-foreground">{r.recipient} · {STATUS_LABELS[r.status] ?? r.status}{r.lastError ? ` (${r.lastError})` : ''}</p>
                </div>
                <div className="flex gap-1">
                  {r.status === 'PENDING_CONFIRMATION' && <Button size="sm" disabled={busy} onClick={() => act(r.id, 'confirm')}>Send</Button>}
                  {(r.status === 'FAILED' || r.status === 'AMBIGUOUS') && <Button size="sm" variant="outline" disabled={busy} onClick={() => act(r.id, 'retry')}>Resend</Button>}
                  {['PENDING_CONFIRMATION', 'QUEUED', 'FAILED', 'AMBIGUOUS'].includes(r.status) && <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(r.id, 'cancel')}>Cancel</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
