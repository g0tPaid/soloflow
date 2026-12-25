import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ apiFetch }));

import { ShipmentPhotoUpload } from './shipment-photo-upload';

function renderUpload() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ShipmentPhotoUpload invoiceId="inv_1" organizationId="org_1" token="t" idPrefix="x" />
    </QueryClientProvider>,
  );
}

describe('ShipmentPhotoUpload', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    apiFetch.mockReset();
  });

  it('loads the saved photo only once it comes into view', async () => {
    let notify: (entries: { isIntersecting: boolean }[]) => void = () => undefined;
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: typeof notify) { notify = callback; }
      observe() {}
      disconnect() {}
    });
    apiFetch.mockResolvedValue({ photo: 'data:image/jpeg;base64,/9j/', weight: null });
    renderUpload();
    act(() => notify([{ isIntersecting: false }]));
    expect(apiFetch).not.toHaveBeenCalled();
    act(() => notify([{ isIntersecting: true }]));
    expect(await screen.findByAltText('Saved shipment photo')).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it('loads straight away where the browser cannot report visibility', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    apiFetch.mockResolvedValue({ photo: null, weight: null });
    renderUpload();
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
  });
});
