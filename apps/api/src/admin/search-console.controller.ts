import { Controller, Get, Query, UseGuards, BadRequestException, ServiceUnavailableException, BadGatewayException } from '@nestjs/common';
import { createSign } from 'node:crypto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SuperAdminGuard } from './admin.service';

type Row = { keys?: string[]; clicks: number; impressions: number; ctr: number; position: number };
const tokenUrl = 'https://oauth2.googleapis.com/token';
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
function shiftDate(date: string, days: number) {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

@Controller('admin/search-console')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
export class SearchConsoleController {
  private token?: { value: string; expires: number; credentials: string };
  private async accessToken(raw: string): Promise<string> {
    if (this.token && this.token.credentials === raw && this.token.expires > Date.now() + 60000) return this.token.value;
    try {
      const credentials = JSON.parse(raw);
      if (credentials.type !== 'service_account' || typeof credentials.client_email !== 'string' || typeof credentials.private_key !== 'string') throw new Error();
      const iat = Math.floor(Date.now() / 1000);
      const payload = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({
        iss: credentials.client_email, scope: 'https://www.googleapis.com/auth/webmasters.readonly',
        aud: tokenUrl, iat, exp: iat + 3600,
      });
      const assertion = payload + '.' + createSign('RSA-SHA256').update(payload).end().sign(credentials.private_key).toString('base64url');
      const response = await fetch(tokenUrl, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error();
      const body = await response.json() as { access_token?: string; expires_in?: number };
      if (!body.access_token) throw new Error();
      this.token = { value: body.access_token, expires: Date.now() + (body.expires_in ?? 3600) * 1000, credentials: raw };
      return body.access_token;
    } catch {
      throw new ServiceUnavailableException('Could not authenticate with Google Search Console. Check the service account credentials in Railway.');
    }
  }

  @Get('report')
  async report(@Query('days') days = '28') {
    if (!['7', '28', '90'].includes(days)) throw new BadRequestException('Choose 7, 28 or 90 days.');
    const raw = process.env.GOOGLE_SEARCH_CONSOLE_CREDENTIALS;
    const site = process.env.GOOGLE_SEARCH_CONSOLE_SITE_URL?.trim();
    if (!raw || !site) throw new ServiceUnavailableException('Google Search Console credentials or property are not configured.');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const endDate = shiftDate(today, -3);
    const startDate = shiftDate(endDate, 1 - Number(days));
    const token = await this.accessToken(raw);
    const url = 'https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent(site) + '/searchAnalytics/query';
    const query = async (dimensions: string[], rowLimit: number): Promise<Row[]> => {
      let response: Response;
      try {
        response = await fetch(url, {
          method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ startDate, endDate, dimensions, rowLimit, type: 'web', dataState: 'final' }),
          signal: AbortSignal.timeout(20000),
        });
      } catch { throw new BadGatewayException('Google Search Console is temporarily unreachable.'); }
      if (response.status === 403 || response.status === 404) throw new BadGatewayException('Check that the Search Console API is enabled and the service account has access to the exact configured property.');
      if (!response.ok) throw new BadGatewayException('Google Search Console could not return the report. Try again later.');
      const body = await response.json() as { rows?: Row[] };
      return body.rows ?? [];
    };
    const [totals, daily, queries, pages, countries] = await Promise.all([
      query([], 1), query(['date'], 90), query(['query'], 50), query(['page'], 50), query(['country'], 50),
    ]);
    return { site, startDate, endDate, totals: totals[0] ?? null, daily, queries, pages, countries };
  }
}
