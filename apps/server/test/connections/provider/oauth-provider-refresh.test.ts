import { expect, it, onTestFinished } from 'vitest';
import { localOAuthProvider } from '../../support/connections/oauth-provider.ts';

async function controlsExpiryAndRefusal() {
  const provider = await localOAuthProvider('https://app.example.test/callback');
  async function close() {
    await provider.app.close();
  }
  onTestFinished(close);
  const controls = await provider.app.inject({ method: 'POST', url: '/controls',
    payload: { expiresIn: 2, refuseRefresh: true } });
  expect(controls.statusCode, controls.body).toBe(200);
  expect(controls.json()).toEqual({ expiresIn: 2, refuseRefresh: true });
  const status = await provider.app.inject('/controls');
  expect(status.json()).toMatchObject({ expiresIn: 2, refuseRefresh: true, refreshes: 0 });
  const refused = await provider.app.inject({ method: 'POST', url: '/token',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams({ grant_type: 'refresh_token', client_id: provider.clientId,
      refresh_token: 'not-a-valid-grant' }).toString() });
  expect(refused.statusCode).toBe(400);
  expect(refused.json()).toEqual({ error: 'invalid_grant' });
}
it('lets the local provider force token expiry and refuse refresh', controlsExpiryAndRefusal);
