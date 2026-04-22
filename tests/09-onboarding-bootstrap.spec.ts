import { test, expect } from '@playwright/test';

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

async function resetBootstrapState(userId: string): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/test/reset-bootstrap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId }),
  });
  if (!res.ok) throw new Error(`reset-bootstrap failed: ${res.status}`);
}

test.describe('Onboarding bootstrap', () => {
  test.beforeEach(async () => {
    if (!process.env.TEST_BOOTSTRAP_USER_ID) test.skip();
    await resetBootstrapState(process.env.TEST_BOOTSTRAP_USER_ID!);
  });

  test('new user auto-bootstrap triggers on first /home visit', async ({ page }) => {
    test.setTimeout(60000);
    await page.goto('/home');
    await expect(page.getByText('Setting up your workspace')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Connecting to your sample data store')).toBeVisible();
  });

  test('loading screen shows 3 steps and not old spinner text', async ({ page }) => {
    test.setTimeout(60000);
    await page.goto('/home');
    await expect(page.getByText('Connecting to your sample data store')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Cloning your starter project and datasets')).toBeVisible();
    await expect(page.getByText('Generating your personalised welcome brief')).toBeVisible();
    await expect(page.getByText('Setting up your workspace...')).not.toBeVisible();
  });

  test('after bootstrap, browser navigates to /hub/briefs/{id}?welcome=true', async ({ page }) => {
    test.setTimeout(60000);
    await page.goto('/home');
    await page.waitForURL(/\/hub\/briefs\/[0-9a-f-]+/, { timeout: 60000 });
    expect(page.url()).toMatch(/welcome=true/);
  });

  test('WelcomeModal appears on landing and both CTAs are present', async ({ page }) => {
    test.setTimeout(60000);
    await page.goto('/home');
    await page.waitForURL(/\/hub\/briefs\/[0-9a-f-]+/, { timeout: 60000 });
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: /read the brief/i })).toBeVisible();
    const dashboardId = new URL(page.url()).searchParams.get('dashboardId');
    if (dashboardId) {
      await expect(page.getByRole('button', { name: /view your starter dashboard/i })).toBeVisible();
    }
  });

  test('WelcomeModal dismiss strips query params without reload', async ({ page }) => {
    test.setTimeout(60000);
    await page.goto('/home');
    await page.waitForURL(/\/hub\/briefs\/[0-9a-f-]+/, { timeout: 60000 });
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 10000 });

    let documentRequests = 0;
    page.on('request', req => {
      if (req.resourceType() === 'document') documentRequests++;
    });

    await page.getByRole('button', { name: /read the brief/i }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible({ timeout: 5000 });
    expect(page.url()).not.toMatch(/welcome=true/);
    expect(page.url()).not.toMatch(/dashboardId=/);
    expect(documentRequests).toBe(0);
  });

  test('already-bootstrapped user is not re-bootstrapped on refresh', async ({ page }) => {
    test.setTimeout(90000);
    await page.goto('/home');
    await page.waitForURL(/\/hub\/briefs\/[0-9a-f-]+/, { timeout: 60000 });

    let bootstrapCalls = 0;
    page.on('request', req => {
      if (req.url().includes('/api/onboarding/bootstrap')) bootstrapCalls++;
    });

    await page.goto('/home');
    await page.waitForLoadState('networkidle');
    await expect(page.getByText('Setting up your workspace')).not.toBeVisible();
    expect(bootstrapCalls).toBe(0);
  });

  test('bootstrap with no AI key still creates brief with fallback content', async ({ page }) => {
    if (process.env.GEMINI_API_KEY) test.skip();
    test.setTimeout(60000);
    await page.goto('/home');
    await page.waitForURL(/\/hub\/briefs\/[0-9a-f-]+/, { timeout: 60000 });
    await expect(page.getByText('Welcome to Autonmis')).toBeVisible({ timeout: 10000 });
  });

  test('selectTemplateForIndustry routes finance users correctly', async () => {
    const { selectTemplateForIndustry, sampleProjects } = await import('../../lib/constants/sampleProjects');
    expect(selectTemplateForIndustry('finance')).toBe('7e900c86-98b6-4841-a98d-c71537b0b6af');
    expect(selectTemplateForIndustry('banking')).toBe('7e900c86-98b6-4841-a98d-c71537b0b6af');
    expect(selectTemplateForIndustry('fintech')).toBe('7e900c86-98b6-4841-a98d-c71537b0b6af');
    expect(selectTemplateForIndustry(undefined)).toBe(Object.keys(sampleProjects)[0]);
  });
});
