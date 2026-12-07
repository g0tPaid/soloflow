export const PROJECT_STAGES = [
  'Project created', 'Designs received', 'Sourcing in progress',
  'Product proposal & pricing', 'Awaiting customer approval',
  'Quotation & payment', 'Production & procurement', 'Quality control',
  'Shipped', 'Completed',
] as const;

export type ProjectStage = typeof PROJECT_STAGES[number];
export type ProductDecision = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVISION_REQUESTED';

export interface ProjectProduct {
  id: string;
  name: string;
  specifications: string;
  designUrl?: string | null;
  productImageUrl?: string | null;
  quantity: number;
  sellingPrice: string | null;
  decision: ProductDecision;
  revision: number;
  customerComment?: string | null;
}

export interface CustomerProject {
  id: string;
  name: string;
  description: string;
  currency: string;
  stage: ProjectStage;
  products: ProjectProduct[];
}

export function projectStageIndex(stage: ProjectStage) {
  return PROJECT_STAGES.indexOf(stage);
}

export function canReviewProduct(project: CustomerProject, product: ProjectProduct) {
  return project.stage === 'Awaiting customer approval' && product.sellingPrice !== null;
}
