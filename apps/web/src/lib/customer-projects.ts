export const PROJECT_STAGES = ["Project created","Designs received","Sourcing in progress","Products & pricing","Quotation ready","Awaiting payment","Production in progress","Quality control","Awaiting shipment","Shipped","Project completed"] as const;

export type ProjectStage = typeof PROJECT_STAGES[number];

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

