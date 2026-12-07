import {
  PROJECT_MILESTONES,
  PROJECT_STAGES,
  normalizeProjectStage,
  type ProjectMilestoneDateKey,
  type ProjectStage,
} from '@flowbooks/shared';

export { PROJECT_MILESTONES, PROJECT_STAGES, normalizeProjectStage };
export type { ProjectMilestoneDateKey, ProjectStage };

export interface ProjectProduct {
  id: string;
  name: string;
  specifications: string;
  designUrl?: string | null;
  productImageUrl?: string | null;
  quantity: number;
  sellingPrice: string | null;
  revision: number;
}

export interface ProjectDetails {
  meetingTime?: string;
  meetingLink?: string;
  productionExpectedFrom?: string;
  productionExpectedTo?: string;
  presentationMethod?: 'Photos' | 'Video call' | 'Photos and video call' | '';
  presentationNotes?: string;
  courier?: string;
  trackingNumber?: string;
  trackingUrl?: string;
}

export interface ProjectFinancialRecordSummary {
  number: string;
  status: string;
  currency: string;
  total: string;
  amountPaid?: string;
}

export interface ProjectPaymentSummary {
  amount: string;
  paidAt: string;
  method: string;
  currency: string;
  invoiceNumber: string;
}

export interface CustomerProject {
  id: string;
  name: string;
  description: string;
  currency: string;
  stage: ProjectStage;
  products: ProjectProduct[];
  milestoneDates?: Partial<Record<ProjectMilestoneDateKey, string>>;
  details?: ProjectDetails;
  financialRecords?: {
    quote?: ProjectFinancialRecordSummary | null;
    invoice?: ProjectFinancialRecordSummary | null;
    payment?: ProjectPaymentSummary | null;
  };
}

export function projectStageIndex(stage: string) {
  return PROJECT_STAGES.indexOf(normalizeProjectStage(stage));
}
