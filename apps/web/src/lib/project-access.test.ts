import { describe, expect, it } from 'vitest';
import { canManageProjects } from './project-access';

describe('project management access', () => {
  it('allows only organization owners and admins', () => {
    expect(canManageProjects('OWNER')).toBe(true);
    expect(canManageProjects('ADMIN')).toBe(true);
    for (const role of ['MANAGER', 'ACCOUNTANT', 'SALES', 'EMPLOYEE', 'CUSTOM', null, undefined]) {
      expect(canManageProjects(role)).toBe(false);
    }
  });
});
