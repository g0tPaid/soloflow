import { ConfigService } from '@nestjs/config';
import { StorageService } from './storage.service';

describe('StorageService S3 request signing', () => {
  it('matches the independently calculated SigV4 signature for a PUT request', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-20T00:00:00.000Z'));
    const originalFetch=global.fetch;
    const fetchMock=jest.fn().mockResolvedValue({ok:true});
    global.fetch=fetchMock;
    try {
      const service=new StorageService(new ConfigService({
        PROJECT_ASSETS_ENDPOINT:'https://t3.storageapi.dev',
        PROJECT_ASSETS_BUCKET:'test-bucket',
        PROJECT_ASSETS_REGION:'auto',
        PROJECT_ASSETS_URL_STYLE:'virtual-host',
        PROJECT_ASSETS_ACCESS_KEY_ID:'test-key',
        PROJECT_ASSETS_SECRET_ACCESS_KEY:'test-secret',
      }));
      await service.upload(Buffer.from('cabinet-test'),'customer-cabinet/test.txt','text/plain');
      const [url,init]=fetchMock.mock.calls[0];
      expect(url.toString()).toBe('https://test-bucket.t3.storageapi.dev/customer-cabinet/test.txt');
      expect(init.headers.authorization).toBe('AWS4-HMAC-SHA256 Credential=test-key/20261220/auto/s3/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=d414943b621ae018a2031c3e3cc11eae2f93f0ae38e143d4c586b55703002c0d');
    } finally {
      global.fetch=originalFetch;
      jest.useRealTimers();
    }
  });
});
