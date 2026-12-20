import { describe, expect, it } from 'vitest';

import {
  createTestSigner,
  signAccessToken,
  TEST_AUDIENCE,
  TEST_TEAM_DOMAIN,
} from './__fixtures__/access-token';
import { checkAccessRequest } from './access-gate';
import { ACCESS_JWT_HEADER } from './cloudflare-access';
import type { AuthConfig } from './config';

const signer = createTestSigner();
const accessConfig: AuthConfig = {
  mode: 'cloudflare-access',
  ownerEmail: 'owner@example.com',
  teamDomain: TEST_TEAM_DOMAIN,
  audience: TEST_AUDIENCE,
};

function withToken(token: string): Headers {
  return new Headers({ [ACCESS_JWT_HEADER]: token });
}

describe('checkAccessRequest', () => {
  it('lets the owner through with a valid token', async () => {
    const result = await checkAccessRequest(
      withToken(signAccessToken(signer.privateKey)),
      accessConfig,
      signer.fetchCerts,
    );
    expect(result).toEqual({ ok: true, data: { email: 'owner@example.com' } });
  });

  it('rejects a request without the Access header', async () => {
    const result = await checkAccessRequest(new Headers(), accessConfig, signer.fetchCerts);
    expect(result.ok ? '' : result.error.message).toBe('Missing Access token');
  });

  it('rejects a valid token for another email', async () => {
    const token = signAccessToken(signer.privateKey, { email: 'guest@example.com' });
    const result = await checkAccessRequest(withToken(token), accessConfig, signer.fetchCerts);
    expect(result.ok ? '' : result.error.message).toBe('Access email is not the owner');
  });

  it('lets every request through as the owner in local mode', async () => {
    const result = await checkAccessRequest(new Headers(), {
      mode: 'local',
      ownerEmail: 'demo@sm-dashboard.local',
    });
    expect(result).toEqual({ ok: true, data: { email: 'demo@sm-dashboard.local' } });
  });
});
