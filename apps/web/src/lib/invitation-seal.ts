/** The uploaded seal if there is one, otherwise the organization's saved seal. */
export async function getInvitationSeal(organizationId: string, uploaded: FormDataEntryValue | null): Promise<File> {
  if (uploaded instanceof File && uploaded.size) return uploaded;
  const response = await fetch('/api/pdf/invitation-seal', {
    headers: { 'x-organization-id': organizationId },
    cache: 'no-store',
  });
  if (response.status === 204) {
    throw new Error('No company seal is saved for this organization. Upload one, or untick the seal box.');
  }
  if (!response.ok) throw new Error('Could not load the saved company seal and signature.');
  return new File([await response.blob()], 'invitation-seal.png', { type: 'image/png' });
}
