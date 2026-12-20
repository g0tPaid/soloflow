import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash, createHmac } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { copyFile, mkdir, stat } from 'node:fs/promises';

export interface UploadResult {
  key: string;
  url: string;
}

type S3Address = { url: URL; host: string };
type SignedHeaders = { url: URL; headers: Record<string, string> };

const EMPTY_SHA256 = createHash('sha256').update('').digest('hex');

function awsEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, char =>
    '%' + char.charCodeAt(0).toString(16).toUpperCase(),
  );
}

async function hashFile(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

@Injectable()
export class StorageService {
  private readonly provider: string;
  private readonly localPath: string;

  constructor(private config: ConfigService) {
    this.provider = config.get('PROJECT_ASSETS_ENDPOINT') ? 's3' : config.get('STORAGE_PROVIDER', 'local');
    this.localPath = config.get('STORAGE_LOCAL_PATH', './uploads');
    if (this.provider === 'local') fs.mkdirSync(this.localPath, { recursive: true });
  }

  isRemote(): boolean {
    return this.provider === 's3';
  }

  async upload(file: Buffer, key: string, contentType?: string): Promise<UploadResult> {
    this.assertKey(key);
    if (this.provider === 's3') {
      await this.request('PUT', key, createHash('sha256').update(file).digest('hex'), file, contentType, file.length);
    } else {
      const filePath = path.join(this.localPath, key);
      await mkdir(path.dirname(filePath), { recursive: true });
      await fs.promises.writeFile(filePath, file);
    }
    return { key, url: this.getUrl(key) };
  }

  async uploadFile(filePath: string, key: string, contentType?: string): Promise<UploadResult> {
    this.assertKey(key);
    if (this.provider === 's3') {
      const [payloadHash, info] = await Promise.all([hashFile(filePath), stat(filePath)]);
      await this.request('PUT', key, payloadHash, createReadStream(filePath), contentType, info.size);
    } else {
      const destination = path.join(this.localPath, key);
      await mkdir(path.dirname(destination), { recursive: true });
      await copyFile(filePath, destination);
    }
    return { key, url: this.getUrl(key) };
  }

  async readStream(key: string): Promise<Readable> {
    this.assertKey(key);
    if (this.provider !== 's3') return createReadStream(path.join(this.localPath, key));
    const signed = this.signedHeaders('GET', key, EMPTY_SHA256);
    const response = await fetch(signed.url, { method: 'GET', headers: signed.headers });
    if (!response.ok || !response.body) throw new Error('Project image could not be read from object storage');
    return Readable.fromWeb(response.body as never);
  }

  async delete(key: string): Promise<void> {
    this.assertKey(key);
    if (this.provider === 's3') {
      await this.request('DELETE', key, EMPTY_SHA256);
      return;
    }
    const filePath = path.join(this.localPath, key);
    if (fs.existsSync(filePath)) await fs.promises.unlink(filePath);
  }

  getUrl(key: string): string {
    if (this.provider === 's3') return this.address(key).url.toString();
    return `/uploads/${key}`;
  }

  private assertKey(key: string) {
    if (!key || key.startsWith('/') || key.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new Error('Invalid storage key');
    }
  }

  private address(key: string): S3Address {
    const endpointValue = this.config.get<string>('PROJECT_ASSETS_ENDPOINT');
    const bucket = this.config.get<string>('PROJECT_ASSETS_BUCKET');
    const style = this.config.get<string>('PROJECT_ASSETS_URL_STYLE', 'virtual-host');
    if (!endpointValue || !bucket) throw new Error('Project asset object storage is not configured');
    const endpoint = new URL(endpointValue);
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error('Invalid project asset storage endpoint');
    }
    const url = new URL(endpoint.toString());
    if (style === 'virtual-host') {
      url.hostname = `${bucket}.${endpoint.hostname}`;
      url.pathname = `${endpoint.pathname.replace(/\/$/, '')}/${key.split('/').map(awsEncode).join('/')}`;
    } else {
      url.pathname = `${endpoint.pathname.replace(/\/$/, '')}/${bucket}/${key.split('/').map(awsEncode).join('/')}`;
    }
    url.search = '';
    url.hash = '';
    return { url, host: url.host };
  }

  private signingKey(secret: string, date: string, region: string): Buffer {
    const dateKey = createHmac('sha256', `AWS4${secret}`).update(date).digest();
    const regionKey = createHmac('sha256', dateKey).update(region).digest();
    const serviceKey = createHmac('sha256', regionKey).update('s3').digest();
    return createHmac('sha256', serviceKey).update('aws4_request').digest();
  }

  private signedHeaders(method: string, key: string, payloadHash: string, contentType?: string): SignedHeaders {
    const address = this.address(key);
    const accessKey = this.config.get<string>('PROJECT_ASSETS_ACCESS_KEY_ID');
    const secret = this.config.get<string>('PROJECT_ASSETS_SECRET_ACCESS_KEY');
    const region = this.config.get<string>('PROJECT_ASSETS_REGION', 'auto');
    if (!accessKey || !secret) throw new Error('Project asset storage credentials are not configured');
    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
    const date = amzDate.slice(0, 8);
    const scope = `${date}/${region}/s3/aws4_request`;
    const canonicalHeaders = `host:${address.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
    const canonicalRequest = `${method}\n${address.url.pathname}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, createHash('sha256').update(canonicalRequest).digest('hex')].join('\n');
    const signature = createHmac('sha256', this.signingKey(secret, date, region)).update(stringToSign).digest('hex');
    return {
      url: address.url,
      headers: {
        'x-amz-date': amzDate,
        'x-amz-content-sha256': payloadHash,
        ...(contentType ? { 'content-type': contentType } : {}),
        authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
      },
    };
  }

  private async request(
    method: string,
    key: string,
    payloadHash: string,
    body?: Buffer | Readable,
    contentType?: string,
    contentLength?: number,
  ): Promise<void> {
    const signed = this.signedHeaders(method, key, payloadHash, contentType);
    const headers: Record<string, string> = { ...signed.headers };
    if (contentLength !== undefined) headers['content-length'] = String(contentLength);
    const init: RequestInit & { duplex?: 'half' } = { method, headers };
    if (body) {
      init.body = body as unknown as BodyInit;
      if (!Buffer.isBuffer(body)) init.duplex = 'half';
    }
    const response = await fetch(signed.url, init);
    if (!response.ok) throw new Error(`Project image object storage request failed (${response.status})`);
  }
}
