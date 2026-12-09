import { Buffer } from 'node:buffer';
import { officialNdaSealBase64 } from './nda-official-seal';
import { writeCompanyLogo } from './nda-company-logo';

export type CustomerNdaSnapshot = {
  number: string;
  createdAt: string;
  effectiveDate: string;
  company: {
    legalName: string;
    tradingName: string;
    representative: string;
    title: string;
    address?: string;
    email?: string;
    phone?: string;
    website?: string;
  };
  customer: {
    name: string;
    company?: string;
    email?: string;
    phone?: string;
    address?: string;
  };
  clauses: Array<{ title: string; body: string }>;
};

function ascii(value: unknown) {
  return String(value ?? '').normalize('NFKD').replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrap(value: string, max = 94) {
  const words = value.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    if ((line + ' ' + word).length > max) {
      if (line) lines.push(line);
      line = word;
    } else {
      line = line ? line + ' ' + word : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function imageObject(bytes: Buffer, width: number, height: number, imageSettings: string) {
  return Buffer.concat([
    Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} ${imageSettings} /BitsPerComponent 8 /Length ${bytes.length} >>\nstream\n`, 'ascii'),
    bytes,
    Buffer.from('\nendstream', 'ascii'),
  ]);
}

export function createCustomerNdaPdf(snapshot: CustomerNdaSnapshot, signatureData?: string | null, signedAt?: Date | null, consentText?: string | null, audit?: { ip?: string | null; userAgent?: string | null }): Buffer {
  const pages: string[] = [];
  let commands: string[] = [];
  let y = 780;

  const beginPage = () => {
    if (commands.length) {
      commands.push('0.82 0.84 0.88 RG 48 42 m 547 42 l S');
      commands.push('0.38 0.41 0.47 rg BT /F1 8 Tf 1 0 0 1 48 27 Tm (Sourcing Center - Confidential) Tj ET');
      pages.push(commands.join('\n') + '\n');
    }
    commands = ['0.89 0.07 0.20 rg 0 826 595 16 re f', 'q 156 0 0 38.1 48 781 cm /Logo Do Q'];
    y = 790;
    text('CONFIDENTIAL LEGAL DOCUMENT', 9, true, 221, '0.55 0.12 0.21');
    y -= 10;
  };

  const text = (value: string, size = 10, bold = false, x = 48, color = '0.12 0.16 0.23') => {
    commands.push(`${color} rg BT /${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${ascii(value)}) Tj ET`);
    y -= size + 5;
  };

  const paragraph = (value: string, size = 9.3) => {
    for (const line of wrap(value, 98)) {
      if (y < 70) beginPage();
      text(line, size);
    }
  };

  beginPage();
  text('MUTUAL NON-DISCLOSURE', 22, true);
  text('AGREEMENT', 22, true);
  y -= 12;
  text('PARTY A: ' + snapshot.company.legalName, 10, true);
  text('Trading as ' + snapshot.company.tradingName, 9.5);
  text('Representative: ' + snapshot.company.representative + ' - ' + snapshot.company.title, 9.5);
  if (snapshot.company.address) paragraph('Company address: ' + snapshot.company.address, 9);
  if (snapshot.company.email) text('Company email: ' + snapshot.company.email, 9);
  if (snapshot.company.phone) text('Company phone: ' + snapshot.company.phone, 9);
  text('PARTY B: ' + snapshot.customer.name, 10, true);
  if (snapshot.customer.company) text('Customer company: ' + snapshot.customer.company, 9.5);
  if (snapshot.customer.email) text('Customer email: ' + snapshot.customer.email, 9);
  if (snapshot.customer.phone) text('Customer phone: ' + snapshot.customer.phone, 9);
  if (snapshot.customer.address) paragraph('Customer address: ' + snapshot.customer.address, 9);
  text('Agreement date: Effective on the date of the Customer electronic signature', 9);
  y -= 12;

  for (const clause of snapshot.clauses) {
    const lines = wrap(clause.body, 98);
    const height = 24 + lines.length * 14;
    if (y - height < 65) beginPage();
    text(clause.title, 10.2, true);
    for (const line of lines) text(line, 9.1);
    y -= 7;
  }

  beginPage();
  text('PARTY DETAILS AND SIGNATURES', 15, true);
  y -= 14;
  const partyTop = y;
  text('PARTY A - SOURCING CENTER', 11, true);
  text(snapshot.company.legalName, 9.5);
  text('Representative: ' + snapshot.company.representative, 9);
  text(snapshot.company.title, 9);
  text('Execution location: Xiamen, China', 9);
  text('Company signature and seal affixed electronically', 8.5);
  commands.push('q 220 0 0 106 48 500 cm /Seal Do Q');

  y = partyTop;
  text('PARTY B - CUSTOMER', 11, true, 320);
  text('Name: ' + snapshot.customer.name, 9.5, false, 320);
  if (snapshot.customer.company) text('Company: ' + snapshot.customer.company, 9, false, 320);
  if (snapshot.customer.phone) text('Phone: ' + snapshot.customer.phone, 9, false, 320);
  if (signatureData && signedAt) {
    text('Customer electronic signature', 8.5, false, 320);
    commands.push('q 210 0 0 56 320 500 cm /CustomerSig Do Q');
  } else {
    text('Ready for customer digital signature', 8.5, false, 320);
  }
  y = 440;
  text('Electronic signing record', 12, true);
  text('NDA reference: ' + snapshot.number, 9);
  text('Company execution location: Xiamen, China', 9);
  if (signedAt && signatureData) {
    text('Status: Digitally signed by customer', 10, true, 48, '0.13 0.38 0.25');
    text('Customer signed at: ' + signedAt.toISOString(), 9);
    if (consentText) paragraph('Recorded consent: ' + consentText, 8.2);
    text('Verification: customer-specific private dashboard signing link', 8.2);
    if (audit?.ip) paragraph('Network address recorded: ' + audit.ip, 8.2);
    if (audit?.userAgent) paragraph('Browser recorded: ' + audit.userAgent, 8.2);
    paragraph('The original consent and signing metadata are retained with the completed agreement.', 8.2);
  } else {
    text('Status: Ready for review and digital signature', 10, true, 48, '0.13 0.38 0.25');
    paragraph('The customer may review and sign securely using their private dashboard link. The signing date and consent will be recorded when the customer signs.', 8.2);
    text('DRAFT - This copy is not an executed agreement.', 9, true, 48, '0.55 0.12 0.21');
  }
  if (commands.length) {
    commands.push('0.82 0.84 0.88 RG 48 42 m 547 42 l S');
    commands.push('0.38 0.41 0.47 rg BT /F1 8 Tf 1 0 0 1 48 27 Tm (Sourcing Center - Confidential) Tj ET');
    pages.push(commands.join('\n') + '\n');
  }

  const sealBytes = Buffer.from(officialNdaSealBase64, 'base64');
  const signatureBytes = signatureData ? Buffer.from(signatureData.slice('data:image/jpeg;base64,'.length), 'base64') : null;
  const firstImageId = 5 + pages.length * 2;
  const sealId = firstImageId;
  const logoId = sealId + 1;
  const logoMaskId = logoId + 1;
  const customerSignatureId = signatureBytes ? logoMaskId + 1 : null;
  const objects: Buffer[] = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'ascii'),
    Buffer.from('', 'ascii'),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', 'ascii'),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>', 'ascii'),
  ];

  pages.forEach((content) => {
    const pageId = objects.length + 1;
    const xobjects = customerSignatureId
      ? `/XObject << /Seal ${sealId} 0 R /Logo ${logoId} 0 R /CustomerSig ${customerSignatureId} 0 R >>`
      : `/XObject << /Seal ${sealId} 0 R /Logo ${logoId} 0 R >>`;
    objects.push(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> ${xobjects} >> /Contents ${pageId + 1} 0 R >>`, 'ascii'));
    const contentBytes = Buffer.from(content, 'ascii');
    objects.push(Buffer.concat([
      Buffer.from(`<< /Length ${contentBytes.length} >>\nstream\n`, 'ascii'),
      contentBytes,
      Buffer.from('endstream', 'ascii'),
    ]));
  });

  objects[1] = Buffer.from(`<< /Type /Pages /Kids [${Array.from({ length: pages.length }, (_, index) => 5 + index * 2 + ' 0 R').join(' ')}] /Count ${pages.length} >>`, 'ascii');
  objects.push(imageObject(sealBytes, 360, 173, '/ColorSpace /DeviceRGB /Filter /DCTDecode'));
  writeCompanyLogo((id, base64, width, height, imageSettings) => {
    objects.push(imageObject(Buffer.from(base64, 'base64'), width, height, imageSettings));
  }, logoId, logoMaskId);
  if (signatureBytes) objects.push(imageObject(signatureBytes, 900, 240, '/ColorSpace /DeviceRGB /Filter /DCTDecode'));

  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n', 'ascii')];
  const offsets = [0];
  let offset = parts[0].length;
  objects.forEach((object, index) => {
    offsets.push(offset);
    const wrapped = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`, 'ascii'), object, Buffer.from('\nendobj\n', 'ascii')]);
    parts.push(wrapped);
    offset += wrapped.length;
  });
  const xrefOffset = offset;
  const xref = [
    `xref\n0 ${objects.length + 1}\n`,
    '0000000000 65535 f \n',
    ...offsets.slice(1).map(value => String(value).padStart(10, '0') + ' 00000 n \n'),
  ].join('');
  parts.push(Buffer.from(xref + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`, 'ascii'));
  return Buffer.concat(parts);
}
