export const APP_NAME = 'SoloFlow';
export const APP_DESCRIPTION = 'Simple accounting for solopreneurs';
export const BRAND_COLOR = '#E40046';
export const BRAND_COLOR_HOVER = '#C2003C';

export const API_VERSION = 'v1';
export const DEFAULT_CURRENCY = 'INR';
export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export const CURRENCIES = [
  { code: 'USD', name: 'US Dollar', symbol: '$' },
  { code: 'EUR', name: 'Euro', symbol: '€' },
  { code: 'GBP', name: 'British Pound', symbol: '£' },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥' },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥' },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹' },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$' },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'CA$' },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF' },
  { code: 'HKD', name: 'Hong Kong Dollar', symbol: 'HK$' },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$' },
  { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$' },
  { code: 'SEK', name: 'Swedish Krona', symbol: 'kr' },
  { code: 'NOK', name: 'Norwegian Krone', symbol: 'kr' },
  { code: 'DKK', name: 'Danish Krone', symbol: 'kr' },
  { code: 'PLN', name: 'Polish Zloty', symbol: 'zł' },
  { code: 'CZK', name: 'Czech Koruna', symbol: 'Kč' },
  { code: 'HUF', name: 'Hungarian Forint', symbol: 'Ft' },
  { code: 'RON', name: 'Romanian Leu', symbol: 'lei' },
  { code: 'BGN', name: 'Bulgarian Lev', symbol: 'лв' },
  { code: 'TRY', name: 'Turkish Lira', symbol: '₺' },
  { code: 'RUB', name: 'Russian Ruble', symbol: '₽' },
  { code: 'UAH', name: 'Ukrainian Hryvnia', symbol: '₴' },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED' },
  { code: 'SAR', name: 'Saudi Riyal', symbol: 'SAR' },
  { code: 'QAR', name: 'Qatari Riyal', symbol: 'QAR' },
  { code: 'OMR', name: 'Omani Rial', symbol: 'OMR' },
  { code: 'KWD', name: 'Kuwaiti Dinar', symbol: 'KWD' },
  { code: 'BHD', name: 'Bahraini Dinar', symbol: 'BD' },
  { code: 'ILS', name: 'Israeli Shekel', symbol: '₪' },
  { code: 'EGP', name: 'Egyptian Pound', symbol: 'E£' },
  { code: 'ZAR', name: 'South African Rand', symbol: 'R' },
  { code: 'NGN', name: 'Nigerian Naira', symbol: '₦' },
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh' },
  { code: 'GHS', name: 'Ghanaian Cedi', symbol: 'GH₵' },
  { code: 'MAD', name: 'Moroccan Dirham', symbol: 'MAD' },
  { code: 'TND', name: 'Tunisian Dinar', symbol: 'TND' },
  { code: 'BRL', name: 'Brazilian Real', symbol: 'R$' },
  { code: 'MXN', name: 'Mexican Peso', symbol: 'MX$' },
  { code: 'ARS', name: 'Argentine Peso', symbol: 'ARS' },
  { code: 'CLP', name: 'Chilean Peso', symbol: 'CLP' },
  { code: 'COP', name: 'Colombian Peso', symbol: 'COP' },
  { code: 'PEN', name: 'Peruvian Sol', symbol: 'S/' },
  { code: 'KRW', name: 'South Korean Won', symbol: '₩' },
  { code: 'TWD', name: 'New Taiwan Dollar', symbol: 'NT$' },
  { code: 'THB', name: 'Thai Baht', symbol: '฿' },
  { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM' },
  { code: 'IDR', name: 'Indonesian Rupiah', symbol: 'Rp' },
  { code: 'PHP', name: 'Philippine Peso', symbol: '₱' },
  { code: 'VND', name: 'Vietnamese Dong', symbol: '₫' },
  { code: 'PKR', name: 'Pakistani Rupee', symbol: '₨' },
  { code: 'BDT', name: 'Bangladeshi Taka', symbol: '৳' },
  { code: 'LKR', name: 'Sri Lankan Rupee', symbol: 'Rs' },
  { code: 'NPR', name: 'Nepalese Rupee', symbol: 'Rs' },
  { code: 'MMK', name: 'Myanmar Kyat', symbol: 'K' },
  { code: 'KHR', name: 'Cambodian Riel', symbol: '៛' },
  { code: 'LAK', name: 'Lao Kip', symbol: '₭' },
  { code: 'BND', name: 'Brunei Dollar', symbol: 'B$' },
  { code: 'MOP', name: 'Macanese Pataca', symbol: 'MOP$' },
  { code: 'AFN', name: 'Afghan Afghani', symbol: '؋' },
  { code: 'IRR', name: 'Iranian Rial', symbol: '﷼' },
  { code: 'IQD', name: 'Iraqi Dinar', symbol: 'IQD' },
  { code: 'JOD', name: 'Jordanian Dinar', symbol: 'JD' },
  { code: 'LBP', name: 'Lebanese Pound', symbol: 'L£' },
  { code: 'SYP', name: 'Syrian Pound', symbol: '£S' },
  { code: 'YER', name: 'Yemeni Rial', symbol: '﷼' },
  { code: 'GEL', name: 'Georgian Lari', symbol: '₾' },
  { code: 'AMD', name: 'Armenian Dram', symbol: '֏' },
  { code: 'AZN', name: 'Azerbaijani Manat', symbol: '₼' },
  { code: 'KZT', name: 'Kazakhstani Tenge', symbol: '₸' },
  { code: 'UZS', name: 'Uzbekistani Som', symbol: 'soʻm' },
  { code: 'BYN', name: 'Belarusian Ruble', symbol: 'Br' },
  { code: 'MDL', name: 'Moldovan Leu', symbol: 'L' },
  { code: 'RSD', name: 'Serbian Dinar', symbol: 'din' },
  { code: 'BAM', name: 'Bosnia-Herzegovina Mark', symbol: 'KM' },
  { code: 'MKD', name: 'Macedonian Denar', symbol: 'ден' },
  { code: 'ALL', name: 'Albanian Lek', symbol: 'L' },
  { code: 'ISK', name: 'Icelandic Krona', symbol: 'kr' },
  { code: 'HRK', name: 'Croatian Kuna', symbol: 'kn' },
  { code: 'XOF', name: 'West African CFA Franc', symbol: 'CFA' },
  { code: 'XAF', name: 'Central African CFA Franc', symbol: 'FCFA' },
  { code: 'XCD', name: 'East Caribbean Dollar', symbol: 'EC$' },
  { code: 'JMD', name: 'Jamaican Dollar', symbol: 'J$' },
  { code: 'TTD', name: 'Trinidad & Tobago Dollar', symbol: 'TT$' },
  { code: 'BBD', name: 'Barbadian Dollar', symbol: 'Bds$' },
  { code: 'BSD', name: 'Bahamian Dollar', symbol: 'B$' },
  { code: 'BZD', name: 'Belize Dollar', symbol: 'BZ$' },
  { code: 'GTQ', name: 'Guatemalan Quetzal', symbol: 'Q' },
  { code: 'HNL', name: 'Honduran Lempira', symbol: 'L' },
  { code: 'NIO', name: 'Nicaraguan Cordoba', symbol: 'C$' },
  { code: 'CRC', name: 'Costa Rican Colon', symbol: '₡' },
  { code: 'PAB', name: 'Panamanian Balboa', symbol: 'B/.' },
  { code: 'DOP', name: 'Dominican Peso', symbol: 'RD$' },
  { code: 'CUP', name: 'Cuban Peso', symbol: '$' },
  { code: 'UYU', name: 'Uruguayan Peso', symbol: '$U' },
  { code: 'PYG', name: 'Paraguayan Guarani', symbol: '₲' },
  { code: 'BOB', name: 'Bolivian Boliviano', symbol: 'Bs' },
  { code: 'VES', name: 'Venezuelan Bolivar', symbol: 'Bs.S' },
  { code: 'GYD', name: 'Guyanese Dollar', symbol: 'G$' },
  { code: 'SRD', name: 'Surinamese Dollar', symbol: '$' },
  { code: 'FJD', name: 'Fijian Dollar', symbol: 'FJ$' },
  { code: 'PGK', name: 'Papua New Guinean Kina', symbol: 'K' },
  { code: 'WST', name: 'Samoan Tala', symbol: 'WS$' },
  { code: 'TOP', name: 'Tongan Paʻanga', symbol: 'T$' },
  { code: 'VUV', name: 'Vanuatu Vatu', symbol: 'VT' },
  { code: 'SBD', name: 'Solomon Islands Dollar', symbol: 'SI$' },
  { code: 'MUR', name: 'Mauritian Rupee', symbol: '₨' },
  { code: 'SCR', name: 'Seychellois Rupee', symbol: '₨' },
  { code: 'MVR', name: 'Maldivian Rufiyaa', symbol: 'Rf' },
  { code: 'ETB', name: 'Ethiopian Birr', symbol: 'Br' },
  { code: 'TZS', name: 'Tanzanian Shilling', symbol: 'TSh' },
  { code: 'UGX', name: 'Ugandan Shilling', symbol: 'USh' },
  { code: 'RWF', name: 'Rwandan Franc', symbol: 'FRw' },
  { code: 'MZN', name: 'Mozambican Metical', symbol: 'MT' },
  { code: 'AOA', name: 'Angolan Kwanza', symbol: 'Kz' },
  { code: 'ZMW', name: 'Zambian Kwacha', symbol: 'ZK' },
  { code: 'BWP', name: 'Botswana Pula', symbol: 'P' },
  { code: 'NAD', name: 'Namibian Dollar', symbol: 'N$' },
  { code: 'MWK', name: 'Malawian Kwacha', symbol: 'MK' },
  { code: 'MGA', name: 'Malagasy Ariary', symbol: 'Ar' },
  { code: 'DZD', name: 'Algerian Dinar', symbol: 'DA' },
  { code: 'LYD', name: 'Libyan Dinar', symbol: 'LD' },
  { code: 'SDG', name: 'Sudanese Pound', symbol: 'SDG' },
  { code: 'SOS', name: 'Somali Shilling', symbol: 'Sh' },
  { code: 'DJF', name: 'Djiboutian Franc', symbol: 'Fdj' },
  { code: 'ERN', name: 'Eritrean Nakfa', symbol: 'Nfk' },
  { code: 'CVE', name: 'Cape Verdean Escudo', symbol: '$' },
  { code: 'GMD', name: 'Gambian Dalasi', symbol: 'D' },
  { code: 'GNF', name: 'Guinean Franc', symbol: 'FG' },
  { code: 'SLL', name: 'Sierra Leonean Leone', symbol: 'Le' },
  { code: 'LRD', name: 'Liberian Dollar', symbol: 'L$' },
  { code: 'CDF', name: 'Congolese Franc', symbol: 'FC' },
  { code: 'STN', name: 'São Tomé Dobra', symbol: 'Db' },
  { code: 'KMF', name: 'Comorian Franc', symbol: 'CF' },
  { code: 'MRO', name: 'Mauritanian Ouguiya', symbol: 'UM' },
  { code: 'MRU', name: 'Mauritanian Ouguiya', symbol: 'UM' },
  { code: 'BTN', name: 'Bhutanese Ngultrum', symbol: 'Nu.' },
  { code: 'MNT', name: 'Mongolian Tugrik', symbol: '₮' },
  { code: 'KPW', name: 'North Korean Won', symbol: '₩' },
  { code: 'KGS', name: 'Kyrgyzstani Som', symbol: 'с' },
  { code: 'TJS', name: 'Tajikistani Somoni', symbol: 'SM' },
  { code: 'TMT', name: 'Turkmenistani Manat', symbol: 'm' },
  { code: 'XPF', name: 'CFP Franc', symbol: '₣' },
  { code: 'AWG', name: 'Aruban Florin', symbol: 'ƒ' },
  { code: 'ANG', name: 'Netherlands Antillean Guilder', symbol: 'ƒ' },
  { code: 'HTG', name: 'Haitian Gourde', symbol: 'G' },
  { code: 'KYD', name: 'Cayman Islands Dollar', symbol: 'CI$' },
  { code: 'BMD', name: 'Bermudian Dollar', symbol: 'BD$' },
  { code: 'FKP', name: 'Falkland Islands Pound', symbol: '£' },
  { code: 'GIP', name: 'Gibraltar Pound', symbol: '£' },
  { code: 'SHP', name: 'Saint Helena Pound', symbol: '£' },
  { code: 'SSP', name: 'South Sudanese Pound', symbol: '£' },
  { code: 'SZL', name: 'Swazi Lilangeni', symbol: 'E' },
  { code: 'LSL', name: 'Lesotho Loti', symbol: 'L' },
  { code: 'ZWL', name: 'Zimbabwean Dollar', symbol: 'Z$' },
] as const;

export const COMMON_TIMEZONES = [
  { value: 'Asia/Kolkata', label: 'India (IST)' },
  { value: 'Asia/Dubai', label: 'UAE (GST)' },
  { value: 'Asia/Riyadh', label: 'Saudi Arabia' },
  { value: 'Europe/London', label: 'UK (GMT)' },
  { value: 'America/New_York', label: 'US Eastern' },
  { value: 'America/Los_Angeles', label: 'US Pacific' },
  { value: 'UTC', label: 'UTC' },
] as const;

/** Recommended invoice PDF promotional banner dimensions (use PNG for sharp text) */
export const INVOICE_BANNER_SIZE = {
  width: 2400,
  height: 400,
  label: '2400 × 400 px',
} as const;

export const SHIPPING_METHODS = [
  { value: 'AIR', label: 'Air' },
  { value: 'SEA', label: 'Ship' },
  { value: 'LOCAL', label: 'Local Delivery' },
] as const;

export const SHIPPING_TERMS = [
  { value: 'DDP', label: 'DDP (Delivered Duty Paid)' },
  { value: 'LCL', label: 'LCL (Less than Container Load)' },
  { value: 'LOCAL', label: 'Local Delivery' },
] as const;

export type ShippingMethod = (typeof SHIPPING_METHODS)[number]['value'];
export type ShippingTerms = (typeof SHIPPING_TERMS)[number]['value'];

/** Customer-order fulfillment, in the order a merchant advances through them. */
export const FULFILLMENT_STATUS_VALUES = [
  'AWAITING_PAYMENT',
  'LOCAL_ORDERING_COMPLETED',
  'WAREHOUSE_RECEIVED',
  'QC_COMPLETED',
  'SHIPPED_TO_CHINA_CENTER',
  'SHIPPED_INTERNATIONAL',
  'CUSTOMER_RECEIVED',
  'ORDER_COMPLETED',
] as const;

export type FulfillmentStatus = (typeof FULFILLMENT_STATUS_VALUES)[number];

export const FULFILLMENT_STATUSES: { value: FulfillmentStatus; label: string }[] = [
  { value: 'AWAITING_PAYMENT', label: 'Awaiting payment' },
  { value: 'LOCAL_ORDERING_COMPLETED', label: 'Local ordering completed' },
  { value: 'WAREHOUSE_RECEIVED', label: 'Reached warehouse' },
  { value: 'QC_COMPLETED', label: 'QC completed' },
  { value: 'SHIPPED_TO_CHINA_CENTER', label: 'Shipped out to shipping center in China' },
  { value: 'SHIPPED_INTERNATIONAL', label: 'Went out international' },
  { value: 'CUSTOMER_RECEIVED', label: 'Customer received' },
  { value: 'ORDER_COMPLETED', label: 'Order completed' },
];

/** China / domestic tracking can be saved from this stage onward. */
export const LOCAL_TRACKING_STATUS: FulfillmentStatus = 'SHIPPED_TO_CHINA_CENTER';
/** International tracking can be saved from this stage onward. */
export const INTERNATIONAL_TRACKING_STATUS: FulfillmentStatus = 'SHIPPED_INTERNATIONAL';

export const TENANT_HEADER = 'x-organization-id';

export const ROLES = {
  OWNER: 'OWNER',
  ADMIN: 'ADMIN',
  MANAGER: 'MANAGER',
  ACCOUNTANT: 'ACCOUNTANT',
  SALES: 'SALES',
  EMPLOYEE: 'EMPLOYEE',
  CUSTOM: 'CUSTOM',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

/** Roles an owner/admin can assign when inviting (OWNER is not invitable). */
export const INVITABLE_ROLES = [
  ROLES.ADMIN,
  ROLES.MANAGER,
  ROLES.ACCOUNTANT,
  ROLES.SALES,
  ROLES.EMPLOYEE,
] as const;

export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  MANAGER: 'Manager',
  ACCOUNTANT: 'Accountant',
  SALES: 'Sales',
  EMPLOYEE: 'Employee',
  CUSTOM: 'Custom',
};

/** Soft cap for members + pending invites. Override with ORG_MEMBER_SOFT_LIMIT (>= 25). */
export const DEFAULT_MEMBER_SOFT_LIMIT = 50;

export const PERMISSIONS = {
  // Organization
  ORG_READ: 'org:read',
  ORG_UPDATE: 'org:update',
  ORG_DELETE: 'org:delete',
  ORG_MANAGE_MEMBERS: 'org:manage_members',
  ORG_MANAGE_SETTINGS: 'org:manage_settings',
  // Customers
  CUSTOMERS_READ: 'customers:read',
  CUSTOMERS_CREATE: 'customers:create',
  CUSTOMERS_UPDATE: 'customers:update',
  CUSTOMERS_DELETE: 'customers:delete',
  // Vendors
  VENDORS_READ: 'vendors:read',
  VENDORS_CREATE: 'vendors:create',
  VENDORS_UPDATE: 'vendors:update',
  VENDORS_DELETE: 'vendors:delete',
  // Products
  PRODUCTS_READ: 'products:read',
  PRODUCTS_CREATE: 'products:create',
  PRODUCTS_UPDATE: 'products:update',
  PRODUCTS_DELETE: 'products:delete',
  // Invoices
  INVOICES_READ: 'invoices:read',
  INVOICES_CREATE: 'invoices:create',
  INVOICES_UPDATE: 'invoices:update',
  INVOICES_DELETE: 'invoices:delete',
  INVOICES_SEND: 'invoices:send',
  // Quotes
  QUOTES_READ: 'quotes:read',
  QUOTES_CREATE: 'quotes:create',
  QUOTES_UPDATE: 'quotes:update',
  QUOTES_DELETE: 'quotes:delete',
  QUOTES_SEND: 'quotes:send',
  // Reports
  REPORTS_READ: 'reports:read',
  REPORTS_EXPORT: 'reports:export',
  // Inventory
  INVENTORY_READ: 'inventory:read',
  INVENTORY_UPDATE: 'inventory:update',
  INVENTORY_ADJUST: 'inventory:adjust',
  // Audit
  AUDIT_READ: 'audit:read',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  OWNER: Object.values(PERMISSIONS),
  ADMIN: Object.values(PERMISSIONS).filter((p) => p !== PERMISSIONS.ORG_DELETE),
  MANAGER: [
    PERMISSIONS.ORG_READ,
    PERMISSIONS.CUSTOMERS_READ,
    PERMISSIONS.CUSTOMERS_CREATE,
    PERMISSIONS.CUSTOMERS_UPDATE,
    PERMISSIONS.VENDORS_READ,
    PERMISSIONS.VENDORS_CREATE,
    PERMISSIONS.VENDORS_UPDATE,
    PERMISSIONS.PRODUCTS_READ,
    PERMISSIONS.PRODUCTS_CREATE,
    PERMISSIONS.PRODUCTS_UPDATE,
    PERMISSIONS.INVOICES_READ,
    PERMISSIONS.INVOICES_CREATE,
    PERMISSIONS.INVOICES_UPDATE,
    PERMISSIONS.INVOICES_SEND,
    PERMISSIONS.QUOTES_READ,
    PERMISSIONS.QUOTES_CREATE,
    PERMISSIONS.QUOTES_UPDATE,
    PERMISSIONS.QUOTES_SEND,
    PERMISSIONS.REPORTS_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_UPDATE,
    PERMISSIONS.INVENTORY_ADJUST,
  ],
  ACCOUNTANT: [
    PERMISSIONS.ORG_READ,
    PERMISSIONS.CUSTOMERS_READ,
    PERMISSIONS.VENDORS_READ,
    PERMISSIONS.PRODUCTS_READ,
    PERMISSIONS.INVOICES_READ,
    PERMISSIONS.INVOICES_CREATE,
    PERMISSIONS.INVOICES_UPDATE,
    PERMISSIONS.QUOTES_READ,
    PERMISSIONS.QUOTES_CREATE,
    PERMISSIONS.QUOTES_UPDATE,
    PERMISSIONS.REPORTS_READ,
    PERMISSIONS.REPORTS_EXPORT,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.AUDIT_READ,
  ],
  SALES: [
    PERMISSIONS.ORG_READ,
    PERMISSIONS.CUSTOMERS_READ,
    PERMISSIONS.CUSTOMERS_CREATE,
    PERMISSIONS.CUSTOMERS_UPDATE,
    PERMISSIONS.VENDORS_READ,
    PERMISSIONS.PRODUCTS_READ,
    PERMISSIONS.INVOICES_READ,
    PERMISSIONS.INVOICES_CREATE,
    PERMISSIONS.INVOICES_SEND,
    PERMISSIONS.QUOTES_READ,
    PERMISSIONS.QUOTES_CREATE,
    PERMISSIONS.QUOTES_SEND,
    PERMISSIONS.INVENTORY_READ,
  ],
  EMPLOYEE: [
    PERMISSIONS.ORG_READ,
    PERMISSIONS.CUSTOMERS_READ,
    PERMISSIONS.VENDORS_READ,
    PERMISSIONS.PRODUCTS_READ,
    PERMISSIONS.INVOICES_READ,
    PERMISSIONS.QUOTES_READ,
    PERMISSIONS.INVENTORY_READ,
  ],
  CUSTOM: [],
};

export const FEATURE_FLAGS = {
  INVOICING: 'invoicing',
  INVENTORY: 'inventory',
  PAYROLL: 'payroll',
  EXPENSES: 'expenses',
  BANKING: 'banking',
  REPORTS: 'reports',
  CRM: 'crm',
  PROJECTS: 'projects',
  TIME_TRACKING: 'time_tracking',
  MULTI_CURRENCY: 'multi_currency',
  CUSTOM_FIELDS: 'custom_fields',
  API_ACCESS: 'api_access',
  WEBHOOKS: 'webhooks',
} as const;

export type FeatureFlag = (typeof FEATURE_FLAGS)[keyof typeof FEATURE_FLAGS];

export const NAV_MODULES = [
  { key: 'dashboard', label: 'Dashboard', href: '/dashboard', enabled: true },
  { key: 'customers', label: 'Customers', href: '/customers', enabled: true },
  { key: 'vendors', label: 'Vendors', href: '/vendors', enabled: true },
  { key: 'products', label: 'Products', href: '/products', enabled: true },
  { key: 'invoices', label: 'Invoices', href: '/invoices', enabled: true },
  { key: 'quotes', label: 'Quotes', href: '/quotes', enabled: true },
  { key: 'projects', label: 'Projects', href: '/projects', enabled: true },
  { key: 'expenses', label: 'Expenses', href: '/expenses', enabled: true },
  { key: 'receipts', label: 'Receipts', href: '/receipts', enabled: true },
  { key: 'reports', label: 'Reports', href: '/reports', enabled: true },
  { key: 'inventory', label: 'Inventory', href: '/inventory', enabled: true },
  { key: 'settings', label: 'Company Details', href: '/settings', enabled: true },
  { key: 'team', label: 'Team', href: '/settings/team', enabled: true },
] as const;


/** Staff-managed sourcing project workflow. Kept separate from normal order fulfillment. */
export const PROJECT_STAGES = [
  'Contacted Sourcing Center',
  'Meeting scheduled',
  'Photos and logos received',
  'Analysis and product development',
  'Sample quotation prepared and sent',
  'Sample quotation agreed',
  'Sample invoice issued',
  'Sample invoice confirmed',
  'Payment received',
  'Sample production started',
  'Samples received at office',
  'Customer sample presentation',
  'Samples dispatched',
] as const;

export type ProjectStage = (typeof PROJECT_STAGES)[number];

export const PROJECT_MILESTONES = [
  { key: 'contactedDate', label: PROJECT_STAGES[0] },
  { key: 'meetingDate', label: PROJECT_STAGES[1] },
  { key: 'assetsReceivedDate', label: PROJECT_STAGES[2] },
  { key: 'analysisDate', label: PROJECT_STAGES[3] },
  { key: 'sampleQuotationDate', label: PROJECT_STAGES[4] },
  { key: 'sampleQuotationAgreedDate', label: PROJECT_STAGES[5] },
  { key: 'sampleInvoiceDate', label: PROJECT_STAGES[6] },
  { key: 'sampleInvoiceConfirmedDate', label: PROJECT_STAGES[7] },
  { key: 'paymentReceivedDate', label: PROJECT_STAGES[8] },
  { key: 'productionStartDate', label: PROJECT_STAGES[9] },
  { key: 'samplesReceivedDate', label: PROJECT_STAGES[10] },
  { key: 'presentationDate', label: PROJECT_STAGES[11] },
  { key: 'dispatchDate', label: PROJECT_STAGES[12] },
] as const;

export type ProjectMilestoneDateKey = (typeof PROJECT_MILESTONES)[number]['key'];

/** Map earlier project labels to the closest new milestone without rewriting existing records. */
export const LEGACY_PROJECT_STAGE_MAP: Record<string, ProjectStage> = {
  'Project created': 'Contacted Sourcing Center',
  'Designs received': 'Photos and logos received',
  'Sourcing in progress': 'Analysis and product development',
  'Products & pricing': 'Analysis and product development',
  'Quotation ready': 'Sample quotation prepared and sent',
  'Awaiting payment': 'Sample invoice issued',
  'Production in progress': 'Sample production started',
  'Quality control': 'Samples received at office',
  'Awaiting shipment': 'Customer sample presentation',
  'Shipped': 'Samples dispatched',
  'Project completed': 'Samples dispatched',
};

export function normalizeProjectStage(stage: string): ProjectStage {
  if ((PROJECT_STAGES as readonly string[]).includes(stage)) return stage as ProjectStage;
  return LEGACY_PROJECT_STAGE_MAP[stage] ?? PROJECT_STAGES[0];
}
