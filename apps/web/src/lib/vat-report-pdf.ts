import type { VatReturnReport } from '@/lib/api';

const money = (value: number) =>
  value.toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Text the built-in PDF font can draw; other scripts would come out as garbage. */
export function pdfSafeText(value: string) {
  return /^[\x20-\x7e\xa0-\xff]*$/.test(value) ? value : null;
}

export function vatReportRows(report: VatReturnReport): [string, string, string][] {
  const { issued, paid } = report.salesBasis;
  const input = report.boxes.box9.vatAmount;
  return [
    ['Number of invoices', String(issued.invoiceCount), String(paid.invoiceCount)],
    ['Sales with VAT (before VAT)', money(issued.salesWithVatAed), money(paid.salesWithVatAed)],
    ['Sales without VAT', money(issued.salesWithoutVatAed), money(paid.salesWithoutVatAed)],
    ['VAT on sales', money(issued.outputVatAed), money(paid.outputVatAed)],
    ['Less: VAT on purchases', money(input), money(input)],
    ['Net VAT (minus = refund)', money(issued.netVatAed), money(paid.netVatAed)],
  ];
}

export async function buildVatReportPdf(report: VatReturnReport, companyName: string): Promise<File> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const left = 15;
  const right = 195;
  let y = 20;
  const line = (gap: number) => {
    y += gap;
    if (y > 280) {
      doc.addPage();
      y = 20;
    }
  };

  doc.setFont('helvetica', 'bold').setFontSize(16).text('UAE VAT report', left, y);
  doc.setFont('helvetica', 'normal').setFontSize(10);
  line(7);
  doc.text(pdfSafeText(companyName) ?? '', left, y);
  line(5);
  doc.text(`TRN: ${report.companyTrn ?? 'not set'}`, left, y);
  line(5);
  doc.text(`Period: ${report.period.from} to ${report.period.to}    File and pay by: ${report.period.filingDueDate}`, left, y);

  line(12);
  doc.setFont('helvetica', 'bold');
  doc.text('Amounts in AED', left, y);
  doc.text('All issued invoices', 145, y, { align: 'right' });
  doc.text('Paid invoices only', right, y, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  for (const [label, issued, paid] of vatReportRows(report)) {
    line(7);
    doc.text(label, left, y);
    doc.text(issued, 145, y, { align: 'right' });
    doc.text(paid, right, y, { align: 'right' });
  }

  line(12);
  doc.setFont('helvetica', 'bold').text('Issued invoices', left, y);
  doc.setFont('helvetica', 'normal').setFontSize(9);
  for (const row of report.issuedLines) {
    line(6);
    doc.text(row.issueDate.slice(0, 10), left, y);
    doc.text((pdfSafeText(row.number) ?? '').slice(0, 20), 37, y);
    // A name this font cannot draw is left out; the invoice number still identifies the row.
    doc.text((pdfSafeText(row.partyName) ?? '').slice(0, 34), 75, y);
    doc.text(row.status === 'PAID' ? 'Paid' : 'Not fully paid', 135, y);
    doc.text(money(row.netAmountAed ?? 0), 175, y, { align: 'right' });
    doc.text(money(row.vatAmountAed), right, y, { align: 'right' });
  }

  line(10);
  doc.setFontSize(8);
  const notes = [
    'Worksheet to help prepare a VAT return. Check the figures with your accountant before filing.',
    ...(report.unconvertedCount > 0
      ? [`${report.unconvertedCount} foreign-currency record(s) are NOT included because currency conversion is switched off.`]
      : []),
  ];
  for (const note of notes) {
    doc.text(note, left, y);
    line(4);
  }

  return new File([doc.output('blob')], `VAT-${report.period.from}-to-${report.period.to}.pdf`, { type: 'application/pdf' });
}
