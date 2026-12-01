import { Image, Link, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import type { Invoice, Organization } from '@/lib/api';
import { resolveImageSrcForPrint } from '@/lib/organization-branding';
import { InvoiceBarcode } from './invoice-barcode';
import { InvoiceTrackingQr } from './invoice-v2-pdf';
import { getMobileInvoiceData } from './mobile-invoice-data';
import { SourcingBrand } from './sourcing-brand';
import { sevenColorMark } from './sourcing-brand-mark';
import { invoiceUnicodeFont } from './invoice-unicode-font';
import { invoiceBalanceDue } from '@flowbooks/shared';

const RECEIPT_WIDTH = (80 / 25.4) * 72;
const styles = StyleSheet.create({
  page: { paddingHorizontal: 12, paddingVertical: 14, color: '#121212', fontFamily: 'Helvetica', fontSize: 9 },
  center: { alignItems: 'center', textAlign: 'center' },
  brand: { fontSize: 8, color: '#64646d', marginTop: 4 },
  heading: { fontSize: 9, fontWeight: 'bold', marginTop: 8, marginBottom: 3 },
  invoiceNumber: { fontSize: 8, fontWeight: 'normal' },
  detail: { fontSize: 8, marginTop: 3, color: '#3f3f46' },
  divider: { borderTopWidth: 1, borderTopColor: '#8b8b91', borderStyle: 'dashed', marginVertical: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 6, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: '#a1a1aa', borderStyle: 'dotted' },
  photo: { width: 28, height: 28, borderRadius: 3, marginRight: 6, objectFit: 'cover' },
  item: { flex: 1, paddingRight: 4 },
  label: { fontWeight: 'bold' },
  amount: { minWidth: 56, textAlign: 'right' },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 5, marginBottom: 4 },
  balance: { flexDirection: 'row', justifyContent: 'space-between', gap: 5, borderTopWidth: 1.5, borderBottomWidth: 1.5, paddingVertical: 6, marginTop: 4, fontSize: 12, fontWeight: 'bold' },
  action: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, height: 29, flexShrink: 0, borderWidth: 1, borderRadius: 7 },
  footer: { marginTop: 10, alignItems: 'center' },
});

export function MobileInvoicePdf({ invoice, org, baseUrl, buttonImages, downloadUrl, documentType = 'invoice', repMarkets = false }: { invoice: Invoice; org: Organization; baseUrl: string; buttonImages?: { wise: string; download: string; kem?: string }; downloadUrl?: string; documentType?: 'invoice' | 'quote'; repMarkets?: boolean }) {
  const isQuote = documentType === 'quote';
  if (!isQuote && (!downloadUrl || !downloadUrl.startsWith('https://soloflow.practicalthings.store/api/pdf/public-invoice/'))) {
    throw new Error('A secure public Invoice Version 1 download link is required.');
  }
  const data = getMobileInvoiceData(invoice, org, repMarkets);
  const fontFamily = invoiceUnicodeFont(invoice.customer?.name, ...data.customerAddress, data.shipTo?.name, ...(data.shipTo?.address ?? []), ...data.items.flatMap(item => [item.title, item.description]));

  return (
    <Page size={{ width: RECEIPT_WIDTH }} style={[styles.page, { fontFamily }]} wrap={false}>
      <View style={styles.center}>
        {repMarkets ? <Text style={{ fontFamily: 'Times-Bold', fontSize: 20, letterSpacing: -0.6, color: '#DC2626' }}>www.rep.markets</Text> : <SourcingBrand wordmarkOnly />}
        {data.organizationName ? <Text style={styles.brand}>{data.organizationName}</Text> : null}
        {data.address ? <Text style={styles.detail}>{data.address}</Text> : null}
        {data.contact ? <Text style={styles.detail}>{data.contact}</Text> : null}
        {data.taxId ? <Text style={styles.detail}>TRN {data.taxId}</Text> : null}
        <Text style={styles.heading}>{isQuote ? 'QUOTE' : 'INVOICE'} <Text style={styles.invoiceNumber}> · {invoice.number}</Text></Text>
        <Text style={styles.detail}>{data.date}</Text>
        {isQuote && invoice.dueDate ? <Text style={styles.detail}>Valid until: {new Date(invoice.dueDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</Text> : null}
        {invoice.customer?.name ? <Text style={styles.detail}>{isQuote ? 'Prepared for:' : 'Bill to:'} <Text style={styles.label}>{invoice.customer.name}</Text></Text> : null}
        {!isQuote && invoice.customer?.isDropshipper && invoice.customer.dropshipperNumber ? <Text style={styles.detail}>Customer ID: {[invoice.customer.dropshipperPrefix, invoice.customer.dropshipperNumber].filter(Boolean).join('-')}</Text> : null}
        {data.customerAddress.length ? <Text style={styles.detail}>{data.customerAddress.join('\n')}</Text> : null}
        {!isQuote && data.status ? <Text style={styles.label}>{data.status}</Text> : null}
        <View style={{ marginTop: 7 }}>
          <InvoiceBarcode number={invoice.number} id={invoice.id} maxWidth={166} height={19} scale={1.12} />
        </View>
      </View>
      {!isQuote && data.dropshipOrder ? (
        <View style={{ marginTop: 8, padding: 6, borderRadius: 4, backgroundColor: '#f4f4f5', borderWidth: 0.5, borderColor: '#d4d4d8' }}>
          <Text style={styles.label}>DROPSHIPPER CUSTOMER · SHIP TO</Text>
          <Text style={styles.detail}><Text style={styles.label}>Order: </Text>{data.dropshipOrder.orderNumber || 'Not entered'}</Text>
          <Text style={styles.detail}><Text style={styles.label}>Recipient: </Text>{data.dropshipOrder.name || 'Not entered'}</Text>
          <Text style={styles.detail}><Text style={styles.label}>Address: </Text>{data.dropshipOrder.address.join('\n') || 'Not entered'}</Text>
          {data.dropshipOrder.phone ? <Text style={styles.detail}><Text style={styles.label}>Phone: </Text>{data.dropshipOrder.phone}</Text> : null}
          {data.dropshipOrder.method ? <Text style={styles.detail}><Text style={styles.label}>Shipping method: </Text>{data.dropshipOrder.method}</Text> : null}
          {data.dropshipOrder.carrier ? <Text style={styles.detail}><Text style={styles.label}>Carrier: </Text>{data.dropshipOrder.carrier}</Text> : null}
          {data.dropshipOrder.weight ? <Text style={styles.detail}><Text style={styles.label}>Weight: </Text>{data.dropshipOrder.weight}</Text> : null}
          {data.dropshipOrder.tracking ? <Text style={styles.detail}><Text style={styles.label}>Tracking: </Text>{data.dropshipOrder.tracking}</Text> : null}
        </View>
      ) : data.shipTo ? (
        <View style={{ marginTop: 8, padding: 6, borderRadius: 4, backgroundColor: '#f4f4f5' }}>
          <Text style={styles.label}>Ship to</Text>
          {data.shipTo.name ? <Text style={[styles.detail, styles.label]}>{data.shipTo.name}</Text> : null}
          {data.shipTo.address.length ? <Text style={styles.detail}>{data.shipTo.address.join('\n')}</Text> : null}
        </View>
      ) : null}
      <View style={styles.divider} />
      {data.items.map((item) => {
        const image = resolveImageSrcForPrint(item.image, baseUrl);
        return (
          <View key={item.id} style={styles.row}>
            {image ? <Image src={image} style={styles.photo} /> : null}
            <View style={styles.item}>
              <Text style={styles.label}>{item.title}</Text>
              {item.description ? <Text style={styles.detail}>{item.description}</Text> : null}
              <Text style={[styles.detail, styles.label]}>{item.quantity}</Text>
            </View>
            <Text style={styles.amount}>{item.amount}</Text>
          </View>
        );
      })}
      {data.totals.map(({ label, amount }) => (
        <View key={label} style={styles.totalRow}><Text>{label}</Text><Text>{amount}</Text></View>
      ))}
      <View style={styles.balance}><Text>{isQuote ? 'QUOTED TOTAL' : 'TOTAL DUE'}</Text><Text>{data.balance}</Text></View>
      <View style={{ marginTop: 7, paddingTop: 0, alignItems: 'center', gap: 5 }} wrap={false}>
        <Link src="https://wise.com/pay/me/ajmala214" style={{ width: 174, height: 30, textDecoration: 'none', borderWidth: 0, backgroundColor: 'transparent' }}>
          {buttonImages?.wise ? <Image src={buttonImages.wise} style={{ width: 174, height: 30, objectFit: 'contain', borderWidth: 0 }} /> : <View style={[styles.action, { width: 174, height: 30, borderColor: '#9fe870', backgroundColor: '#9fe870' }]}><Text style={{ fontWeight: 'bold', fontSize: 10, color: '#163300' }}>Pay with Wise</Text></View>}
        </Link>
        {!isQuote && !repMarkets && invoice.organizationId === 'cmrem7stc0002o30ltqmas7oh' && ['USD','AED','USDT'].includes(invoice.currency.toUpperCase()) && !['DRAFT','PAID','CANCELLED','VOID'].includes(invoice.status) && invoiceBalanceDue(invoice)>0 && downloadUrl && /^https:\/\/soloflow\.practicalthings\.store\/api\/pdf\/public-invoice\/[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(downloadUrl) ? (
          <Link src={downloadUrl + '/kem'} style={{ width: 174, height: 30, textDecoration: 'none' }}>
            <View style={[styles.action, { width: 174, height: 30, borderColor: '#171717', backgroundColor: '#171717' }]}>
              {buttonImages?.kem ? <Image src={buttonImages.kem} style={{width:44,height:17,objectFit:'contain'}} /> : <Text style={{fontFamily:'Helvetica-Bold',fontSize:15,color:'#ffffff',letterSpacing:-0.6}}>kem</Text>}
              <Text style={{fontSize:10,fontWeight:'bold',color:'#ffffff',marginLeft:4}}>Pay with Kem</Text>
            </View>
          </Link>
        ) : null}
        {isQuote ? (
          <Link src={downloadUrl ?? baseUrl} style={{ width: 174, height: 30, textDecoration: 'none' }}>
            <View style={[styles.action, { width: 174, height: 30, borderColor: '#e4001b', backgroundColor: '#e4001b' }]}>
              <Text style={{ fontSize: 10, fontWeight: 'bold', color: '#ffffff', letterSpacing: 0.4 }}>DOWNLOAD QUOTE</Text>
            </View>
          </Link>
        ) : (
          <Link src={downloadUrl!} style={{ width: 174, height: 30, textDecoration: 'none', borderWidth: 0, backgroundColor: 'transparent' }}>
            {buttonImages?.download ? <Image src={buttonImages.download} style={{ width: 174, height: 30, objectFit: 'contain', borderWidth: 0 }} /> : <View style={[styles.action, { width: 174, height: 30, borderColor: '#e4001b', backgroundColor: '#e4001b' }]}><Text style={{ fontWeight: 'bold', fontSize: 10, color: '#ffffff' }}>Download Official Invoice</Text></View>}
          </Link>
        )}
      </View>
      {invoice.notes ? <Text style={[styles.detail, { marginTop: 8 }]}>{invoice.notes}</Text> : null}
      <View style={styles.footer}>
        {!isQuote ? <InvoiceTrackingQr accent="#18181b" background="#ffffff" /> : null}
        {data.website ? <Text style={styles.detail}>{data.website}</Text> : null}
        {!repMarkets ? <Image src={sevenColorMark} style={{ width: 24, height: 24, marginTop: 8, objectFit: 'contain' }} /> : null}
      </View>
      {repMarkets ? (
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'space-around' }}>
          {[0, 1, 2].map((i) => (
            <Text key={i} style={{ fontFamily: 'Times-Bold', fontSize: 25, color: '#DC2626', opacity: 0.12, transform: 'rotate(-30deg)', textAlign: 'center' }}>www.rep.markets</Text>
          ))}
        </View>
      ) : null}
    </Page>
  );
}
