import { DROPSHIPPER_INVOICE_PDF_TITLE, type InvoicePdfVersion, usesBrandedInvoiceLayout } from '@/lib/invoice-version';
import {
  Defs,
  Document,
  Image,
  LinearGradient,
  Link,
  Page,
  Path,
  Rect,
  Stop,
  StyleSheet,
  Svg,
  Text,
  View,
} from '@react-pdf/renderer';
import { isDropshippingPartnerInvoice } from '@flowbooks/shared';
import type { ExpenseDetail, Invoice, Organization } from '@/lib/api';
import { formatCurrency } from '@/lib/utils';
import { parseStoredLineItem } from '@/lib/line-items';
import {
  formatAddressLines,
  invoiceAccentPalette,
  parseBranding,
  resolveImageSrcForPrint,
  shouldShowInvoiceLogo,
  type InvoiceAccentPalette,
} from '@/lib/organization-branding';
import type { LoadedPrintDocument } from '@/lib/print-pdf/document-types';
import {
  activePayments,
  invoiceAmountPaid,
  invoiceBalanceDue,
  paymentMethodLabel,
} from '@flowbooks/shared';

import { InvoiceBarcode } from './invoice-barcode';
import { getInvoiceShipTo } from './invoice-ship-to';
import { MobileInvoicePdf } from './mobile-invoice-pdf';
import { invoiceUnicodeFont } from './invoice-unicode-font';
import { InvoiceV6Pdf } from './invoice-v6-pdf';
import { SourcingBrand } from './sourcing-brand';
import { BRANDED_INVOICE_RED, InvoicePhotoGrid, InvoiceTrackingQr } from './invoice-v2-pdf';

const RED = '#DC2626';
const RED_DARK = '#991B1B';
const INVOICE_FRAME_WIDTH = 3.65625;
const INVOICE_FRAME = {
  position: 'absolute',
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
} as const;
const INVOICE_FRAME_INTERIOR = {
  position: 'absolute',
  top: INVOICE_FRAME_WIDTH,
  right: INVOICE_FRAME_WIDTH,
  bottom: INVOICE_FRAME_WIDTH,
  left: INVOICE_FRAME_WIDTH,
  backgroundColor: '#ffffff',
  borderRadius: 5,
} as const;
const GREEN = '#059669';
const GREEN_LIGHT = '#D1FAE5';
const GREEN_DARK = '#065F46';
const DEFAULT_INVOICE_COLORS = invoiceAccentPalette(RED);

/** Reserved space for the fixed wave + contact bar on every page. */
const FOOTER_HEIGHT = 78;

const styles = StyleSheet.create({
  page: {
    paddingBottom: FOOTER_HEIGHT,
    fontSize: 9,
    fontFamily: 'Helvetica',
    color: '#1e293b',
    backgroundColor: '#ffffff',
  },
  pagePad: { paddingHorizontal: 28, paddingTop: 8 },
  center: { textAlign: 'center', alignItems: 'center' },
  muted: { color: '#64748b', fontSize: 8 },
  sectionLabel: {
    fontSize: 8,
    fontWeight: 'bold',
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    marginBottom: 8,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 },
  twoCol: { flexDirection: 'row', gap: 12, marginBottom: 8 },
  colHalf: { flex: 1 },
  logo: { width: 72, height: 72, objectFit: 'contain', marginBottom: 6 },
  logoFallback: {
    width: 72,
    height: 72,
    borderRadius: 8,
    backgroundColor: RED,
    color: '#ffffff',
    fontSize: 28,
    fontWeight: 'bold',
    textAlign: 'center',
    paddingTop: 18,
    marginBottom: 6,
  },
  continuedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 28,
    paddingTop: 10,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#fee2e2',
    marginBottom: 8,
  },
  continuedLogo: { width: 28, height: 28, objectFit: 'contain' },
  continuedLogoFallback: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: RED,
    color: '#ffffff',
    fontSize: 12,
    fontWeight: 'bold',
    textAlign: 'center',
    paddingTop: 6,
  },
  continuedBrand: { marginLeft: 8, fontSize: 10, fontWeight: 'bold', color: '#0f172a' },
  fixedFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: FOOTER_HEIGHT,
  },
  footerClearance: {
    height: FOOTER_HEIGHT,
  },
  pageNumber: {
    position: 'absolute',
    right: 14,
    bottom: 8,
    color: '#fecaca',
    fontSize: 7,
  },
  brandName: { fontSize: 14, fontWeight: 'bold', color: '#0f172a', marginBottom: 2 },
  tagline: { fontSize: 9, color: RED, marginBottom: 3 },
  billToCard: {
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    backgroundColor: '#ffffff',
  },
  billToInitial: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: RED,
    color: '#ffffff',
    fontSize: 11,
    fontWeight: 'bold',
    textAlign: 'center',
    paddingTop: 6,
    marginBottom: 6,
  },
  billToName: { fontSize: 12, fontWeight: 'bold', color: '#0f172a', marginBottom: 2 },
  billToTrn: {
    fontSize: 9,
    fontWeight: 'bold',
    color: '#334155',
    marginBottom: 2,
    letterSpacing: 0.4,
  },
  billToThanks: { fontSize: 8, fontStyle: 'italic', color: '#64748b', marginBottom: 6 },
  metaBox: {
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
    borderRadius: 8,
    padding: 10,
    marginTop: 8,
  },
  invoiceTitle: { fontSize: 26, fontWeight: 'bold', color: RED, textAlign: 'right' },
  shippingCard: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
    borderRadius: 8,
    padding: 8,
    alignItems: 'center',
  },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: RED,
    color: '#ffffff',
    paddingVertical: 7,
    paddingHorizontal: 4,
    fontWeight: 'bold',
    fontSize: 7,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
  },
  tableHeaderGreen: { backgroundColor: GREEN },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    paddingVertical: 6,
    paddingHorizontal: 4,
    fontSize: 8,
  },
  tableRowAlt: { backgroundColor: '#f8fafc' },
  // Equal horizontal distribution: # + 5 content columns
  colNo: { width: '8%', textAlign: 'center' },
  colImg: { width: '18%', alignItems: 'center', justifyContent: 'center' },
  colDesc: { width: '30%', paddingHorizontal: 4 },
  colQty: { width: '12%', textAlign: 'center' },
  colPrice: { width: '16%', textAlign: 'right', paddingRight: 4 },
  colAmount: { width: '16%', textAlign: 'right', paddingRight: 4 },
  productImg: { width: 36, height: 36, borderRadius: 4, objectFit: 'cover' },
  notesBox: {
    borderWidth: 1,
    borderColor: '#f1f5f9',
    backgroundColor: '#f8fafc',
    borderRadius: 8,
    padding: 8,
    fontSize: 9,
    lineHeight: 1.35,
  },
  totalBox: {
    borderWidth: 1,
    borderColor: '#f1f5f9',
    borderRadius: 8,
    padding: 10,
    width: '100%',
    justifyContent: 'center',
  },
  totalLine: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  grandTotal: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 2,
    borderTopColor: RED,
    fontWeight: 'bold',
    fontSize: 11,
  },
  banner: { width: '100%', objectFit: 'contain', borderRadius: 12 },
  bannerWrap: { marginTop: 10, width: '100%' },
  offerRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'stretch',
  },
  offerBox: {
    flexGrow: 1,
    flexBasis: 0,
    height: 118,
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 14,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  offerImg: {
    width: '100%',
    height: '100%',
    objectFit: 'contain',
  },
  offerTitle: {
    fontSize: 8,
    fontWeight: 'bold',
    textTransform: 'uppercase',
    letterSpacing: 2,
    color: RED,
    textAlign: 'center',
    marginBottom: 10,
  },
  // Kept compact so seal + totals fit page 1 on short invoices.
  signatureImg: { width: 108, height: 108, objectFit: 'contain', alignSelf: 'center' },
  signatureBox: {
    borderWidth: 1,
    borderColor: '#f1f5f9',
    borderRadius: 8,
    padding: 8,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerBar: {
    backgroundColor: RED_DARK,
    paddingVertical: 8,
    paddingHorizontal: 16,
    paddingRight: 56,
    flexGrow: 1,
    justifyContent: 'center',
  },
  footerText: { color: '#ffffff', fontSize: 8, textAlign: 'center' },
  receiptBanner: {
    backgroundColor: GREEN_DARK,
    paddingVertical: 8,
    alignItems: 'center',
    marginBottom: 16,
  },
  receiptBadge: {
    borderWidth: 2,
    borderColor: GREEN,
    backgroundColor: GREEN_LIGHT,
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
    marginBottom: 14,
  },
  infoCard: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#f1f5f9',
    backgroundColor: '#f8fafc',
    borderRadius: 8,
    padding: 10,
    fontSize: 8,
  },
  infoCardGreen: { borderColor: '#d1fae5', backgroundColor: '#ecfdf5' },
  summaryCard: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#f1f5f9',
    borderRadius: 8,
    padding: 10,
    fontSize: 8,
  },
});

function fmtDate(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function money(amount: string | number, currency: string) {
  return formatCurrency(Number(amount), currency);
}

function resolveImg(url: string | null | undefined, baseUrl: string) {
  return resolveImageSrcForPrint(url, baseUrl);
}

function TopWave({ colors = DEFAULT_INVOICE_COLORS, compact = false }: { colors?: InvoiceAccentPalette; compact?: boolean }) {
  return (
    <Svg
      viewBox="0 0 1440 80"
      preserveAspectRatio="none"
      style={{ width: '100%', height: compact ? 17 : 28 }}
    >
      <Path
        fill={colors.accent}
        d="M0,48 C240,80 480,16 720,40 C960,64 1200,24 1440,48 L1440,0 L0,0 Z"
      />
      <Path
        fill={colors.light}
        fillOpacity={0.6}
        d="M0,56 C360,32 720,72 1080,44 C1260,32 1380,56 1440,56 L1440,0 L0,0 Z"
      />
    </Svg>
  );
}

function SectionWave({ colors = DEFAULT_INVOICE_COLORS, compact = false }: { colors?: InvoiceAccentPalette; compact?: boolean }) {
  return (
    <Svg
      viewBox="0 0 1440 24"
      preserveAspectRatio="none"
      style={{ width: '100%', height: compact ? 6 : 10, marginVertical: compact ? 3 : 6 }}
    >
      <Path
        fill={colors.light}
        d="M0,12 C180,24 360,0 540,12 C720,24 900,0 1080,12 C1260,24 1380,6 1440,12 L1440,24 L0,24 Z"
      />
    </Svg>
  );
}

function BottomWave({ colors = DEFAULT_INVOICE_COLORS, compact = false }: { colors?: InvoiceAccentPalette; compact?: boolean }) {
  return (
    <Svg
      viewBox="0 0 1440 100"
      preserveAspectRatio="none"
      style={{ width: '100%', height: compact ? 22 : 36 }}
    >
      <Path
        fill={colors.dark}
        d="M0,36 C240,0 480,72 720,36 C960,0 1200,72 1440,36 L1440,100 L0,100 Z"
      />
      <Path
        fill={colors.accent}
        fillOpacity={0.85}
        d="M0,52 C360,88 720,16 1080,52 C1260,68 1380,40 1440,52 L1440,100 L0,100 Z"
      />
    </Svg>
  );
}

function ContinuedPageHeader({
  org,
  baseUrl,
  accent = RED,
  framed = false,
}: {
  org: Organization;
  baseUrl: string;
  accent?: string;
  framed?: boolean;
}) {
  const branding = parseBranding(org.settings?.branding);
  const logo = shouldShowInvoiceLogo(branding, org.logo)
    ? resolveImg(org.logo, baseUrl)
    : undefined;
  const initial = (org.name ?? 'C').charAt(0).toUpperCase();

  return (
    <View
      fixed
      render={({ pageNumber }) =>
        pageNumber > 1 ? (
          <View style={[styles.continuedHeader, framed ? { marginHorizontal: 28, paddingHorizontal: 0, paddingTop: 22 } : {}]}>
            {logo ? (
              <Image src={logo} style={styles.continuedLogo} />
            ) : (
              <Text style={[styles.continuedLogoFallback, { backgroundColor: accent }]}>
                {initial}
              </Text>
            )}
            <Text style={styles.continuedBrand}>{org.name}</Text>
          </View>
        ) : (
          <View />
        )
      }
    />
  );
}

function PageFooter({
  contacts,
  colors = DEFAULT_INVOICE_COLORS,
  compact = false,
  rounded = false,
}: {
  contacts: string[];
  colors?: InvoiceAccentPalette;
  compact?: boolean;
  rounded?: boolean;
}) {
  const line = contacts.length > 0 ? contacts.join('   ·   ') : '';

  return (
    <View style={[styles.fixedFooter, compact ? { height: 44 } : {}, rounded ? { left: 28, right: 28, bottom: 22, height: 24 } : {}]} fixed>
      {!rounded ? <BottomWave colors={colors} compact={compact} /> : null}
      <View style={[styles.footerBar, { backgroundColor: colors.dark }, rounded ? { backgroundColor: BRANDED_INVOICE_RED, borderRadius: 10 } : {}]}>
        <Text style={styles.footerText}>{line || ' '}</Text>
      </View>
    </View>
  );
}

function PageNumber({ rounded = false }: { rounded?: boolean }) {
  return (
    <Text
      style={[styles.pageNumber, rounded ? { right: 40, bottom: 30, color: '#ffffff' } : {}]}
      fixed
      render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
    />
  );
}

function CompanyHeader({
  org,
  baseUrl,
  accent = RED,
  compact = false,
  barcode,
}: {
  org: Organization;
  baseUrl: string;
  accent?: string;
  compact?: boolean;
  barcode?: { number: string; id: string };
}) {
  const branding = parseBranding(org.settings?.branding);
  const logo = shouldShowInvoiceLogo(branding, org.logo)
    ? resolveImg(org.logo, baseUrl)
    : undefined;
  const address = formatAddressLines(branding.address).join(' · ');
  const initial = (org.name ?? 'C').charAt(0).toUpperCase();

  const details = (
    <>
      <Text style={[styles.brandName, barcode ? { fontSize: 12.75 } : {}]}>{org.name}</Text>
      {branding.tagline ? (
        <Text style={[styles.tagline, { color: accent }]}>{branding.tagline}</Text>
      ) : null}
      {address ? <Text style={styles.muted}>{address}</Text> : null}
      {branding.trn?.trim() ? (
        <Text style={[styles.muted, { marginTop: 4, fontWeight: 'bold', color: '#334155' }]}>
          TRN {branding.trn.trim()}
        </Text>
      ) : null}
      <Text style={[styles.muted, { marginTop: 4 }]}>
        {[branding.phone, branding.email, branding.website].filter(Boolean).join(' · ')}
      </Text>
    </>
  );
  return (
    <View style={barcode ? { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14 } : styles.center}>
      {barcode ? <SourcingBrand /> : logo ? (
        <Image src={logo} style={[styles.logo, compact ? { width: 49, height: 49, marginBottom: 3 } : {}]} />
      ) : (
        <Text style={[styles.logoFallback, { backgroundColor: accent }, compact ? { width: 42, height: 42, fontSize: 19, paddingTop: 8, marginBottom: 3 } : {}]}>{initial}</Text>
      )}
      {barcode ? (
        <View style={{ flex: 1, alignItems: 'flex-end', textAlign: 'right' }}>
          <InvoiceBarcode number={barcode.number} id={barcode.id} />
          {details}
        </View>
      ) : details}
    </View>
  );
}

function ShippingSection({
  method,
  terms,
  fromCountry,
  toCountry,
  colors = DEFAULT_INVOICE_COLORS,
  boxBorderWidth = 1,
}: {
  method?: string | null;
  terms?: string | null;
  fromCountry?: string | null;
  toCountry?: string | null;
  colors?: InvoiceAccentPalette;
  boxBorderWidth?: number;
}) {
  const hasInfo = method || terms || fromCountry || toCountry;
  if (!hasInfo) return null;

  const methodLabel =
    method === 'AIR'
      ? 'Air freight'
      : method === 'SEA'
        ? 'Sea freight'
        : method === 'LOCAL'
          ? 'Local Delivery'
          : '-';

  const termsLabel =
    terms === 'LOCAL'
      ? 'Local Delivery'
      : terms === 'DDP'
        ? 'DDP (Delivered Duty Paid)'
        : terms === 'LCL'
          ? 'LCL (Less than Container Load)'
          : terms ?? '-';

  const fromLabel = (fromCountry || '').trim() || '-';
  const toLabel = (toCountry || '').trim() || '-';
  const routeLabel =
    fromCountry || toCountry ? fromLabel + ' to ' + toLabel : '-';

  const softCard = {
    borderColor: colors.softBorder,
    borderWidth: boxBorderWidth,
    backgroundColor: colors.softBg,
  };

  return (
    <View style={{ marginBottom: 12 }} wrap={false}>
      <Text style={[styles.sectionLabel, { color: colors.accent }]}>Shipping details</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={[styles.shippingCard, softCard]}>
          <Text style={styles.muted}>Method</Text>
          <Text style={{ fontWeight: 'bold', marginTop: 4, fontSize: 9 }}>{methodLabel}</Text>
        </View>
        <View style={[styles.shippingCard, softCard]}>
          <Text style={styles.muted}>Terms</Text>
          <Text style={{ fontWeight: 'bold', marginTop: 4, fontSize: 9 }}>{termsLabel}</Text>
        </View>
        <View style={[styles.shippingCard, softCard]}>
          <Text style={styles.muted}>Country route</Text>
          <Text style={{ fontWeight: 'bold', marginTop: 4, fontSize: 9 }}>{routeLabel}</Text>
        </View>
      </View>
    </View>
  );
}

function InvoicePdfBody({
  invoice,
  org,
  baseUrl,
  documentLabel = 'INVOICE',
  numberLabel = 'Invoice #',
  dueDateLabel = 'Due Date',
  quoteVersion,
  version,
}: {
  invoice: Invoice;
  org: Organization;
  baseUrl: string;
  documentLabel?: string;
  numberLabel?: string;
  dueDateLabel?: string;
  quoteVersion?: number;
  version?: InvoicePdfVersion;
}) {
  const currency = invoice.currency;
  const isInvoice = documentLabel === 'INVOICE';
  const highlightDropshipper = isInvoice && version === 4;
  const dropshippingPartner = isInvoice && isDropshippingPartnerInvoice(invoice);
  const shipTo = isInvoice ? getInvoiceShipTo(invoice) : null;
  const title = highlightDropshipper || dropshippingPartner ? DROPSHIPPER_INVOICE_PDF_TITLE : documentLabel;
  const barcodeLayout = usesBrandedInvoiceLayout(version);
  const photoLayout = version === 2 || barcodeLayout;
  const customer = invoice.customer;
  const branding = parseBranding(org.settings?.branding);
  const palette = invoiceAccentPalette(branding.invoiceAccent);
  const colors = barcodeLayout ? { ...palette, softBg: '#fdfbf7', softBorder: '#f2ece1' } : palette;
  const customerAddress = formatAddressLines(customer?.address ?? undefined);
  const fontFamily = invoiceUnicodeFont(customer?.name, ...customerAddress);
  const signatureSrc = resolveImg(branding.invoiceSignature, baseUrl);
  const offerSrcs = [
    branding.invoiceOffer1,
    branding.invoiceOffer2,
    branding.invoiceOffer3,
    branding.invoiceOffer4,
  ]
    .map((url) => resolveImg(url, baseUrl))
    .filter(Boolean) as string[];
  const bannerSrc =
    offerSrcs.length === 0 ? resolveImg(branding.invoiceBanner, baseUrl) : undefined;
  const taxAmount = Number(invoice.taxAmount ?? 0);
  const discountAmount = Number(invoice.discount ?? 0);
  const shippingAmount = Number(invoice.shipping ?? 0);
  const footerContacts = [branding.website, branding.phone, branding.email].filter(Boolean);

  return (
    <Page id={isInvoice && version === undefined ? 'invoice-version-1' : undefined} bookmark={isInvoice && version === undefined ? 'Invoice Version 1 (A4)' : undefined} size="A4" style={[styles.page, barcodeLayout ? { paddingBottom: 55 } : photoLayout ? { paddingBottom: 48 } : {}]} wrap>
      {documentLabel === "INVOICE" && <Text fixed style={{ position: "absolute", top: 7, right: 22, fontSize: 10, fontWeight: "bold", color: "#166534" }}><Link src="https://wise.com/pay/me/ajmala214" style={{ textDecoration: "underline" }}>Pay with Wise</Link></Text>}
      {barcodeLayout ? (
        <View style={INVOICE_FRAME} fixed>
          <Svg viewBox="0 0 595.28 841.89" preserveAspectRatio="none" style={{ width: '100%', height: '100%' }}>
            <Defs>
              <LinearGradient id="invoice-frame-rainbow" x1="0%" y1="0%" x2="100%" y2="100%">
                <Stop offset="0%" stopColor="#ed3253" />
                <Stop offset="16%" stopColor="#f47a33" />
                <Stop offset="31%" stopColor="#e4b527" />
                <Stop offset="47%" stopColor="#28a568" />
                <Stop offset="63%" stopColor="#18a6be" />
                <Stop offset="80%" stopColor="#4166da" />
                <Stop offset="100%" stopColor="#a044c7" />
              </LinearGradient>
            </Defs>
            <Rect x={0} y={0} width={595.28} height={841.89} fill="url(#invoice-frame-rainbow)" />
          </Svg>
          <View style={INVOICE_FRAME_INTERIOR} />
        </View>
      ) : null}
      <ContinuedPageHeader org={org} baseUrl={baseUrl} accent={colors.accent} framed={barcodeLayout} />
      {barcodeLayout ? <View style={{ height: 15 }} /> : <TopWave colors={colors} compact={photoLayout} />}
      <View style={[styles.pagePad, photoLayout ? { paddingTop: 4 } : {}]}>
        {barcodeLayout ? (
          <View style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.softBorder, marginBottom: 7 }}>
            <CompanyHeader org={org} baseUrl={baseUrl} accent={colors.accent} compact barcode={{ number: invoice.number, id: invoice.id }} />
          </View>
        ) : (
          <>
            <CompanyHeader org={org} baseUrl={baseUrl} accent={colors.accent} compact={photoLayout} />
            {isInvoice ? (
              <View style={{ alignItems: 'center', marginTop: 5 }} wrap={false}>
                <InvoiceBarcode number={invoice.number} id={invoice.id} />
              </View>
            ) : null}
            <SectionWave colors={colors} compact={photoLayout} />
          </>
        )}

        <View style={styles.twoCol}>
          <View style={styles.colHalf}>
            <View style={[styles.billToCard, isInvoice ? { paddingVertical: 6 } : {}, { borderColor: colors.softBorder }, barcodeLayout ? { backgroundColor: colors.softBg, borderWidth: 0, alignItems: 'flex-start', paddingHorizontal: 10 } : {}]}>
              {!barcodeLayout ? <Text style={[styles.billToInitial, { backgroundColor: colors.accent, fontFamily }, photoLayout ? { width: 22, height: 22, paddingTop: 4, marginBottom: 3 } : {}]}>
                {(customer?.name ?? 'C').charAt(0).toUpperCase()}
              </Text> : null}
              {barcodeLayout ? (
                <Text style={{ fontSize: 7, letterSpacing: 1, color: colors.dark, marginBottom: 2 }}>BILL TO</Text>
              ) : null}
              <Text style={[styles.billToName, { fontFamily }]}>{customer?.name}</Text>
              {isInvoice && (highlightDropshipper || dropshippingPartner || customer?.isDropshipper) && customer?.dropshipperNumber ? (
                <Text style={styles.billToTrn}>Customer ID: {[customer.dropshipperPrefix, customer.dropshipperNumber].filter(Boolean).join('-')}</Text>
              ) : null}
              {customer?.taxId?.trim() ? (
                <Text style={styles.billToTrn}>TRN : {customer.taxId.trim()}</Text>
              ) : null}
              {!barcodeLayout ? <Text style={[styles.billToThanks, photoLayout ? { marginBottom: 2 } : {}]}>Thank you for being a valued partner</Text> : null}
              {customerAddress.length > 0 ? (
                <Text style={[styles.muted, { textAlign: 'center', marginBottom: 3, fontFamily }]}>
                  {customerAddress.join(' · ')}
                </Text>
              ) : null}
              {barcodeLayout ? (
                <>
                  {customer?.phone ? (
                    <Text style={[styles.muted, { alignSelf: 'stretch', textAlign: 'center', marginTop: 2 }]}>
                      {customer.phone}
                    </Text>
                  ) : null}
                  {customer?.email ? <Text style={styles.muted}>{customer.email}</Text> : null}
                </>
              ) : (customer?.email || customer?.phone) && (
                <Text style={[styles.muted, { textAlign: 'center' }]}>
                  {[customer?.phone, customer?.email].filter(Boolean).join(' · ')}
                </Text>
              )}
            </View>
          </View>
          <View style={styles.colHalf}>
            {!barcodeLayout ? (
              <Text style={[styles.invoiceTitle, { color: colors.accent }, dropshippingPartner ? { fontSize: 18 } : photoLayout ? { fontSize: 21 } : {}]}>
                {title}
              </Text>
            ) : null}
            <View
              style={[
                styles.metaBox,
                isInvoice ? { paddingVertical: 6 } : {},
                barcodeLayout ? { marginTop: 0, paddingVertical: 6, paddingHorizontal: 10, borderWidth: 0 } : photoLayout ? { marginTop: 3, paddingVertical: 4 } : {},
                { borderColor: colors.softBorder, backgroundColor: colors.softBg },
              ]}
            >
              {quoteVersion !== undefined ? (
                <Text style={[styles.muted, { marginBottom: 5, fontWeight: 'bold' }]}>PDF {quoteVersion}</Text>
              ) : null}
              {highlightDropshipper ? (
                <Text style={{ alignSelf: 'flex-start', backgroundColor: '#e5f4e9', color: '#166534', fontSize: 11, fontWeight: 'bold', paddingHorizontal: 7, paddingVertical: 4, borderRadius: 4, marginBottom: 4 }}>
                  {title}
                </Text>
              ) : null}
              {barcodeLayout ? <Text style={{ fontSize: 7, letterSpacing: 1, color: colors.dark, marginBottom: 4 }}>{highlightDropshipper ? documentLabel : title} · {invoice.number}</Text> : (
                <View style={styles.row}>
                  <Text style={styles.muted}>{numberLabel}</Text>
                  <Text style={{ fontWeight: 'bold' }}>{invoice.number}</Text>
                </View>
              )}
              <View style={styles.row}>
                <Text style={styles.muted}>Issue Date</Text>
                <Text style={{ fontWeight: 'bold' }}>{fmtDate(invoice.issueDate)}</Text>
              </View>
              {invoice.dueDate ? (
                <View style={styles.row}>
                  <Text style={styles.muted}>{dueDateLabel}</Text>
                  <Text style={{ fontWeight: 'bold' }}>{fmtDate(invoice.dueDate)}</Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {shipTo ? (
          <View wrap={false} style={{
            marginTop: 6, marginBottom: 8, paddingHorizontal: 10, paddingVertical: 6,
            borderRadius: 6, backgroundColor: colors.softBg, borderWidth: 1, borderColor: colors.softBorder,
          }}>
            <Text style={{ fontSize: 7, letterSpacing: 1, color: colors.dark, marginBottom: 3 }}>SHIP TO</Text>
            {shipTo.name ? <Text style={styles.billToName}>{shipTo.name}</Text> : null}
            {shipTo.address.length ? <Text style={styles.muted}>{shipTo.address.join('\n')}</Text> : null}
          </View>
        ) : null}

        <ShippingSection
          method={invoice.shippingMethod}
          terms={invoice.shippingTerms}
          fromCountry={invoice.shippingFromCountry}
          toCountry={invoice.shippingToCountry}
          colors={colors}
          boxBorderWidth={barcodeLayout ? 0 : undefined}
        />

        {photoLayout ? (
          <InvoicePhotoGrid invoice={invoice} baseUrl={baseUrl} colors={colors} branded={barcodeLayout} />
        ) : (
          <>
            <View style={[styles.tableHeader, { backgroundColor: colors.accent }, isInvoice ? { paddingVertical: 5 } : {}]} wrap={false}>
              <Text style={styles.colNo}>#</Text>
              <Text style={[styles.colImg, { textAlign: 'center' }]}>Image</Text>
              <Text style={styles.colDesc}>Description</Text>
              <Text style={styles.colQty}>Qty</Text>
              <Text style={styles.colPrice}>Unit Price</Text>
              <Text style={styles.colAmount}>Amount</Text>
            </View>
            {(invoice.items ?? []).map((item, index) => {
              const { name, description } = parseStoredLineItem(item);
              const imageSrc = resolveImg(item.imageUrl ?? item.product?.imageUrl, baseUrl);
              return (
                <View
                  key={item.id}
                  wrap={false}
                  style={[styles.tableRow, isInvoice ? { paddingVertical: 3 } : {}, index % 2 === 1 ? styles.tableRowAlt : {}]}
                >
                  <Text style={styles.colNo}>{index + 1}</Text>
                  <View style={styles.colImg}>
                    {imageSrc ? (
                      <Image src={imageSrc} style={[styles.productImg, isInvoice ? { width: 28, height: 28 } : {}]} />
                    ) : (
                      <Text style={[styles.muted, { fontSize: 6, textAlign: 'center' }]}>—</Text>
                    )}
                  </View>
                  <View style={styles.colDesc}>
                    <Text style={{ fontWeight: 'bold' }}>{name || description || 'Item'}</Text>
                    {description && name ? <Text style={styles.muted}>{description}</Text> : null}
                  </View>
                  <Text style={styles.colQty}>{Number(item.quantity)}</Text>
                  <Text style={styles.colPrice}>{money(item.unitPrice, currency)}</Text>
                  <Text style={[styles.colAmount, { fontWeight: 'bold' }]}>
                    {money(item.amount, currency)}
                  </Text>
                </View>
              );
            })}
          </>
        )}

        {invoice.notes ? (
          <View style={{ marginTop: photoLayout ? 3 : 8, marginBottom: 4 }} wrap={false}>
            <Text style={[styles.sectionLabel, { color: colors.accent }]}>Notes</Text>
            <View style={[styles.notesBox, photoLayout ? { padding: 5 } : {}, barcodeLayout ? { borderWidth: 0, backgroundColor: colors.softBg } : {}]}>
              <Text>{invoice.notes}</Text>
            </View>
          </View>
        ) : null}

        {/* Compact seal + totals: stay on page 1 whenever remaining space allows. */}
        <View style={[styles.twoCol, { marginTop: photoLayout ? 3 : 6, marginBottom: 4, alignItems: 'stretch' }, photoLayout ? { gap: 7 } : {}, barcodeLayout ? { borderTopWidth: 1, borderTopColor: '#e57384', borderTopLeftRadius: 4, borderTopRightRadius: 4, paddingTop: 5 } : {}]} wrap={false}>
          {photoLayout ? (
            <>
              {signatureSrc ? (
                <View style={[styles.signatureBox, { width: 'auto', flex: 1, padding: 5 }, barcodeLayout ? { borderWidth: 0, backgroundColor: colors.softBg } : {}]}>
                  <Text style={[styles.sectionLabel, { color: colors.accent, textAlign: 'center', marginBottom: 3 }]}>
                    Authorized signature
                  </Text>
                  <Image src={signatureSrc} style={{ width: 74, height: 74, objectFit: 'contain' }} cache={false} />
                </View>
              ) : null}
              <View style={[styles.signatureBox, { width: 'auto', flex: 1, padding: 4 }, barcodeLayout ? { borderWidth: 0, backgroundColor: colors.softBg } : {}]}>
                <InvoiceTrackingQr accent={colors.dark} branded={barcodeLayout} background={colors.softBg} />
              </View>
            </>
          ) : (
            <View style={styles.colHalf}>
              <View style={styles.signatureBox}>
                <Text style={[styles.sectionLabel, { color: colors.accent, marginBottom: 4 }]}>
                  Authorized signature
                </Text>
                {signatureSrc ? (
                  <Image src={signatureSrc} style={[styles.signatureImg, isInvoice ? { width: 76, height: 76 } : {}]} cache={false} />
                ) : (
                  <Text style={styles.muted}>No signature uploaded</Text>
                )}
              </View>
            </View>
          )}
          <View style={[styles.colHalf, photoLayout ? { flex: 1.65 } : {}]}>
            <View style={[styles.totalBox, isInvoice ? { padding: 7 } : {}, photoLayout ? { flex: 1, padding: 5 } : {}, barcodeLayout ? { borderWidth: 0, backgroundColor: colors.softBg } : {}]}>
              <View style={[styles.totalLine, isInvoice ? { marginBottom: 2 } : {}]}>
                <Text style={styles.muted}>Subtotal</Text>
                <Text>{money(invoice.subtotal, currency)}</Text>
              </View>
              {shippingAmount > 0 ? (
                <View style={[styles.totalLine, isInvoice ? { marginBottom: 2 } : {}]}>
                  <Text style={styles.muted}>Shipping</Text>
                  <Text>{money(shippingAmount, currency)}</Text>
                </View>
              ) : null}
              {discountAmount > 0 ? (
                <View style={[styles.totalLine, isInvoice ? { marginBottom: 2 } : {}]}>
                  <Text style={styles.muted}>Discount</Text>
                  <Text style={{ color: colors.accent }}>−{money(discountAmount, currency)}</Text>
                </View>
              ) : null}
              {taxAmount > 0 ? (
                <View style={[styles.totalLine, isInvoice ? { marginBottom: 2 } : {}]}>
                  <Text style={styles.muted}>
                    VAT
                    {Number(invoice.taxRate ?? 0) > 0
                      ? ` (${Number(invoice.taxRate)}%)`
                      : ''}
                  </Text>
                  <Text>{money(taxAmount, currency)}</Text>
                </View>
              ) : null}
              {isInvoice ? (
                <>
                  <View style={[styles.totalLine, isInvoice ? { marginBottom: 2 } : {}]}>
                    <Text style={styles.muted}>Invoice total</Text>
                    <Text>{money(invoice.total, currency)}</Text>
                  </View>
                  <View style={[styles.totalLine, isInvoice ? { marginBottom: 2 } : {}]}>
                    <Text style={styles.muted}>Amount paid</Text>
                    <Text>{money(invoiceAmountPaid(invoice), currency)}</Text>
                  </View>
                </>
              ) : null}
              <View style={[
                styles.grandTotal,
                { borderTopColor: colors.accent },
                barcodeLayout ? { backgroundColor: '#fbf8f2', borderTopWidth: 0, borderRadius: 5, padding: 6, marginTop: 3 } : {},
              ]}>
                <Text>{isInvoice ? 'BALANCE DUE' : 'TOTAL DUE'}</Text>
                <Text style={{ color: colors.accent }}>
                  {money(isInvoice ? invoiceBalanceDue(invoice) : invoice.total, currency)}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {offerSrcs.length > 0 ? (
          <View wrap={false}>
            <View style={styles.bannerWrap}>
              <Text style={[styles.offerTitle, { color: colors.accent }]}>New Offers</Text>
              <View style={styles.offerRow}>
                {offerSrcs.map((src, index) => (
                  <View
                    key={`offer-${index}`}
                    style={[styles.offerBox, { borderColor: colors.softBorder }]}
                  >
                    <Image src={src} style={styles.offerImg} cache={false} />
                  </View>
                ))}
              </View>
            </View>
          </View>
        ) : bannerSrc ? (
          <View wrap={false}>
            <View style={styles.bannerWrap}>
              <Text style={[styles.offerTitle, { color: colors.accent }]}>New Offers</Text>
              <View style={{ overflow: 'hidden', borderRadius: 14 }}>
                <Image src={bannerSrc} style={styles.banner} cache={false} />
              </View>
            </View>
          </View>
        ) : null}
      </View>

      <PageFooter contacts={footerContacts as string[]} colors={colors} compact={photoLayout} rounded={barcodeLayout} />
      <PageNumber rounded={barcodeLayout} />
    </Page>
  );
}

function ReceiptPdfBody({
  invoice,
  org,
  baseUrl,
}: {
  invoice: Invoice;
  org: Organization;
  baseUrl: string;
}) {
  const currency = invoice.currency;
  const branding = parseBranding(org.settings?.branding);
  const companyAddress = formatAddressLines(branding.address).join(' · ');
  const customerAddress = formatAddressLines(invoice.customer?.address ?? undefined);
  const paidAmount = invoiceAmountPaid(invoice);
  const balanceDue = invoiceBalanceDue(invoice);
  const isPartial = balanceDue > 0.005;
  const payments = activePayments(invoice.payments);
  const lastPayment = payments.length
    ? payments.reduce((latest, payment) =>
        new Date(payment.paidAt) > new Date(latest.paidAt) ? payment : latest,
      )
    : null;
  const paidDate = fmtDate(lastPayment?.paidAt || invoice.updatedAt || invoice.issueDate);
  const shippingAmount = Number(invoice.shipping ?? 0);
  const discountAmount = Number(invoice.discount ?? 0);
  const taxAmount = Number(invoice.taxAmount ?? 0);
  const signatureSrc = resolveImg(branding.invoiceSignature, baseUrl);

  return (
    <Page size="A4" style={styles.page}>
      <View style={styles.receiptBanner}>
        <Text style={{ color: '#ffffff', fontSize: 8, fontWeight: 'bold', letterSpacing: 2 }}>
          PAYMENT RECEIVED
        </Text>
      </View>
      <View style={styles.pagePad}>
        <CompanyHeader org={org} baseUrl={baseUrl} accent={GREEN} />
        {companyAddress ? (
          <Text style={[styles.muted, { textAlign: 'center', marginBottom: 8 }]}>{companyAddress}</Text>
        ) : null}

        <View style={styles.receiptBadge}>
          <Text style={{ color: GREEN_DARK, fontSize: 9, fontWeight: 'bold', letterSpacing: 1.5 }}>
            OFFICIAL RECEIPT
          </Text>
          <Text style={{ fontSize: 22, fontWeight: 'bold', marginTop: 6, color: '#0f172a' }}>
            {money(paidAmount, currency)}
          </Text>
          <Text style={{ fontSize: 9, color: GREEN_DARK, marginTop: 4 }}>
            {isPartial ? 'Partial payment received with thanks' : 'Payment received with thanks'}
          </Text>
        </View>

        <View style={styles.twoCol}>
          <View style={[styles.infoCard]}>
            <Text style={{ fontSize: 7, fontWeight: 'bold', color: GREEN, marginBottom: 6 }}>
              RECEIVED FROM
            </Text>
            <Text style={{ fontWeight: 'bold', marginBottom: 3 }}>{invoice.customer?.name}</Text>
            {invoice.customer?.taxId?.trim() ? (
              <Text style={[styles.muted, { fontWeight: 'bold', color: '#334155', marginBottom: 2 }]}>
                TRN : {invoice.customer.taxId.trim()}
              </Text>
            ) : null}
            {customerAddress.map((line) => (
              <Text key={line} style={styles.muted}>
                {line}
              </Text>
            ))}
            {invoice.customer?.email ? (
              <Text style={styles.muted}>{invoice.customer.email}</Text>
            ) : null}
            {invoice.customer?.phone ? (
              <Text style={styles.muted}>{invoice.customer.phone}</Text>
            ) : null}
          </View>
          <View style={[styles.infoCard, styles.infoCardGreen]}>
            <View style={styles.row}>
              <Text style={styles.muted}>Receipt for invoice</Text>
              <Text style={{ fontWeight: 'bold' }}>{invoice.number}</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.muted}>Invoice date</Text>
              <Text style={{ fontWeight: 'bold' }}>{fmtDate(invoice.issueDate)}</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.muted}>Payment date</Text>
              <Text style={{ fontWeight: 'bold' }}>{paidDate}</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.muted}>Status</Text>
              <Text style={{ fontWeight: 'bold', color: isPartial ? '#b45309' : GREEN }}>
                {isPartial ? 'PARTIAL' : 'PAID'}
              </Text>
            </View>
          </View>
        </View>

        <View style={[styles.tableHeader, styles.tableHeaderGreen, { marginTop: 8 }]} wrap={false}>
          <Text style={{ width: '8%', textAlign: 'center' }}>#</Text>
          <Text style={{ width: '52%', paddingHorizontal: 4 }}>Description</Text>
          <Text style={{ width: '15%', textAlign: 'center' }}>Qty</Text>
          <Text style={{ width: '25%', textAlign: 'right', paddingRight: 4 }}>Amount</Text>
        </View>
        {(invoice.items ?? []).map((item, index) => {
          const { name, description } = parseStoredLineItem(item);
          return (
            <View
              key={item.id}
              wrap={false}
              style={[styles.tableRow, index % 2 === 1 ? styles.tableRowAlt : {}]}
            >
              <Text style={{ width: '8%', textAlign: 'center' }}>{index + 1}</Text>
              <View style={{ width: '52%', paddingHorizontal: 4 }}>
                <Text style={{ fontWeight: 'bold' }}>{name || description || 'Item'}</Text>
                {description && name ? <Text style={styles.muted}>{description}</Text> : null}
              </View>
              <Text style={{ width: '15%', textAlign: 'center' }}>{Number(item.quantity)}</Text>
              <Text style={{ width: '25%', textAlign: 'right', paddingRight: 4, fontWeight: 'bold' }}>
                {money(item.amount, currency)}
              </Text>
            </View>
          );
        })}

        <View style={[styles.twoCol, { marginTop: 12, alignItems: 'stretch' }]} wrap={false}>
          <View style={styles.colHalf}>
            <View style={[styles.signatureBox, { borderColor: '#d1fae5' }]}>
              <Text style={[styles.sectionLabel, { color: GREEN, marginBottom: 8 }]}>
                Authorized signature
              </Text>
              {signatureSrc ? (
                <Image src={signatureSrc} style={styles.signatureImg} cache={false} />
              ) : (
                <Text style={styles.muted}>No signature uploaded</Text>
              )}
            </View>
          </View>
          <View style={styles.colHalf}>
            <View style={[styles.totalBox, { borderColor: '#d1fae5' }]}>
              <View style={styles.totalLine}>
                <Text style={styles.muted}>Subtotal</Text>
                <Text>{money(invoice.subtotal, currency)}</Text>
              </View>
              {shippingAmount > 0 ? (
                <View style={styles.totalLine}>
                  <Text style={styles.muted}>Shipping</Text>
                  <Text>{money(shippingAmount, currency)}</Text>
                </View>
              ) : null}
              {discountAmount > 0 ? (
                <View style={styles.totalLine}>
                  <Text style={styles.muted}>Discount</Text>
                  <Text style={{ color: GREEN }}>−{money(discountAmount, currency)}</Text>
                </View>
              ) : null}
              {taxAmount > 0 ? (
                <View style={styles.totalLine}>
                  <Text style={styles.muted}>
                    VAT{Number(invoice.taxRate ?? 0) > 0 ? ` (${Number(invoice.taxRate)}%)` : ''}
                  </Text>
                  <Text>{money(taxAmount, currency)}</Text>
                </View>
              ) : null}
              <View style={[styles.grandTotal, { borderTopColor: GREEN }]}>
                <Text>Invoice total</Text>
                <Text>{money(invoice.total, currency)}</Text>
              </View>
              <View style={styles.totalLine}>
                <Text>Amount paid</Text>
                <Text style={{ color: GREEN }}>{money(paidAmount, currency)}</Text>
              </View>
              {isPartial ? (
                <View style={styles.totalLine}>
                  <Text style={{ color: '#b45309' }}>Balance due</Text>
                  <Text style={{ color: '#b45309' }}>{money(balanceDue, currency)}</Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {payments.length > 0 ? (
          <View wrap={false} style={{ marginTop: 10 }}>
            <View style={[styles.tableHeader, styles.tableHeaderGreen]}>
              <Text style={{ width: '34%', paddingLeft: 4 }}>Payment date</Text>
              <Text style={{ width: '36%' }}>Method</Text>
              <Text style={{ width: '30%', textAlign: 'right', paddingRight: 4 }}>Amount</Text>
            </View>
            {payments.map((payment, index) => (
              <View
                key={payment.id}
                style={[styles.tableRow, index % 2 === 1 ? styles.tableRowAlt : {}]}
              >
                <Text style={{ width: '34%', paddingLeft: 4 }}>{fmtDate(payment.paidAt)}</Text>
                <Text style={{ width: '36%' }}>{paymentMethodLabel(payment.method)}</Text>
                <Text style={{ width: '30%', textAlign: 'right', paddingRight: 4, fontWeight: 'bold' }}>
                  {money(payment.amount, currency)}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        <Text
          style={[
            styles.muted,
            { textAlign: 'center', marginTop: 16, fontStyle: 'italic', fontSize: 9 },
          ]}
        >
          {isPartial
            ? `Thank you for your payment. This receipt confirms a partial payment on invoice ${invoice.number}. A balance of ${money(balanceDue, currency)} remains due.`
            : `Thank you for your payment. This receipt confirms that invoice ${invoice.number} has been paid in full.`}
        </Text>
      </View>
    </Page>
  );
}

function ExpensePdfBody({ expense, baseUrl }: { expense: ExpenseDetail; baseUrl: string }) {
  const currency = expense.currency;
  const revenue = Number(expense.revenue ?? expense.total);
  const customerShipping = Number(expense.customerShipping ?? expense.shipping ?? 0);
  const shippingCost = Number(expense.shippingCost ?? 0);
  const itemsCost = Number(
    expense.itemsCost ??
      (expense.items ?? []).reduce((sum, item) => sum + Number(item.costAmount ?? 0), 0),
  );
  const totalCost = Number(expense.totalCost ?? itemsCost + shippingCost);
  const shippingProfit = Number(expense.shippingProfit ?? customerShipping - shippingCost);
  const profit = Number(expense.profit ?? revenue - totalCost);
  const marginPercent = revenue > 0 ? (profit / revenue) * 100 : 0;
  const customerAddress = formatAddressLines(expense.customer?.address ?? undefined);

  return (
    <Page size="A4" style={styles.page}>
      <View style={styles.pagePad}>
        <View style={[styles.twoCol, { alignItems: 'flex-start' }]}>
          <View style={styles.colHalf}>
            <Text style={[styles.sectionLabel, { color: RED }]}>Expense report</Text>
            <Text style={{ fontSize: 18, fontWeight: 'bold', color: '#0f172a' }}>
              Invoice {expense.number}
            </Text>
            <Text style={[styles.muted, { marginTop: 4 }]}>
              Issued {fmtDate(expense.issueDate)}
            </Text>
          </View>
          <View style={[styles.infoCard, styles.colHalf]}>
            <Text style={{ fontWeight: 'bold', marginBottom: 3 }}>{expense.customer?.name}</Text>
            {customerAddress.map((line) => (
              <Text key={line} style={styles.muted}>
                {line}
              </Text>
            ))}
          </View>
        </View>

        <ShippingSection
          method={expense.shippingMethod}
          terms={expense.shippingTerms}
          fromCountry={expense.shippingFromCountry}
          toCountry={expense.shippingToCountry}
        />

        <View style={styles.tableHeader} wrap={false}>
          <Text style={{ width: '6%', textAlign: 'center' }}>#</Text>
          <Text style={{ width: '28%', paddingHorizontal: 4 }}>Item</Text>
          <Text style={{ width: '10%', textAlign: 'center' }}>Qty</Text>
          <Text style={{ width: '14%', textAlign: 'right' }}>Sale</Text>
          <Text style={{ width: '14%', textAlign: 'right' }}>Revenue</Text>
          <Text style={{ width: '14%', textAlign: 'right' }}>Cost each</Text>
          <Text style={{ width: '14%', textAlign: 'right', paddingRight: 4 }}>Expense</Text>
        </View>
        {(expense.items ?? []).map((item, index) => {
          const { name, description } = parseStoredLineItem(item);
          const imageSrc = resolveImg(item.imageUrl ?? item.product?.imageUrl, baseUrl);
          return (
            <View
              key={item.id}
              wrap={false}
              style={[styles.tableRow, index % 2 === 1 ? styles.tableRowAlt : {}]}
            >
              <Text style={{ width: '6%', textAlign: 'center' }}>{index + 1}</Text>
              <View style={{ width: '28%', paddingHorizontal: 4, flexDirection: 'row', gap: 4 }}>
                {imageSrc ? <Image src={imageSrc} style={styles.productImg} /> : null}
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: 'bold' }}>{name || description || 'Item'}</Text>
                  {description && name ? <Text style={styles.muted}>{description}</Text> : null}
                </View>
              </View>
              <Text style={{ width: '10%', textAlign: 'center' }}>{Number(item.quantity)}</Text>
              <Text style={{ width: '14%', textAlign: 'right' }}>{money(item.unitPrice, currency)}</Text>
              <Text style={{ width: '14%', textAlign: 'right' }}>{money(item.amount, currency)}</Text>
              <Text style={{ width: '14%', textAlign: 'right' }}>{money(item.unitCost ?? 0, currency)}</Text>
              <Text style={{ width: '14%', textAlign: 'right', paddingRight: 4, color: '#c2410c', fontWeight: 'bold' }}>
                {money(item.costAmount ?? 0, currency)}
              </Text>
            </View>
          );
        })}

        <View style={[styles.twoCol, { marginTop: 12 }]}>
          <View style={styles.summaryCard}>
            <Text style={[styles.sectionLabel, { color: RED }]}>Shipping</Text>
            <View style={styles.totalLine}>
              <Text style={styles.muted}>Customer shipping</Text>
              <Text>{money(customerShipping, currency)}</Text>
            </View>
            <View style={styles.totalLine}>
              <Text style={styles.muted}>Actual shipping cost</Text>
              <Text style={{ color: '#c2410c' }}>{money(shippingCost, currency)}</Text>
            </View>
            <View style={[styles.totalLine, { borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 4, marginTop: 4 }]}>
              <Text style={{ fontWeight: 'bold' }}>Shipping profit</Text>
              <Text style={{ color: shippingProfit >= 0 ? GREEN : RED, fontWeight: 'bold' }}>
                {money(shippingProfit, currency)}
              </Text>
            </View>
          </View>
          <View style={styles.summaryCard}>
            <Text style={[styles.sectionLabel, { color: RED }]}>Summary</Text>
            <View style={styles.totalLine}>
              <Text style={styles.muted}>Invoice revenue</Text>
              <Text>{money(revenue, currency)}</Text>
            </View>
            <View style={styles.totalLine}>
              <Text style={styles.muted}>Item costs</Text>
              <Text style={{ color: '#c2410c' }}>{money(itemsCost, currency)}</Text>
            </View>
            <View style={styles.totalLine}>
              <Text style={styles.muted}>Shipping cost</Text>
              <Text style={{ color: '#c2410c' }}>{money(shippingCost, currency)}</Text>
            </View>
            <View style={styles.totalLine}>
              <Text style={styles.muted}>Total expenses</Text>
              <Text style={{ color: '#c2410c' }}>{money(totalCost, currency)}</Text>
            </View>
            <View style={[styles.grandTotal, { borderTopColor: RED }]}>
              <Text>Profit</Text>
              <Text style={{ color: profit >= 0 ? GREEN : RED }}>
                {money(profit, currency)} ({marginPercent.toFixed(1)}%)
              </Text>
            </View>
          </View>
        </View>
      </View>
    </Page>
  );
}

export function buildPdfDocument(document: LoadedPrintDocument, baseUrl: string, version?: InvoicePdfVersion, buttonImages?: { wise: string; download: string; kem?: string }, downloadUrl?: string) {
  switch (document.type) {
    case 'invoices':
      return (
        <Document>
          {version === 5 || version === 8 ? (
            <MobileInvoicePdf invoice={document.invoice} org={document.org} baseUrl={baseUrl} buttonImages={buttonImages} downloadUrl={downloadUrl} repMarkets={version === 8} />
          ) : version === 6 ? (
            <InvoiceV6Pdf invoice={document.invoice} org={document.org} baseUrl={baseUrl} buttonImages={buttonImages} downloadUrl={downloadUrl} />
          ) : (
            <InvoicePdfBody invoice={document.invoice} org={document.org} baseUrl={baseUrl} version={version} />
          )}
        </Document>
      );
    case 'quotes':
      return (
        <Document>
          {version === 5 && document.quoteVersion === undefined ? (
            <MobileInvoicePdf
              invoice={document.invoice}
              org={document.org}
              baseUrl={baseUrl}
              buttonImages={buttonImages}
              downloadUrl={downloadUrl}
              documentType="quote"
            />
          ) : (
            <InvoicePdfBody
              invoice={document.invoice}
              org={document.org}
              baseUrl={baseUrl}
              documentLabel="QUOTE"
              quoteVersion={document.quoteVersion}
              numberLabel="Quote #"
              dueDateLabel="Valid Until"
            />
          )}
        </Document>
      );
    case 'receipts':
      return (
        <Document>
          <ReceiptPdfBody invoice={document.invoice} org={document.org} baseUrl={baseUrl} />
        </Document>
      );
    case 'expenses':
      return (
        <Document>
          <ExpensePdfBody expense={document.expense} baseUrl={baseUrl} />
        </Document>
      );
  }
}
