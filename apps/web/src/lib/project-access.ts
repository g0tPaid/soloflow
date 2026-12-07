export function canManageProjects(role: unknown): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}
