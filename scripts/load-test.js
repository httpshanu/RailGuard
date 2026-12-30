import http from 'k6/http';
import { check, sleep } from 'k6';

/**
 * RailGuard k6 Load Test — Online Verification (TEST_PLAN.md §4)
 *
 * Ramps 1 -> 50 -> 200 VUs against POST /api/v1/verify/online.
 * Note: Raise API rate limits in the test environment before running.
 *
 * Usage:
 *   k6 run -e BASE_URL=http://localhost:4000/api/v1 -e AUTH_TOKEN=<jwt> scripts/load-test.js
 *   k6 run -e BASE_URL=http://localhost:4000/api/v1 -e TEST_EMAIL=tte@railguard.dev -e TEST_PASSWORD=<pass> scripts/load-test.js
 */

export const options = {
  stages: [
    { duration: '20s', target: 1 },
    { duration: '40s', target: 50 },
    { duration: '1m', target: 200 },
    { duration: '30s', target: 200 },
    { duration: '20s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<800'],
    http_req_failed: ['rate<0.05'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:4000/api/v1';
const DEVICE_ID = __ENV.DEVICE_ID || '11111111-1111-4111-8111-111111111111';
const CHECKPOINT_CODE = __ENV.CHECKPOINT_CODE || 'NDLS-ENTRY-01';
const SAMPLE_QR = __ENV.SAMPLE_QR || 'RG1.sample-payload.sample-signature';

function uuidv4() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function setup() {
  if (__ENV.AUTH_TOKEN) {
    return { token: __ENV.AUTH_TOKEN };
  }

  const email = __ENV.TEST_EMAIL;
  const password = __ENV.TEST_PASSWORD;
  if (!email || !password) {
    throw new Error('Provide AUTH_TOKEN or both TEST_EMAIL and TEST_PASSWORD');
  }

  const loginRes = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email, password }),
    { headers: { 'Content-Type': 'application/json' } },
  );

  check(loginRes, {
    'login succeeded (200)': (r) => r.status === 200,
  });

  const body = loginRes.json();
  if (!body || !body.accessToken) {
    throw new Error(`Login failed with status ${loginRes.status}`);
  }

  return { token: body.accessToken };
}

export default function (data) {
  const payload = JSON.stringify({
    eventId: uuidv4(),
    deviceId: DEVICE_ID,
    qr: SAMPLE_QR,
    checkpointCode: CHECKPOINT_CODE,
    trainNo: '12002',
    deviceTime: new Date().toISOString(),
  });

  const res = http.post(`${BASE_URL}/verify/online`, payload, {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${data.token}`,
    },
  });

  check(res, {
    'verify/online responded 200': (r) => r.status === 200,
    'response has result field': (r) => {
      try {
        return Boolean(r.json('result'));
      } catch {
        return false;
      }
    },
  });

  sleep(0.2);
}
