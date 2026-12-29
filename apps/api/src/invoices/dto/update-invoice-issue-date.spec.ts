import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { UpdateInvoiceDto } from './invoice.dto';

describe('UpdateInvoiceDto issueDate', () => {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const metadata = { type: 'body' as const, metatype: UpdateInvoiceDto };

  it.each(['SENT', 'PARTIAL', 'PAID'])('accepts a date for %s invoices', async (status) => {
    const result = await pipe.transform({ status, issueDate: '2026-12-15' }, metadata);
    expect(result.issueDate).toBe('2026-12-15');
  });

  it.each(['', null, '2026-02-30', 'invalid'])('rejects an invalid date: %s', async (issueDate) => {
    await expect(pipe.transform({ issueDate }, metadata)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('does not require the date for unrelated updates', async () => {
    const result = await pipe.transform({ notes: 'unchanged date' }, metadata);
    expect(result.issueDate).toBeUndefined();
  });
});
