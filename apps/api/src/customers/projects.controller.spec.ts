import 'reflect-metadata';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PROJECT_STAGES } from '@flowbooks/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantMemberGuard } from '../common/tenant-member.guard';
import { PortalProjectsController, ProjectsController } from './projects.controller';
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

describe('project stage completion', () => {
  let prisma: {
    organizationMember: { findUnique: jest.Mock };
    sourcingProject: { findFirst: jest.Mock; updateMany: jest.Mock };
    quote: { findFirst: jest.Mock };
    invoice: { findFirst: jest.Mock };
    payment: { findFirst: jest.Mock };
  };
  let controller: ProjectsController;
  const request = { user: { sub: 'admin-1' } };
  const currentProject = (overrides:Record<string,unknown>={}) => ({
    id:'project-1',customerId:'customer-1',name:'Sample project',description:'',currency:'USD',
    stage:PROJECT_STAGES[0],published:false,milestoneDates:{contactedDate:'2026-12-01'},
    details:{completedStages:[]},sampleQuoteId:null,sampleInvoiceId:null,samplePaymentId:null,
    updatedAt:new Date('2026-12-07T00:00:00.000Z'),...overrides,
  });

  beforeEach(() => {
    prisma = {
      organizationMember: { findUnique: jest.fn().mockResolvedValue({ role:'ADMIN' }) },
      sourcingProject: { findFirst: jest.fn().mockResolvedValue(currentProject()), updateMany: jest.fn().mockResolvedValue({ count:1 }) },
      quote: { findFirst: jest.fn() },
      invoice: { findFirst: jest.fn() },
      payment: { findFirst: jest.fn() },
    };
    controller = new ProjectsController(prisma as never, {} as never);
  });

  it('validates and saves meeting minutes without overwriting project stages', async () => {
    const meetingMinutes = { date:'2026-12-08', time:'14:30', timeZone:'Asia/Shanghai', participants:'Buyer and sourcing team', discussion:'Agreed on sample materials.' };
    await controller.update('org-1', request as never, 'project-1', { details:{ meetingMinutes } });
    expect(prisma.sourcingProject.updateMany.mock.calls[0][0].data.details).toEqual({ completedStages:[], meetingMinutes: {...meetingMinutes, visibleInPortal:false} });
    await expect(controller.update('org-1', request as never, 'project-1', {
      details:{ meetingMinutes:{ ...meetingMinutes, time:'25:00' } },
    })).rejects.toBeInstanceOf(BadRequestException);
  });
  it('saves non-sequential completion selections and advances to the first incomplete stage', async () => {
    const selected = [PROJECT_STAGES[0], PROJECT_STAGES[2]];
    await controller.update('org-1', request as never, 'project-1', { details:{ completedStages:selected } });
    const update = prisma.sourcingProject.updateMany.mock.calls[0][0];
    expect(update.data.details.completedStages).toEqual(selected);
    expect(update.data.stage).toBe(PROJECT_STAGES[1]);
    expect(update.data.milestoneDates.assetsReceivedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(update.data.milestoneDates.meetingDate).toBeUndefined();
  });

  it('unchecking an earlier stage moves the current stage back without losing other checks', async () => {
    prisma.sourcingProject.findFirst.mockResolvedValue(currentProject({
      stage:PROJECT_STAGES[3],
      details:{ completedStages:PROJECT_STAGES.slice(0,3) },
    }));
    const selected = [PROJECT_STAGES[0], PROJECT_STAGES[2]];
    await controller.update('org-1', request as never, 'project-1', { details:{ completedStages:selected } });
    const update = prisma.sourcingProject.updateMany.mock.calls[0][0];
    expect(update.data.details.completedStages).toEqual(selected);
    expect(update.data.stage).toBe(PROJECT_STAGES[1]);
  });

  it('rejects unknown, duplicate or non-array completed stages', async () => {
    for (const completedStages of [['Not a stage'], [PROJECT_STAGES[0], PROJECT_STAGES[0]], 'all']) {
      await expect(controller.update('org-1', request as never, 'project-1', { details:{ completedStages } }))
        .rejects.toBeInstanceOf(BadRequestException);
    }
    expect(prisma.sourcingProject.updateMany).not.toHaveBeenCalled();
  });

  it('marks the workflow fully complete only when all 13 stages are checked', async () => {
    await controller.update('org-1', request as never, 'project-1', { details:{ completedStages:[...PROJECT_STAGES] } });
    const update = prisma.sourcingProject.updateMany.mock.calls[0][0];
    expect(update.data.details.completedStages).toHaveLength(13);
    expect(update.data.stage).toBe(PROJECT_STAGES[12]);
  });
});

describe('customer private project feed', () => {
  it('returns published projects only for the private-link customer and preserves stage completion flags', async () => {
    const prisma = {
      dropshipPortal: { findFirst: jest.fn().mockResolvedValue({ customerId:'customer-1', customer:{ organizationId:'org-1' } }) },
      sourcingProject: { findMany: jest.fn().mockResolvedValue([{
        id:'project-1',name:'Custom sample',description:'',currency:'USD',stage:PROJECT_STAGES[2],
        milestoneDates:{},details:{completedStages:[PROJECT_STAGES[0],PROJECT_STAGES[2]]},
        sampleQuoteId:null,sampleInvoiceId:null,samplePaymentId:null,products:[],
      }]) },
      quote: { findFirst: jest.fn() },
      invoice: { findFirst: jest.fn() },
      payment: { findFirst: jest.fn() },
    };
    const portals = { resolveTokenHash: jest.fn().mockResolvedValue('private-token-hash') };
    const controller = new PortalProjectsController(prisma as never, portals as never);
    const result = await controller.list('private-token');
    expect(prisma.sourcingProject.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where:{published:true,customerId:'customer-1',customer:{isActive:true,dropshipPortal:{tokenHash:'private-token-hash'}}},
      select:expect.objectContaining({details:true}),
    }));
    expect(result[0].details).toEqual({completedStages:[PROJECT_STAGES[0],PROJECT_STAGES[2]]});
    expect(result[0]).not.toHaveProperty('sampleQuoteId');
  });
});
