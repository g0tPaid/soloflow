import { afterEach, describe, expect, it, vi } from 'vitest';
import { getInvitationSeal } from './invitation-seal';

const respond = (body: BodyInit | null, status: number) => {
  const fetch = vi.fn().mockResolvedValue(new Response(body, { status }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

describe('invitation letter seal', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('uses the saved seal by default', async () => {
    const fetch = respond('png', 200);
    const seal = await getInvitationSeal('org-1', new File([], ''));
    expect([seal.type, seal.size]).toEqual(['image/png', 3]);
    expect(fetch.mock.calls[0][1].headers).toEqual({ 'x-organization-id': 'org-1' });
  });
  it('prefers an uploaded seal', async () => {
    const fetch = respond('png', 200);
    const uploaded = new File(['mine'], 'mine.jpg', { type: 'image/jpeg' });
    expect(await getInvitationSeal('org-1', uploaded)).toBe(uploaded);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('never leaves the seal out silently', async () => {
    respond(null, 204);
    await expect(getInvitationSeal('org-1', null)).rejects.toThrow('No company seal is saved');
    respond(null, 503);
    await expect(getInvitationSeal('org-1', null)).rejects.toThrow('Could not load');
  });
});
