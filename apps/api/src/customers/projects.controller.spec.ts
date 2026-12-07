import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { ProjectsController } from './projects.controller';
import { ProjectAdminGuard } from './project-admin.guard';

describe('project management authorization', () => {
  const prisma = { organizationMember: { findUnique: jest.fn() } };
  const guard = new ProjectAdminGuard(prisma as never);
  const context = (headers:Record<string,string>, user?:{sub:string}) => ({
    switchToHttp: () => ({ getRequest: () => ({ headers, user }) }),
  }) as never;

  beforeEach(() => jest.resetAllMocks());

  it('runs authentication, tenant membership and admin authorization before project handlers', () => {
    const guards = Reflect.getMetadata('__guards__', ProjectsController) as Function[];
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(TenantMemberGuard);
    expect(guards).toContain(ProjectAdminGuard);
  });

  it('rejects requests without an authenticated organization context', async () => {
    await expect(guard.canActivate(context({}, undefined))).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.organizationMember.findUnique).not.toHaveBeenCalled();
  });

  it('rejects regular employees and non-admin roles', async () => {
    prisma.organizationMember.findUnique.mockResolvedValue({ role: 'EMPLOYEE' });
    await expect(guard.canActivate(context({ 'x-organization-id': 'org-1' }, { sub: 'staff-1' })))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.organizationMember.findUnique).toHaveBeenCalledWith({
      where: { organizationId_userId: { organizationId: 'org-1', userId: 'staff-1' } },
      select: { role: true },
    });
  });

  it.each(['OWNER', 'ADMIN'])('allows only an organization %s', async role => {
    prisma.organizationMember.findUnique.mockResolvedValue({ role });
    await expect(guard.canActivate(context({ 'x-organization-id': 'org-1' }, { sub: 'staff-1' })))
      .resolves.toBe(true);
  });
});
