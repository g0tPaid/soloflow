import type {
  CreateInvoiceInput,
  UpdateInvoiceInput,
  CreateQuoteInput,
  UpdateQuoteInput,
  UpdateExpenseCostsInput,
  CreateExpenseInput,
  UpdateOrganizationInput,
  InviteMemberInput,
  UpdateMemberRoleInput,
  Role,
  FulfillmentStatus,
  FulfillmentHistoryAction,
  CustomerTier,
  LeadSource,
} from '@flowbooks/shared';
import { toApiLineItems } from '@/lib/line-items';
import { LOCAL_MODE } from '@/lib/local-mode';
import { clearOrganizationCache } from '@/lib/organization-cache';

function isHostedAppHost(host: string): boolean {
  return host.includes('railway.app') || host.includes('vercel.app');
}

function resolveApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    const isLanIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
    const isLocalHost = host === 'localhost' || host === '127.0.0.1';

    // Railway, custom domains, etc. — always same-origin proxy (LOCAL_MODE must not override this)
    if (!isLocalHost && !isLanIp) {
      return '/api/v1';
    }

    // Phone on same Wi‑Fi as dev PC
    if (isLanIp) {
      return `http://${host}:3001/api/v1`;
    }
  }

  // Server-side (NextAuth, route handlers): runtime API_URL is authoritative on Railway
  const apiUrl = process.env.API_URL?.replace(/\/$/, '');
  if (apiUrl) return `${apiUrl}/api/v1`;

  const configured = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '');
  if (configured) return configured;

  return 'http://localhost:3001/api/v1';
}

function connectionHelpMessage(cause?: string): string {
  if (!LOCAL_MODE) {
    const hint = cause ? ` (${cause})` : '';
    return `Cannot reach SoloFlow API${hint}. In Railway, set web API_URL to your api service URL, then redeploy the web service.`;
  }
  if (typeof window !== 'undefined' && isHostedAppHost(window.location.hostname)) {
    return 'Cannot connect to SoloFlow API. Set web API_URL on Railway and redeploy the web service.';
  }
  return 'Cannot connect to SoloFlow. Close SoloFlow, double-click START-SOLOFLOW.bat on your Desktop, wait for the browser to open, then try again.';
}

function isBrowserHostedApp(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  const isLanIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  const isLocalHost = host === 'localhost' || host === '127.0.0.1';
  return !isLocalHost && !isLanIp;
}

async function browserJsonRequest<T>(url: string, init: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { credentials: 'include', ...init });
  } catch (err) {
    const cause = err instanceof Error ? err.message : undefined;
    throw new Error(connectionHelpMessage(cause));
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    const message = Array.isArray(body.message)
      ? body.message.join(', ')
      : body.message || res.statusText;
    throw new Error(message || `API error: ${res.status}`);
  }
  return res.json();
}

interface FetchOptions extends RequestInit {
  token?: string;
  organizationId?: string;
}

export async function apiUpload<T>(endpoint: string, file: File, options: FetchOptions = {}): Promise<T> {
  const { token, organizationId, headers: customHeaders } = options;
  const headers = new Headers(customHeaders);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (organizationId) headers.set('x-organization-id', organizationId);
  const form = new FormData();
  form.append('file', file, file.name);
  let res: Response;
  try {
    res = await fetch(`${resolveApiBaseUrl()}${endpoint}`, {
      method: 'POST',
      headers,
      body: form,
      cache: 'no-store',
    });
  } catch (err) {
    const cause = err instanceof Error ? err.message : undefined;
    throw new Error(connectionHelpMessage(cause));
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    const message = Array.isArray(body.message) ? body.message.join(', ') : body.message || res.statusText;
    if (res.status === 401) throw new Error('Session expired or not signed in. Please sign out and sign in again, then retry.');
    throw new Error(message || `API error: ${res.status}`);
  }
  return res.json();
}

export async function apiFetchBlob(endpoint: string, options: FetchOptions = {}): Promise<Blob> {
  const { token, organizationId, headers: customHeaders } = options;
  const headers = new Headers(customHeaders);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (organizationId) headers.set('x-organization-id', organizationId);
  let res: Response;
  try {
    res = await fetch(`${resolveApiBaseUrl()}${endpoint}`, { headers, cache: 'no-store' });
  } catch (err) {
    const cause = err instanceof Error ? err.message : undefined;
    throw new Error(connectionHelpMessage(cause));
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    const message = Array.isArray(body.message) ? body.message.join(', ') : body.message || res.statusText;
    if (res.status === 401) throw new Error('Session expired or not signed in. Please sign out and sign in again, then retry.');
    throw new Error(message || `API error: ${res.status}`);
  }
  return res.blob();
}

export async function apiFetch<T>(endpoint: string, options: FetchOptions = {}): Promise<T> {
  const { token, organizationId, headers: customHeaders, ...rest } = options;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(customHeaders as Record<string, string>),
  };

  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (organizationId) headers['x-organization-id'] = organizationId;

  let res: Response;
  try {
    res = await fetch(`${resolveApiBaseUrl()}${endpoint}`, { ...rest, headers, cache: 'no-store' });
  } catch (err) {
    const cause = err instanceof Error ? err.message : undefined;
    throw new Error(connectionHelpMessage(cause));
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    const message = Array.isArray(body.message)
      ? body.message.join(', ')
      : body.message || res.statusText;
    if (res.status === 401) {
      throw new Error(
        'Session expired or not signed in. Please sign out and sign in again, then retry.',
      );
    }
    throw new Error(message || `API error: ${res.status}`);
  }

  return res.json();
}

/** Organization edits must show on the next screen, not after the shared list expires. */
async function thenClearOrganizations<T>(request: Promise<T>): Promise<T> {
  const result = await request;
  clearOrganizationCache();
  return result;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResult<T> {
  data: T[];
  pagination: PaginationMeta;
}

export interface WorkspaceSearchCustomer {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  subtitle: string;
  href: string;
}

export interface WorkspaceSearchInvoice {
  id: string;
  number: string;
  status: string;
  customerName?: string | null;
  total: number;
  currency: string;
  subtitle: string;
  href: string;
}

export interface WorkspaceSearchResponse {
  query: string;
  customers: WorkspaceSearchCustomer[];
  invoices: WorkspaceSearchInvoice[];
}

export interface CustomerWalletBalance {
  customerId: string;
  balance: string | number;
  currency: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface Customer {
  alternatePhone?: string | null;
  customFields?: Record<string, unknown> | null;
  isDropshipper?: boolean;
  dropshipperNumber?: string | null;
  dropshipperPrefix?: string | null;
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  currency?: string;
  taxId?: string | null;
  notes?: string | null;
  address?: {
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    country?: string;
  } | null;
}

export interface CustomerNdaEvent {
  id: string;
  action: string;
  actorType: string;
  actorId?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

export interface CustomerNdaRecord {
  id: string;
  number: string;
  status: 'DRAFT' | 'PENDING' | 'SIGNED' | 'CANCELLED';
  customerId: string;
  customer?: { id: string; name: string; phone?: string | null; email?: string | null };
  createdAt: string;
  sentAt?: string | null;
  lastSentAt?: string | null;
  signedAt?: string | null;
  expiresAt?: string | null;
  cancelledAt?: string | null;
  sentCount: number;
  signerName?: string | null;
  signerEmail?: string | null;
  signerPhone?: string | null;
  signedPdfSha256?: string | null;
  events?: CustomerNdaEvent[];
}

export type Vendor = Customer;

export interface Product {
  id: string;
  name: string;
  description?: string | null;
  sku?: string | null;
  imageUrl?: string | null;
  unitPrice: string | number;
  taxRate: string | number;
  currency: string;
  trackInventory?: boolean;
  quantityOnHand?: string | number;
  reorderLevel?: string | number;
  unitCost?: string | number;
  inventoryValue?: number;
  lowStock?: boolean;
  outOfStock?: boolean;
  isActive: boolean;
}

export interface StockMovement {
  id: string;
  type: 'ADJUSTMENT' | 'RECEIVE' | 'SALE' | 'RETURN';
  quantityChange: number;
  quantityAfter: number;
  note?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
  createdAt: string;
}

export interface InventorySummary {
  skuCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  onHandUnits: number;
  inventoryValue: number;
}

export interface InventoryItemDetail extends Product {
  movements: StockMovement[];
}

export type InvoiceStatus =
  | 'DRAFT'
  | 'SENT'
  | 'VIEWED'
  | 'PARTIAL'
  | 'PAID'
  | 'OVERDUE'
  | 'CANCELLED'
  | 'VOID';

export interface StaffDropshipper {
  id: string; name: string; dropshipperNumber?: string | null; dropshipperPrefix?: string | null;
}
export interface StaffDropshipperOrder {
  id: string; number: string; issueDate: string; status: InvoiceStatus;
  fulfillmentStatus?: FulfillmentStatus | null;
  partnerOrderNumber?: string | null; endRecipientName?: string | null; endRecipientAddress?: string | null;
  shipmentContact?: import('@flowbooks/shared').ShipmentContact | null;
  shipmentCarrier?: string | null; shipmentWeightKg?: string | number | null; shippingMethod?: 'AIR'|'SEA'|'LOCAL'|null;
  shippingToCountry?: string | null; localTrackingNumber?: string | null; internationalTrackingNumber?: string | null;
  currency: string; total: string | number; amountPaid: string | number;
  items: {id:string; name?:string|null; description:string; imageUrl?:string|null; sku?:string|null; quantity:string|number; unitPrice:string|number; amount:string|number}[];
}

export interface InvoiceItem {
  id: string;
  productId?: string | null;
  name?: string | null;
  description: string;
  imageUrl?: string | null;
  quantity: string | number;
  unitPrice: string | number;
  unitCost?: string | number;
  unitCostCny?: string | number;
  taxRate: string | number;
  amount: string | number;
  costAmount?: string | number;
  product?: Product | null;
}

export type PaymentMethod = 'CASH' | 'BANK' | 'CARD' | 'MOBILE' | 'OTHER' | 'WALLET';

export interface InvoicePayment {
  id: string;
  invoiceId: string;
  amount: string | number;
  paidAt: string;
  method: PaymentMethod;
  note?: string | null;
  voidedAt?: string | null;
  createdAt: string;
}

export interface InvoiceFulfillmentEvent {
  id: string;
  status: FulfillmentStatus;
  action: FulfillmentHistoryAction;
  createdAt: string;
}

export interface Invoice {
  qcPhotoCount?: number;
  _count?: { qcPhotos?: number };
  qcApprovalState?: 'PENDING' | 'APPROVED' | 'ISSUE' | null;
  qcApprovalReason?: string | null;
  qcApprovalDecidedAt?: string | null;
  partnerOrderNumber?: string | null;
  endRecipientName?: string | null;
  endRecipientAddress?: string | null;
  shipmentCarrier?: string | null;
  shipmentWeightKg?: number | string | null;
  shipmentContact?: import('@flowbooks/shared').ShipmentContact | null;
  id: string;
  organizationId: string;
  customerId?: string | null;
  vendorId?: string | null;
  number: string;
  status: InvoiceStatus;
  issueDate: string;
  dueDate?: string | null;
  currency: string;
  subtotal: string | number;
  taxAmount: string | number;
  /** Invoice VAT percent (5 = 5%). */
  taxRate?: string | number;
  /** Purchase / input VAT percent on vendor expenses. */
  inputTaxRate?: string | number;
  /** Purchase / input VAT amount. */
  inputTaxAmount?: string | number;
  shipping: string | number;
  shippingCost?: string | number;
  shippingCostCny?: string | number;
  discount: string | number;
  total: string | number;
  /** Sum of recorded payments. Remaining due is total - amountPaid. */
  amountPaid?: string | number;
  totalCost?: string | number;
  shippingMethod?: 'AIR' | 'SEA' | 'LOCAL' | null;
  shippingTerms?: 'DDP' | 'LCL' | 'LOCAL' | null;
  shippingFromCountry?: string | null;
  shippingToCountry?: string | null;
  /** Null until the merchant marks the first fulfillment stage. */
  fulfillmentStatus?: FulfillmentStatus | null;
  localTrackingNumber?: string | null;
  internationalTrackingNumber?: string | null;
  fulfillmentEvents?: InvoiceFulfillmentEvent[];
  notes?: string | null;
  /** Present when the invoice was created with an offline idempotency key. */
  clientRequestId?: string | null;
  /** Includes statusBeforeCancel while an order is cancelled. */
  customFields?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  customer?: Customer | null;
  vendor?: Vendor | null;
  items?: InvoiceItem[];
  /** Bounded list-card preview; never treat as the full invoice line-item collection. */
  productPreview?: (Omit<InvoiceItem, 'product'> & { product?: Pick<Product, 'imageUrl'> | null })[];
  productCount?: number;
  payments?: InvoicePayment[];
}

export type QuoteStatus =
  | 'DRAFT'
  | 'SENT'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'CONVERTED';

export interface QuotePdfVersionSummary {
  version: number;
  savedAt: string;
}

export interface QuoteItem {
  id: string;
  productId?: string | null;
  name?: string | null;
  description: string;
  imageUrl?: string | null;
  quantity: string | number;
  unitPrice: string | number;
  taxRate: string | number;
  amount: string | number;
  product?: Product | null;
}

export interface Quote {
  id: string;
  organizationId: string;
  customerId: string;
  number: string;
  status: QuoteStatus;
  issueDate: string;
  validUntil?: string | null;
  currency: string;
  subtotal: string | number;
  taxAmount: string | number;
  /** Quote VAT percent (5 = 5%). */
  taxRate?: string | number;
  shipping: string | number;
  discount: string | number;
  total: string | number;
  shippingMethod?: 'AIR' | 'SEA' | 'LOCAL' | null;
  shippingTerms?: 'DDP' | 'LCL' | 'LOCAL' | null;
  shippingFromCountry?: string | null;
  shippingToCountry?: string | null;
  notes?: string | null;
  convertedInvoiceId?: string | null;
  portalVisible?: boolean;
  createdAt: string;
  updatedAt: string;
  customer?: Customer;
  items?: QuoteItem[];
}

export type OperatingExpenseCategory = 'EMPLOYEE' | 'OFFICE' | 'MARKETING' | 'NON_INVOICE_CUSTOMER' | 'DROPSHIPPING_ORDER';
export interface OperatingExpense {
  id: string;
  category: OperatingExpenseCategory;
  description: string;
  payee?: string | null;
  reference?: string | null;
  notes?: string | null;
  expenseDate: string;
  currency: string;
  amount: number;
}
export type CreateOperatingExpenseInput = Omit<OperatingExpense, 'id'>;
export interface ExpenseSummary {
  id: string;
  number: string;
  status: InvoiceStatus;
  issueDate: string;
  dueDate?: string | null;
  currency: string;
  revenue: number;
  customerShipping?: number;
  shippingCost?: number;
  totalCost: number;
  /** Purchase VAT, on top of totalCost. */
  inputTaxAmount?: number;
  profit: number;
  customer?: { id: string; name: string } | null;
  vendor?: { id: string; name: string } | null;
}

export interface ExpenseDetail extends Invoice {
  costRateCurrency?: string | null;
  costRateCny?: string | number | null;
  revenue: number;
  customerShipping: number;
  shippingCost: number;
  shippingCostCny?: number;
  itemsCost: number;
  totalCost: number;
  shippingProfit: number;
  profit: number;
  marginPercent: number;
}

export interface VatReturnLine {
  id: string;
  number: string;
  issueDate: string;
  status: string;
  currency: string;
  partyName: string;
  taxRate: number;
  vatAmount: number;
  vatAmountAed: number;
  href: string;
  netAmount?: number;
  netAmountAed?: number;
  purchaseCost?: number;
  vendorTrn?: string | null;
  recoverable?: boolean;
}

export interface VatSalesSummary {
  invoiceCount: number;
  salesWithVatAed: number;
  salesWithoutVatAed: number;
  outputVatAed: number;
  netVatAed: number;
}

export interface VatReturnReport {
  currency: 'AED';
  companyTrn: string | null;
  taxConfig: {
    vatRegistered?: boolean;
    filingFrequency?: 'quarterly' | 'monthly';
    defaultEmirate?: string;
  };
  period: { from: string; to: string; filingDueDate: string };
  boxes: {
    box1: {
      label: string;
      emirate: string | null;
      amountExVat: number;
      vatAmount: number;
    };
    box9: {
      label: string;
      vatAmount: number;
      nonRecoverableVatAmount: number;
    };
    box12: { label: string; vatAmount: number };
    box13: { label: string; vatAmount: number };
    box14: {
      label: string;
      vatAmount: number;
      payable: boolean;
      netVat: number;
    };
  };
  totals: {
    standardRatedSuppliesAed: number;
    outputVatAed: number;
    recoverableInputVatAed: number;
    nonRecoverableInputVatAed: number;
    netVatAed: number;
  };
  counts: { salesInvoices: number; purchaseExpenses: number };
  outputLines: VatReturnLine[];
  inputLines: VatReturnLine[];
  salesBasis: { issued: VatSalesSummary; paid: VatSalesSummary };
  issuedLines: VatReturnLine[];
  unconvertedCount: number;
  emaraTaxUrl: string;
  notes: string[];
}

function buildQuery(params?: Record<string, string | number | undefined>) {
  const normalized = { page: 1, ...(params ?? {}) };
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(normalized)) {
    if (value !== undefined) search.set(key, String(value));
  }
  return `?${search.toString()}`;
}

export interface OrganizationBranding {
  tagline?: string;
  address?: {
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    country?: string;
  };
  phone?: string;
  email?: string;
  website?: string;
  instagramUrl?: string;
  /** Company Tax Registration Number */
  trn?: string;
  bankName?: string;
  accountName?: string;
  accountNumber?: string;
  /** Promotional banner image shown at the bottom of invoice PDFs */
  invoiceBanner?: string;
  /** Company stamp / authorized signature shown left of invoice totals */
  invoiceSignature?: string;
  /** Up to four 300×300 New Offers images on invoices */
  invoiceOffer1?: string;
  invoiceOffer2?: string;
  invoiceOffer3?: string;
  invoiceOffer4?: string;
  /** Hex accent color for invoice print / PDF (e.g. #DC2626) */
  invoiceAccent?: string;
  /** When true (default), show uploaded company logo on invoices */
  showInvoiceLogo?: boolean;
  whatsappAutoOnboarding?: boolean;
  portalAnnouncementEnabled?: boolean;
  portalAnnouncement?: string;
  portalAnnouncementSpeed?: number;
}

export interface OrgMember {
  id: string;
  role: Role;
  permissions?: unknown;
  joinedAt?: string;
  invitedAt?: string | null;
  user: { id: string; name: string | null; email: string };
}

export interface PendingInvite {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  expiresAt: string;
  createdAt: string;
}

export interface TeamList {
  members: OrgMember[];
  pendingInvites: PendingInvite[];
  seatLimit: number;
  seatCount: number;
}

export interface InvitePreview {
  organizationId: string;
  organizationName: string;
  email: string;
  name: string | null;
  role: Role;
  expiresAt: string;
  inviterName: string | null;
}

export interface InviteResult {
  status: 'added' | 'invited' | 'created';
  member?: OrgMember;
  invite?: PendingInvite;
  inviteUrl?: string;
  emailDelivered?: boolean;
  temporaryPassword?: string;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  logo?: string | null;
  role?: string;
  settings?: {
    currency: string;
    costCurrency?: string;
    dashboardCurrency?: string;
    fxEnabled?: boolean;
    timezone: string;
    branding?: OrganizationBranding;
    fxRates?: Record<string, number>;
    taxConfig?: {
      vatRegistered?: boolean;
      filingFrequency?: 'quarterly' | 'monthly';
      defaultEmirate?: string;
    };
  };
}

export const api = {
  auth: {
    register: async (data: {
      name: string;
      email: string;
      password: string;
      inviteToken?: string;
    }) => {
      if (typeof window !== 'undefined') {
        return browserJsonRequest('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });
      }
      return apiFetch('/auth/register', { method: 'POST', body: JSON.stringify(data) });
    },
    login: (data: { email: string; password: string }) =>
      apiFetch<{ user: { id: string; email: string; name: string; isSuperAdmin?: boolean }; token: string }>(
        '/auth/login',
        { method: 'POST', body: JSON.stringify(data) },
      ),
    forgotPassword: async (data: { email: string }) => {
      if (typeof window !== 'undefined') {
        return browserJsonRequest<{ message: string }>('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });
      }
      return apiFetch<{ message: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },
    resetPassword: async (data: { token: string; password: string }) => {
      if (typeof window !== 'undefined') {
        return browserJsonRequest<{ message: string }>('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });
      }
      return apiFetch<{ message: string }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify(data),
      });
    },
    bootstrap: () =>
      apiFetch<{ user: { id: string; email: string; name: string; isSuperAdmin?: boolean }; token: string }>(
        '/auth/bootstrap',
        { method: 'POST', body: JSON.stringify({}) },
      ),
    me: (token: string) =>
      apiFetch<{ id: string; email: string; name: string; isSuperAdmin?: boolean }>('/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
      }),
  },
  organizations: {
    list: (token: string) => apiFetch<Organization[]>('/organizations', { token }),
    get: (token: string, id: string) => apiFetch<Organization>(`/organizations/${id}`, { token }),
    create: (
      token: string,
      data: {
        name: string;
        slug: string;
        currency?: string;
        timezone?: string;
        logo?: string | null;
        branding?: OrganizationBranding;
      },
    ) => {
      if (isBrowserHostedApp()) {
        return thenClearOrganizations(browserJsonRequest<Organization>('/api/organizations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        }));
      }
      return thenClearOrganizations(apiFetch<Organization>('/organizations', { method: 'POST', body: JSON.stringify(data), token }));
    },
    update: (
      token: string,
      organizationId: string,
      id: string,
      data: UpdateOrganizationInput,
    ) => {
      if (isBrowserHostedApp()) {
        return thenClearOrganizations(browserJsonRequest<Organization>(`/api/organizations/${id}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-organization-id': organizationId,
          },
          body: JSON.stringify(data),
        }));
      }
      return thenClearOrganizations(apiFetch<Organization>(`/organizations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
        token,
        organizationId,
      }));
    },
    members: (token: string, organizationId: string) =>
      apiFetch<TeamList>(`/organizations/${organizationId}/members`, {
        token,
        organizationId,
      }),
    invite: (token: string, organizationId: string, data: InviteMemberInput) =>
      apiFetch<InviteResult>(`/organizations/${organizationId}/members`, {
        method: 'POST',
        body: JSON.stringify(data),
        token,
        organizationId,
      }),
    updateMemberRole: (
      token: string,
      organizationId: string,
      memberId: string,
      data: UpdateMemberRoleInput,
    ) =>
      apiFetch<OrgMember>(`/organizations/${organizationId}/members/${memberId}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
        token,
        organizationId,
      }),
    updateTradeAccess: (token: string, organizationId: string, memberId: string, module: 'trade.exporter1.access' | 'trade.exporter2.access', enabled: boolean) =>
      apiFetch<OrgMember>(`/organizations/${organizationId}/members/${memberId}/trade-access`, {
        method: 'PATCH', token, organizationId, body: JSON.stringify({ module, enabled }),
      }),
    removeMember: (token: string, organizationId: string, memberId: string) =>
      apiFetch<{ ok: boolean }>(`/organizations/${organizationId}/members/${memberId}`, {
        method: 'DELETE',
        token,
        organizationId,
      }),
    cancelInvite: (token: string, organizationId: string, inviteId: string) =>
      apiFetch<{ ok: boolean }>(`/organizations/${organizationId}/invites/${inviteId}`, {
        method: 'DELETE',
        token,
        organizationId,
      }),
  },
  invites: {
    preview: (token: string) => apiFetch<InvitePreview>(`/invites/${token}`),
    accept: (accessToken: string, inviteToken: string) =>
      thenClearOrganizations(apiFetch<{ organizationId: string; organizationName: string; role: string }>(
        `/invites/${inviteToken}/accept`,
        { method: 'POST', token: accessToken },
      )),
  },
  search: {
    query: (token: string, organizationId: string, q: string) =>
      apiFetch<WorkspaceSearchResponse>(`/search?q=${encodeURIComponent(q)}`, {
        token,
        organizationId,
      }),
  },
  dashboard: {
    metrics: (token: string, organizationId: string) =>
      apiFetch<{
        revenue: number;
        expenses: number;
        profit: number;
        outstanding: number;
        cashFlow: number;
        currency: string;
        revenueCny?: number;
        expensesCny?: number;
        profitCny?: number;
        outstandingCny?: number;
        cashFlowCny?: number;
        period: string;
        counts: { customers: number; products: number };
      }>('/dashboard/metrics', { token, organizationId }),
  },
  reports: {
    vat: (
      token: string,
      organizationId: string,
      params?: { from?: string; to?: string },
    ) =>
      apiFetch<VatReturnReport>(
        `/reports/vat${buildQuery(params as Record<string, string | number | undefined>)}`,
        { token, organizationId },
      ),
  },
  customers: {
    getWallet: (token: string, organizationId: string, id: string) =>
      apiFetch<CustomerWalletBalance>(`/customers/${id}/wallet`, { token, organizationId }),
    updateWallet: (token: string, organizationId: string, id: string, data: { balance: number; currency: string }) =>
      apiFetch<CustomerWalletBalance>(`/customers/${id}/wallet`, { method: 'PATCH', token, organizationId, body: JSON.stringify(data) }),
    sendWelcome: (token: string, organizationId: string, id: string) =>
      apiFetch<{ status: 'accepted' | 'failed' }>(`/customers/${id}/whatsapp-welcome`, { method: 'POST', token, organizationId, body: JSON.stringify({ consent: true }) }),
    remove: (token: string, organizationId: string, id: string) =>
      apiFetch<Customer>(`/customers/${id}`, { method: 'DELETE', token, organizationId }),
    suggestDropshipperNumber: (token: string, organizationId: string) =>
      apiFetch<{ number: string | null }>('/customers/next-dropshipper-number', { token, organizationId }),
    list: (token: string, organizationId: string, params?: { page?: number; limit?: number }) =>
      apiFetch<PaginatedResult<Customer>>(
        `/customers${buildQuery(params)}`,
        { token, organizationId },
      ),
    get: (token: string, organizationId: string, id: string) =>
      apiFetch<Customer>(`/customers/${id}`, { token, organizationId }),
    activity: (token: string, organizationId: string, id: string) =>
      apiFetch<{
        balances: Array<{ currency: string; balanceDue: number; invoiceCount: number }>;
        quotes: Array<{
          id: string;
          number: string;
          status: QuoteStatus;
          total: string | number;
          currency: string;
          validUntil?: string | null;
          issueDate: string;
        }>;
        quoteCount: number;
      }>(`/customers/${id}/activity`, { token, organizationId }),
    create: (
      token: string,
      organizationId: string,
      data: {
        name: string;
        customerTier?: CustomerTier | null;
        isDropshipper?: boolean;
        dropshipperNumber?: string;
        dropshipperPrefix?: string;
        email?: string | null;
        phone?: string | null;
        currency?: string;
        taxId?: string | null;
        notes?: string | null;
        address?: Customer['address'];
      },
    ) =>
      apiFetch<Customer>('/customers', {
        method: 'POST',
        body: JSON.stringify(data),
        token,
        organizationId,
      }),
    update: (
      token: string,
      organizationId: string,
      id: string,
      data: Partial<{
        name: string;
        customerTier?: CustomerTier | null;
        leadSource?: LeadSource | null;
        isDropshipper?: boolean;
        dropshipperNumber?: string;
        dropshipperPrefix?: string;
        email?: string | null;
        phone?: string | null;
        currency?: string;
        taxId?: string | null;
        notes?: string | null;
        address?: Customer['address'];
      }>,
    ) =>
      apiFetch<Customer & {whatsappMembershipStatus?:string}>(`/customers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
        token,
        organizationId,
      }),
  },
  customerNdas: {
    listAll: (token: string, organizationId: string) =>
      apiFetch<CustomerNdaRecord[]>('/customer-ndas', { token, organizationId }),
    listForCustomer: (token: string, organizationId: string, customerId: string) =>
      apiFetch<CustomerNdaRecord[]>(`/customers/${encodeURIComponent(customerId)}/ndas`, { token, organizationId }),
    create: (token: string, organizationId: string, customerId: string) =>
      apiFetch<CustomerNdaRecord>(`/customers/${encodeURIComponent(customerId)}/ndas`, { method: 'POST', token, organizationId }),
    send: (token: string, organizationId: string, customerId: string, ndaId: string, consent: boolean) =>
      apiFetch<{ state: string; signingUrl?: string }>(`/customers/${encodeURIComponent(customerId)}/ndas/${encodeURIComponent(ndaId)}/send`, {
        method: 'POST', token, organizationId, body: JSON.stringify({ consent }),
      }),
    resend: (token: string, organizationId: string, customerId: string, ndaId: string, consent: boolean) =>
      apiFetch<{ state: string; signingUrl?: string }>(`/customers/${encodeURIComponent(customerId)}/ndas/${encodeURIComponent(ndaId)}/resend`, {
        method: 'POST', token, organizationId, body: JSON.stringify({ consent }),
      }),
    cancel: (token: string, organizationId: string, customerId: string, ndaId: string) =>
      apiFetch<{ cancelled: boolean }>(`/customers/${encodeURIComponent(customerId)}/ndas/${encodeURIComponent(ndaId)}/cancel`, {
        method: 'POST', token, organizationId,
      }),
    download: (token: string, organizationId: string, customerId: string, ndaId: string) =>
      apiFetchBlob(`/customers/${encodeURIComponent(customerId)}/ndas/${encodeURIComponent(ndaId)}/download`, { token, organizationId }),
  },
  vendors: {
    list: (token: string, organizationId: string, params?: { page?: number; limit?: number }) =>
      apiFetch<PaginatedResult<Vendor>>(
        `/vendors${buildQuery(params)}`,
        { token, organizationId },
      ),
    get: (token: string, organizationId: string, id: string) =>
      apiFetch<Vendor>(`/vendors/${id}`, { token, organizationId }),
    create: (
      token: string,
      organizationId: string,
      data: {
        name: string;
        email?: string | null;
        phone?: string | null;
        currency?: string;
        taxId?: string | null;
        notes?: string | null;
        address?: Vendor['address'];
      },
    ) =>
      apiFetch<Vendor>('/vendors', {
        method: 'POST',
        body: JSON.stringify(data),
        token,
        organizationId,
      }),
    update: (
      token: string,
      organizationId: string,
      id: string,
      data: Partial<{
        name: string;
        email?: string | null;
        phone?: string | null;
        currency?: string;
        taxId?: string | null;
        notes?: string | null;
        address?: Vendor['address'];
      }>,
    ) =>
      apiFetch<Vendor>(`/vendors/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
        token,
        organizationId,
      }),
  },
  products: {
    list: (token: string, organizationId: string, params?: { page?: number; limit?: number }) =>
      apiFetch<PaginatedResult<Product>>(
        `/products${buildQuery(params)}`,
        { token, organizationId },
      ),
    get: (token: string, organizationId: string, id: string) =>
      apiFetch<Product>(`/products/${id}`, { token, organizationId }),
    create: (
      token: string,
      organizationId: string,
      data: {
        name: string;
        description?: string | null;
        sku?: string | null;
        imageUrl?: string | null;
        unitPrice: number;
        currency?: string;
        taxRate?: number;
      },
    ) =>
      apiFetch<Product>('/products', {
        method: 'POST',
        body: JSON.stringify(data),
        token,
        organizationId,
      }),
    update: (
      token: string,
      organizationId: string,
      id: string,
      data: Partial<{
        name: string;
        description?: string | null;
        sku?: string | null;
        imageUrl?: string | null;
        unitPrice: number;
        currency?: string;
        taxRate?: number;
      }>,
    ) =>
      apiFetch<Product>(`/products/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
        token,
        organizationId,
      }),
  },
  inventory: {
    summary: (token: string, organizationId: string) =>
      apiFetch<InventorySummary>('/inventory/summary', { token, organizationId }),
    list: (
      token: string,
      organizationId: string,
      params?: { page?: number; limit?: number; lowStockOnly?: boolean; q?: string },
    ) =>
      apiFetch<PaginatedResult<Product>>(
        `/inventory${buildQuery({
          page: params?.page,
          limit: params?.limit,
          q: params?.q,
          lowStockOnly: params?.lowStockOnly ? 'true' : undefined,
        })}`,
        { token, organizationId },
      ),
    get: (token: string, organizationId: string, productId: string) =>
      apiFetch<InventoryItemDetail>(`/inventory/${productId}`, { token, organizationId }),
    update: (
      token: string,
      organizationId: string,
      productId: string,
      data: { trackInventory?: boolean; reorderLevel?: number; unitCost?: number },
    ) =>
      apiFetch<Product>(`/inventory/${productId}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
        token,
        organizationId,
      }),
    adjust: (
      token: string,
      organizationId: string,
      productId: string,
      data: {
        quantityChange: number;
        type?: 'ADJUSTMENT' | 'RECEIVE' | 'SALE' | 'RETURN';
        note?: string;
      },
    ) =>
      apiFetch<{ product: Product; movement: StockMovement }>(
        `/inventory/${productId}/adjust`,
        {
          method: 'POST',
          body: JSON.stringify(data),
          token,
          organizationId,
        },
      ),
  },
  invoices: {
    staffDropshippers: (token:string, organizationId:string) => apiFetch<StaffDropshipper[]>('/invoices/dropshippers',{token,organizationId}),
    staffDropshipperOrders: (token:string,organizationId:string,params:{customerId:string;page:number;search?:string}) => apiFetch<PaginatedResult<StaffDropshipperOrder>>(`/invoices/dropshipper-orders${buildQuery(params)}`,{token,organizationId}),
    telegramNotificationStatus:(token:string,organizationId:string,id:string)=>apiFetch<{state:string;eligible:boolean;errorCode?:number}>(`/invoices/${encodeURIComponent(id)}/telegram-notification`,{token,organizationId}),
    sendTelegramNotification:(token:string,organizationId:string,id:string)=>apiFetch<{state:string;eligible:boolean;errorCode?:number}>(`/invoices/${encodeURIComponent(id)}/telegram-notification`,{token,organizationId,method:'POST',body:JSON.stringify({})}),
    qcNotificationStatus: (token: string, organizationId: string, id: string) => apiFetch<{state:string;phone:string;eligible:boolean;attemptedAt:string|null}>(`/invoices/${encodeURIComponent(id)}/qc-notification`,{token,organizationId}),
    sendQcNotification: (token:string,organizationId:string,id:string,phone:string) => apiFetch<{state:string}>(`/invoices/${encodeURIComponent(id)}/qc-notification`,{method:'POST',token,organizationId,body:JSON.stringify({consent:true,phone})}),
    warehouseNotificationStatus: (token: string, organizationId: string, id: string) => apiFetch<{ state: string; phone: string; eligible: boolean; attemptedAt: string | null }>(`/invoices/${encodeURIComponent(id)}/warehouse-notification`, { token, organizationId }),
    sendWarehouseNotification: (token: string, organizationId: string, id: string, phone: string) => apiFetch<{state: string}>(`/invoices/${encodeURIComponent(id)}/warehouse-notification`, { method: 'POST', token, organizationId, body: JSON.stringify({ consent: true, phone }) }),
    list: (
      token: string,
      organizationId: string,
      params?: {
        page?: number;
        limit?: number;
        fulfillmentStatus?: string;
        sort?: string;
        listFilter?: string;
        customerId?: string;
        dropshippingPartner?: 'true';
      },
    ) =>
      apiFetch<PaginatedResult<Invoice>>(
        `/invoices${buildQuery(params)}`,
        { token, organizationId },
      ),
    get: (token: string, organizationId: string, id: string) =>
      apiFetch<Invoice>(`/invoices/${id}`, { token, organizationId }),
    nextNumber: (token: string, organizationId: string) =>
      apiFetch<{ number: string }>('/invoices/next-number', { token, organizationId }),
    create: (token: string, organizationId: string, data: CreateInvoiceInput) => {
      const discount = Number.isFinite(data.discount) ? data.discount! : 0;
      const shipping = Number.isFinite(data.shipping) ? data.shipping! : 0;
      const taxRate = Number.isFinite(data.taxRate) ? data.taxRate! : 0;
      const dueDate = data.dueDate && data.dueDate !== '' ? data.dueDate : null;

      return apiFetch<Invoice>('/invoices', {
        method: 'POST',
        body: JSON.stringify({
          customerId: data.customerId,
          number: data.number?.trim() || undefined,
          clientRequestId: data.clientRequestId || undefined,
          issueDate: data.issueDate,
          dueDate,
          currency: data.currency,
          notes: data.notes || null,
          discount,
          shipping,
          taxRate,
          shippingMethod: data.shippingMethod ?? null,
          shippingTerms: data.shippingTerms ?? null,
          shippingFromCountry: data.shippingFromCountry?.trim() || null,
          shippingToCountry: data.shippingToCountry?.trim() || null,
          dropshippingPartner: data.dropshippingPartner ?? false,
          partnerOrderNumber: data.partnerOrderNumber?.trim() || null,
          endRecipientName: data.endRecipientName?.trim() || null,
          endRecipientAddress: data.endRecipientAddress?.trim() || null,
          shipmentCarrier: data.shipmentCarrier?.trim() || null,
          shipmentWeightKg: data.shipmentWeightKg ?? null,
          shipmentContact: data.dropshippingPartner ? data.shipmentContact ?? null : null,
          shipmentTrackingCode: data.shipmentTrackingCode?.trim() || null,
          items: toApiLineItems(data.items),
        }),
        token,
        organizationId,
      });
    },
    update: async (token: string, organizationId: string, id: string, data: UpdateInvoiceInput) => {
      if (data.qcPhotos?.length && Object.entries(data).every(([key,value]) => key === 'qcPhotos' || value === undefined)) {
        const saved = await apiFetch<Invoice & {qcUploadSaved?: boolean; qcPhotosAdded?: number}>(`/invoices/${encodeURIComponent(id)}/qc-photos`, {
          method: 'POST', body: JSON.stringify({photos:data.qcPhotos}), token, organizationId,
        });
        if (saved.qcUploadSaved !== true || typeof saved.qcPhotoCount !== 'number' || saved.qcPhotoCount < new Set(data.qcPhotos).size) {
          throw new Error('The server did not confirm the QC photo upload. Your selected files have been kept; please retry.');
        }
        return saved;
      }
      return apiFetch<Invoice>(`/invoices/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...data,
          items: data.items ? toApiLineItems(data.items) : undefined,
        }),
        token,
        organizationId,
      });
    },
    delete: (token: string, organizationId: string, id: string) =>
      apiFetch<{ deleted: boolean }>(`/invoices/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        token,
        organizationId,
      }),
    markAsUnpaid: (token: string, organizationId: string, id: string, expectedPaid: number) =>
      apiFetch<Invoice>(`/invoices/${encodeURIComponent(id)}/mark-unpaid`, {
        method: 'POST', token, organizationId, body: JSON.stringify({ expectedPaid }),
      }),
    markAsSent: (token: string, organizationId: string, id: string) =>
      apiFetch<{ status: 'SENT' }>(`/invoices/${encodeURIComponent(id)}/mark-sent`, {
        method: 'POST', token, organizationId,
      }),
    convert: (token: string, organizationId: string, id: string) =>
      apiFetch<{ quote: Quote }>(`/invoices/${id}/convert`, {
        method: 'POST',
        token,
        organizationId,
      }),
    cancelOrder: (token: string, organizationId: string, id: string) =>
      apiFetch<Invoice>(`/invoices/${id}/cancel`, {
        method: 'POST',
        token,
        organizationId,
      }),
    reopenOrder: (token: string, organizationId: string, id: string) =>
      apiFetch<Invoice>(`/invoices/${id}/reopen`, {
        method: 'POST',
        token,
        organizationId,
      }),
    recordPayment: (
      token: string,
      organizationId: string,
      id: string,
      data: {
        amount: number;
        walletAmount?: number;
        walletRequestId?: string;
        paidAt?: string | null;
        method?: Exclude<PaymentMethod, 'WALLET'>;
        note?: string | null;
      },
    ) =>
      apiFetch<Invoice>(`/invoices/${id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: data.amount,
          walletAmount: data.walletAmount,
          walletRequestId: data.walletRequestId,
          paidAt: data.paidAt || undefined,
          method: data.method,
          note: data.note || undefined,
        }),
        token,
        organizationId,
      }),
    correctPayment: (token: string, organizationId: string, invoiceId: string, paymentId: string, data: { amount: number; paidAt?: string; method?: PaymentMethod; note?: string }) =>
      apiFetch<Invoice>(`/invoices/${invoiceId}/payments/${paymentId}`, { method: 'PATCH', token, organizationId, body: JSON.stringify(data) }),
    voidPayment: (token: string, organizationId: string, invoiceId: string, paymentId: string) =>
      apiFetch<Invoice>(`/invoices/${invoiceId}/payments/${paymentId}/void`, {
        method: 'POST',
        token,
        organizationId,
      }),
  },
  quotes: {
    list: (token: string, organizationId: string, params?: { page?: number; limit?: number }) =>
      apiFetch<PaginatedResult<Quote>>(
        `/quotes${buildQuery(params)}`,
        { token, organizationId },
      ),
    get: (token: string, organizationId: string, id: string) =>
      apiFetch<Quote>(`/quotes/${id}`, { token, organizationId }),
    listPdfVersions: (token: string, organizationId: string, id: string) =>
      apiFetch<QuotePdfVersionSummary[]>(`/quotes/${id}/pdf-versions`, { token, organizationId }),
    getPdfVersion: (token: string, organizationId: string, id: string, version: number) =>
      apiFetch<{ quote: Quote; organization: Organization }>(`/quotes/${id}/pdf-versions/${version}`, { token, organizationId }),
    nextNumber: (token: string, organizationId: string) =>
      apiFetch<{ number: string }>('/quotes/next-number', { token, organizationId }),
    create: (token: string, organizationId: string, data: CreateQuoteInput, options?: { portalVisible?: boolean; rfqId?: string }) => {
      const discount = Number.isFinite(data.discount) ? data.discount! : 0;
      const shipping = Number.isFinite(data.shipping) ? data.shipping! : 0;
      const taxRate = Number.isFinite(data.taxRate) ? data.taxRate! : 0;
      const validUntil = data.validUntil && data.validUntil !== '' ? data.validUntil : null;

      return apiFetch<Quote>('/quotes', {
        method: 'POST',
        body: JSON.stringify({
          customerId: data.customerId,
          portalVisible: options?.portalVisible,
          rfqId: options?.rfqId,
          number: data.number?.trim() || undefined,
          issueDate: data.issueDate,
          validUntil,
          currency: data.currency,
          notes: data.notes || null,
          discount,
          shipping,
          taxRate,
          shippingMethod: data.shippingMethod ?? null,
          shippingTerms: data.shippingTerms ?? null,
          shippingFromCountry: data.shippingFromCountry?.trim() || null,
          shippingToCountry: data.shippingToCountry?.trim() || null,
          items: toApiLineItems(data.items),
        }),
        token,
        organizationId,
      });
    },
    update: (token: string, organizationId: string, id: string, data: UpdateQuoteInput) =>
      apiFetch<Quote>(`/quotes/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...data,
          items: data.items ? toApiLineItems(data.items) : undefined,
        }),
        token,
        organizationId,
      }),
    setPortalVisibility: (token: string, organizationId: string, id: string, visible: boolean) =>
      apiFetch<{portalVisible: boolean}>(`/quotes/${id}/portal-visibility`, { method: 'PATCH', body: JSON.stringify({visible}), token, organizationId }),
    delete: (token: string, organizationId: string, id: string) =>
      apiFetch<{deleted: boolean}>(`/quotes/${id}`, { method: 'DELETE', token, organizationId }),
    convert: (token: string, organizationId: string, id: string) =>
      apiFetch<{ quote: Quote; invoice: Invoice }>(`/quotes/${id}/convert`, {
        method: 'POST',
        token,
        organizationId,
      }),
  },
  expenses: {
    list: (token: string, organizationId: string, params?: { page?: number; limit?: number; search?: string; vendorOnly?: 'true' }) =>
      apiFetch<PaginatedResult<ExpenseSummary>>(
        `/expenses${buildQuery(params)}`,
        { token, organizationId },
      ),
    listOperating: (token: string, organizationId: string, params?: { page?: number; limit?: number; category?: OperatingExpenseCategory; search?: string }) =>
      apiFetch<PaginatedResult<OperatingExpense>>(`/expenses/operating${buildQuery(params)}`, { token, organizationId }),
    createOperating: (token: string, organizationId: string, data: CreateOperatingExpenseInput) =>
      apiFetch<OperatingExpense>('/expenses/operating', { token, organizationId, method: 'POST', body: JSON.stringify(data) }),
    updateOperating: (token: string, organizationId: string, id: string, data: CreateOperatingExpenseInput) =>
      apiFetch<OperatingExpense>(`/expenses/operating/${encodeURIComponent(id)}`, { token, organizationId, method: 'PATCH', body: JSON.stringify(data) }),
    get: (token: string, organizationId: string, id: string) =>
      apiFetch<ExpenseDetail>(`/expenses/${id}`, { token, organizationId }),
    create: (token: string, organizationId: string, data: CreateExpenseInput) =>
      apiFetch<ExpenseDetail>('/expenses', {
        method: 'POST',
        body: JSON.stringify(data),
        token,
        organizationId,
      }),
    updateCosts: (
      token: string,
      organizationId: string,
      id: string,
      data: UpdateExpenseCostsInput,
    ) =>
      apiFetch<ExpenseDetail>(`/expenses/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
        token,
        organizationId,
      }),
  },
};
