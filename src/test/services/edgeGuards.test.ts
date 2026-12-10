import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { appOrigin, isOwnUrl } from '@shared/urls.ts';
import { fromName } from '@shared/signing/email.ts';
import { signedByProvider } from '@shared/tracking/signature.ts';

const SITE = 'https://www.qwohter.com';

describe('links built from a request', () => {
  it('only lead to our site or localhost', () => {
    expect(isOwnUrl('https://www.qwohter.com/settings?tab=billing', SITE)).toBe(true);
    expect(isOwnUrl('http://localhost:8092/x', SITE)).toBe(true);
    for (const bad of ['https://evil.com', 'https://www.qwohter.com.evil.com/', 'javascript:alert(1)', '', undefined]) {
      expect(isOwnUrl(bad, SITE)).toBe(false);
    }
  });
  it('use a requested origin only when it is localhost', () => {
    expect(appOrigin('http://127.0.0.1:5173', SITE)).toBe('http://127.0.0.1:5173');
    expect(appOrigin('https://evil.com', SITE)).toBe(SITE);
    expect(appOrigin(undefined, SITE)).toBe(SITE);
  });
});

describe('From display name', () => {
  it('cannot add an address or break the quoting', () => {
    expect(fromName('Acme <ceo@evil.com>, "x"')).toBe('Acme ceo@evil.com x');
    expect(fromName('')).toBe('Qwohter');
  });
});

describe('tracking webhook signatures', () => {
  const body = '{"msg":{"id":"1"}}';
  const secret = 'whsec';
  it('accepts the provider signature and nothing else', async () => {
    const aftership = createHmac('sha256', secret).update(body).digest('base64');
    expect(await signedByProvider('aftership', body, new Headers({ 'aftership-hmac-sha256': aftership }), secret)).toBe(true);
    const easypost = `hmac-sha256-hex=${createHmac('sha256', secret).update(body).digest('hex')}`;
    expect(await signedByProvider('easypost', body, new Headers({ 'x-hmac-signature': easypost }), secret)).toBe(true);
    expect(await signedByProvider('aftership', body + ' ', new Headers({ 'aftership-hmac-sha256': aftership }), secret)).toBe(false);
    expect(await signedByProvider('aftership', body, new Headers(), secret)).toBe(false);
  });
});
