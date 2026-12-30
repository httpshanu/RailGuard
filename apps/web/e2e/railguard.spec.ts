import { expect, test, type Page } from '@playwright/test';

const MOCK_USER = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'admin@railguard.dev',
  name: 'Super Admin',
  role: 'SUPER_ADMIN',
  active: true,
};

const MOCK_TICKET = {
  id: '11111111-1111-4111-8111-111111111111',
  serialNo: 'RG-2026-000101',
  bookingRef: 'PNR8492014',
  verificationCode: 'ABCDEFGH23',
  passengerName: 'Tarun Upadhyay',
  trainNo: '12002',
  trainName: 'Shatabdi Express',
  source: 'DDN',
  destination: 'NDLS',
  journeyDate: '2026-12-31',
  travelClass: 'CC',
  coach: 'C4',
  seat: '22',
  fareInr: 1250,
  status: 'ACTIVE',
  validFrom: '2026-12-31T00:00:00.000Z',
  validUntil: '2026-12-31T23:59:59.000Z',
  qrPayload: 'RG1.mock-payload.mock-signature',
  keyId: 'kid-2026-01',
  createdAt: '2026-12-30T06:00:00.000Z',
};

async function installApiMocks(page: Page) {
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^.*\/api\/v1/, '');
    const method = req.method();

    if (path === '/auth/login' && method === 'POST') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          accessToken: 'mock-access-token',
          refreshToken: 'mock-refresh-token',
          user: MOCK_USER,
        }),
      });
    }

    if (path === '/admin/dashboard' && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          totalTickets: 128,
          activeTickets: 94,
          scansToday: 312,
          validScans: 305,
          fraudAlertsOpen: 2,
          offlinePendingSync: 1,
          recentScans: [],
          scansByHour: [],
        }),
      });
    }

    if (path === '/tickets' && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [MOCK_TICKET],
          total: 1,
          page: 1,
          limit: 20,
        }),
      });
    }

    if (path === '/tickets' && method === 'POST') {
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_TICKET),
      });
    }

    if (path.startsWith('/tickets/') && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_TICKET),
      });
    }

    if (path.startsWith('/verification/history/') && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              id: 'scan-1',
              eventId: '22222222-2222-4222-8222-222222222222',
              result: 'VALID',
              mode: 'ONLINE',
              checkpointCode: 'NDLS-ENTRY-01',
              deviceId: '33333333-3333-4333-8333-333333333333',
              scannedAt: '2026-12-30T06:15:00.000Z',
            },
          ],
          total: 1,
        }),
      });
    }

    if (path === '/admin/alerts' && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              id: 'alert-1',
              type: 'DUPLICATE_OFFLINE_ENTRY',
              severity: 'HIGH',
              status: 'OPEN',
              ticketId: MOCK_TICKET.id,
              serialNo: MOCK_TICKET.serialNo,
              message: 'Duplicate offline ENTRY scan detected across two devices.',
              createdAt: '2026-12-30T06:20:00.000Z',
            },
          ],
          total: 1,
        }),
      });
    }

    if (path === '/admin/devices' && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              id: '33333333-3333-4333-8333-333333333333',
              label: 'TTE-NDLS-01',
              status: 'APPROVED',
              appVersion: '1.0.0',
              lastSeenAt: '2026-12-30T06:10:00.000Z',
              createdAt: '2026-12-29T10:00:00.000Z',
            },
          ],
        }),
      });
    }

    if (path === '/admin/keys' && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              kid: 'kid-2026-01',
              algorithm: 'Ed25519',
              status: 'ACTIVE',
              publicKeyPem: '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA...\n-----END PUBLIC KEY-----',
              createdAt: '2026-12-01T00:00:00.000Z',
            },
          ],
        }),
      });
    }

    if (path === '/admin/users' && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [MOCK_USER],
        }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({}),
    });
  });
}

test.describe('RailGuard Operations Console E2E', () => {
  test.beforeEach(async ({ page }) => {
    if (!process.env.E2E_LIVE) {
      await installApiMocks(page);
    }
  });

  test('covers Login, Dashboard, Generate Ticket, Ticket Detail, Alerts, Devices, Keys, and Users', async ({
    page,
  }) => {
    // 1. Login
    await page.goto('/login');
    await expect(page.getByText(/Login to/i)).toBeVisible();
    await page.getByPlaceholder('Email ID / Username').fill('admin@railguard.dev');
    await page.getByPlaceholder('Password').fill(process.env.E2E_PASSWORD || 'RailGuardTest!2026');
    await page.getByRole('button', { name: /sign in|login/i }).click();

    // 2. Dashboard
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole('heading', { name: 'Operations Dashboard' })).toBeVisible();

    // 3. Generate Ticket
    await page.goto('/tickets/new');
    await expect(page.getByRole('heading', { name: 'Generate Signed Ticket' })).toBeVisible();
    await page.getByPlaceholder('Tarun Upadhyay').fill('Tarun Upadhyay');
    await page.getByPlaceholder('PNR8492014').fill('PNR8492014');
    await page.getByPlaceholder('DDN').fill('DDN');
    await page.getByPlaceholder('NDLS').fill('NDLS');
    await page.getByRole('button', { name: 'Review ticket' }).click();
    await expect(page.getByText('Confirm journey details before Ed25519 signing')).toBeVisible();
    await page.getByRole('button', { name: /issue|confirm|generate/i }).click();

    // 4. Ticket Detail
    await page.goto(`/tickets/${MOCK_TICKET.id}`);
    await expect(page.getByRole('heading', { name: MOCK_TICKET.serialNo })).toBeVisible();

    // 5. Alerts
    await page.getByRole('link', { name: 'Alerts' }).click();
    await expect(page).toHaveURL(/\/alerts/);
    await expect(page.getByRole('heading', { name: 'Security Alerts' })).toBeVisible();

    // 6. Devices
    await page.getByRole('link', { name: 'Devices' }).click();
    await expect(page).toHaveURL(/\/devices/);
    await expect(page.getByRole('heading', { name: 'Registered Devices' })).toBeVisible();

    // 7. Keys
    await page.getByRole('link', { name: 'Keys' }).click();
    await expect(page).toHaveURL(/\/keys/);
    await expect(page.getByRole('heading', { name: 'Signing Keys' })).toBeVisible();

    // 8. Users
    await page.getByRole('link', { name: 'Users' }).click();
    await expect(page).toHaveURL(/\/users/);
    await expect(page.getByRole('heading', { name: /Users/i })).toBeVisible();
  });
});
