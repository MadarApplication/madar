import { SELF } from 'cloudflare:test';
import { expect, it } from 'vitest';

// Runs inside workerd: proves that the bundle, its dependencies and its configuration load there.
it('starts and serves', async () => {
  const health = await SELF.fetch('http://localhost:4300/api/v1/health');
  expect(health.status).toBe(200);
  const docs = await SELF.fetch('http://localhost:4300/api/v1/openapi.json');
  const { paths } = await docs.json<{ paths: object }>();
  expect(Object.keys(paths)).toContain('/api/v1/otp/send');
});

it('rejects bad input before any database call', async () => {
  const response = await SELF.fetch('http://localhost:4300/api/v1/otp/send', {
    method: 'POST',
    headers: {
      origin: 'http://localhost:4300',
      'x-madar-client': 'web',
      'content-type': 'application/json',
    },
    body: '{"purpose":"customer_login","phone":"1"}',
  });
  expect(response.status).toBe(422);
});
