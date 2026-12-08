import {
  BadRequestException, Controller, Delete, ForbiddenException, Get, Headers, Post,
  Query, Req, Res, ServiceUnavailableException, UseGuards,
} from '@nestjs/common';
import { TENANT_HEADER } from '@flowbooks/shared';
import { randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { digest, open, seal } from '../google-calendar/google-calendar-crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

const path = '/api/v1/google-business-profile/callback';
const redirect = 'https://soloflow.practicalthings.store' + path;
const scope = 'https://www.googleapis.com/auth/business.manage';
const cookie = 'soloflow_business_profile_oauth';
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'lax' as const, path };
type AuthRequest = { user: { sub: string } };
type OAuthState = { org: string; user: string; verifier: string; proof: string };
type Page = { nextPageToken?: string };
type Account = { name: string };
type Location = { name: string; title: string; storeCode?: string };
const identity = (org: string, user: string) => ({ organizationId_userId: { organizationId: org, userId: user } });
const context = (org: string, user: string) => JSON.stringify(['business-profile', org, user]);

@Controller('google-business-profile')
export class GoogleBusinessProfileController {
  constructor(private readonly prisma: PrismaService, private readonly redis: RedisService) {}

  private config() {
    const id = process.env.GOOGLE_BUSINESS_PROFILE_CLIENT_ID;
    const secret = process.env.GOOGLE_BUSINESS_PROFILE_CLIENT_SECRET;
    return id && secret ? { id, secret } : null;
  }

  private async admin(org: string, user: string) {
    if (!org || !user) throw new ForbiddenException('Select an organization.');
    const member = await this.prisma.organizationMember.findUnique({
      where: identity(org, user),
      select: { role: true, user: { select: { suspendedAt: true } } },
    });
    if (!member || member.user.suspendedAt || !['OWNER', 'ADMIN'].includes(member.role)) {
      throw new ForbiddenException('Business Profile requires organization administrator access.');
    }
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  async status(@Headers(TENANT_HEADER) org: string, @Req() req: AuthRequest) {
    await this.admin(org, req.user.sub);
    const configured = !!this.config();
    const connection = configured && await this.prisma.googleBusinessProfileConnection.findUnique({
      where: identity(org, req.user.sub), select: { userId: true },
    });
    return { configured, connected: !!connection };
  }

  @Post('connect')
  @UseGuards(JwtAuthGuard)
  async connect(@Headers(TENANT_HEADER) org: string, @Req() req: AuthRequest, @Res({ passthrough: true }) res: Response) {
    const user = req.user.sub;
    await this.admin(org, user);
    const config = this.config();
    if (!config) throw new ServiceUnavailableException('Business Profile OAuth is not configured.');
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(48).toString('base64url');
    const proof = randomBytes(32).toString('base64url');
    const payload: OAuthState = { org, user, verifier, proof: digest(proof) };
    await this.redis.getClient().set('business-profile-oauth:' + digest(state), JSON.stringify(payload), 'EX', 600);
    res.cookie(cookie, proof, { ...cookieOptions, maxAge: 600000 });
    const params = new URLSearchParams({
      client_id: config.id, redirect_uri: redirect, response_type: 'code', scope,
      access_type: 'offline', prompt: 'consent select_account', state,
      code_challenge: digest(verifier), code_challenge_method: 'S256',
    });
    return { url: 'https://accounts.google.com/o/oauth2/v2/auth?' + params };
  }

  @Get('callback')
  async callback(@Query('state') state: unknown, @Query('code') code: unknown, @Req() req: Request, @Res() res: Response) {
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.clearCookie(cookie, cookieOptions);
    try {
      if (typeof state !== 'string' || !/^[\w-]{43}$/.test(state) || typeof code !== 'string' || !code || code.length > 4096) {
        throw new BadRequestException('Invalid authorization response.');
      }
      const proof = req.headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith(cookie + '='))?.slice(cookie.length + 1);
      const key = 'business-profile-oauth:' + digest(state);
      const redis = this.redis.getClient();
      const raw = await redis.get(key);
      if (!raw || !proof) throw new BadRequestException('Authorization expired.');
      const payload = JSON.parse(raw) as OAuthState;
      if (payload.proof !== digest(proof) || await redis.del(key) !== 1) throw new BadRequestException('Authorization expired.');
      const { org, user, verifier } = payload;
      await this.admin(org, user);
      const config = this.config();
      if (!config) throw new ServiceUnavailableException();
      const tokens = await this.token(new URLSearchParams({
        client_id: config.id, client_secret: config.secret, redirect_uri: redirect,
        code, code_verifier: verifier, grant_type: 'authorization_code',
      }));
      if (!tokens.refresh_token || !tokens.scope?.split(' ').includes(scope)) throw new BadRequestException('Google authorization was incomplete.');
      const encryptedRefreshToken = seal(tokens.refresh_token, config.secret, context(org, user));
      await this.prisma.googleBusinessProfileConnection.upsert({
        where: identity(org, user),
        create: { organizationId: org, userId: user, encryptedRefreshToken },
        update: { encryptedRefreshToken },
      });
      return res.redirect(303, '/business-profile?google=connected');
    } catch {
      return res.redirect(303, '/business-profile?google=connection_failed');
    }
  }

  @Delete('connection')
  @UseGuards(JwtAuthGuard)
  async disconnect(@Headers(TENANT_HEADER) org: string, @Req() req: AuthRequest) {
    await this.admin(org, req.user.sub);
    await this.prisma.googleBusinessProfileConnection.deleteMany({ where: { organizationId: org, userId: req.user.sub } });
    return { connected: false };
  }

  @Get('locations')
  @UseGuards(JwtAuthGuard)
  async locations(@Headers(TENANT_HEADER) org: string, @Req() req: AuthRequest) {
    const user = req.user.sub;
    await this.admin(org, user);
    const config = this.config();
    if (!config) throw new ServiceUnavailableException('Business Profile OAuth is not configured.');
    const connection = await this.prisma.googleBusinessProfileConnection.findUnique({ where: identity(org, user) });
    if (!connection) throw new BadRequestException('Connect your Google Business Profile first.');
    let refresh: string;
    try {
      refresh = open(connection.encryptedRefreshToken, config.secret, context(org, user));
    } catch {
      throw new BadRequestException('Reconnect your Google account.');
    }
    const token = await this.token(new URLSearchParams({
      client_id: config.id, client_secret: config.secret, refresh_token: refresh, grant_type: 'refresh_token',
    }));
    if (!token.access_token) throw new BadRequestException('Reconnect your Google account.');
    const accessToken = token.access_token;
    const accountsUrl = new URL('https://mybusinessaccountmanagement.googleapis.com/v1/accounts');
    accountsUrl.searchParams.set('pageSize', '20');
    const locations = new Map<string, Location>();
    do {
      const accounts = await this.googleGet<Page & { accounts?: Account[] }>(accountsUrl, accessToken);
      for (const account of accounts.accounts ?? []) {
        if (!/^accounts\/\d+$/.test(account.name)) continue;
        const url = new URL('https://mybusinessbusinessinformation.googleapis.com/v1/' + account.name + '/locations');
        url.searchParams.set('readMask', 'name,title,storeCode');
        url.searchParams.set('pageSize', '100');
        do {
          const page = await this.googleGet<Page & { locations?: Location[] }>(url, accessToken);
          for (const location of page.locations ?? []) {
            locations.set(location.name, { name: location.name, title: location.title, storeCode: location.storeCode });
          }
          if (!page.nextPageToken) break;
          url.searchParams.set('pageToken', page.nextPageToken);
        } while (true);
      }
      if (!accounts.nextPageToken) break;
      accountsUrl.searchParams.set('pageToken', accounts.nextPageToken);
    } while (true);
    return { locations: [...locations.values()] };
  }

  private async token(body: URLSearchParams) {
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new BadRequestException('Google authorization failed or expired. Reconnect your Google account.');
    return await response.json() as { access_token?: string; refresh_token?: string; scope?: string };
  }

  private async googleGet<T>(url: URL, token: string): Promise<T> {
    const response = await fetch(url, {
      headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(12000),
    });
    if (response.status === 403) throw new ForbiddenException('Google denied Business Profile access. Check the enabled APIs and your Google account permissions.');
    if (!response.ok) throw new ServiceUnavailableException('Google Business Profile could not be read. Try again.');
    return await response.json() as T;
  }
}
