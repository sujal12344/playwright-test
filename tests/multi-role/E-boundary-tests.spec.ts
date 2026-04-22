import { test, expect } from '@playwright/test';
import { labelVideo } from '../../helpers/video';
import path from 'path';

async function createRecordedContext(browser: any, storageState: string) {
  return browser.newContext({
    storageState,
    recordVideo: { dir: 'test-results/videos' },
  });
}

test.describe('E - Authorization boundary tests', () => {
  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'E'); });

  const analystState = path.join(__dirname, '../../.auth/analyst.json');

  test('E1 - Unauthenticated request to scheduling-request decide returns 401', async () => {
    const url = `${process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '')}/api/dashboard/scheduling-request/00000000-0000-0000-0000-000000000000/decide`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });
    expect(res.status).toBe(401);
  });

  test('E2 - Unauthenticated request to executive-review decide returns 401', async () => {
    const url = `${process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '')}/api/dashboard/executive-review/00000000-0000-0000-0000-000000000000/decide`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });
    expect(res.status).toBe(401);
  });

  test('E3 - Unauthenticated request to submit-for-review returns 401', async () => {
    const url = `${process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '')}/api/dashboard/00000000-0000-0000-0000-000000000000/submit-for-review`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ review_type: 'self' }),
    });
    expect(res.status).toBe(401);
  });

  test('E4 - Analyst (non-engineer) cannot approve a scheduling request', async ({ browser }) => {
    const ctx = await createRecordedContext(browser, analystState);
    const page = await ctx.newPage();
    await page.goto('/home');

    // The route returns 403 for non-engineer roles before checking if the request exists
    const status = await page.evaluate(async () => {
      const res = await fetch(
        '/api/dashboard/scheduling-request/00000000-0000-0000-0000-000000000000/decide',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision: 'approve' }),
        }
      );
      return res.status;
    });

    expect(status).toBe(403);
    await ctx.close();
  });

  test('E5 - Analyst request-scheduling on non-existent dashboard returns 4xx', async ({ browser }) => {
    const ctx = await createRecordedContext(browser, analystState);
    const page = await ctx.newPage();
    await page.goto('/home');

    const status = await page.evaluate(async () => {
      const res = await fetch(
        '/api/dashboard/00000000-0000-0000-0000-000000000000/request-scheduling',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ analyst_notes: 'boundary test' }),
        }
      );
      return res.status;
    });

    expect(status).toBeGreaterThanOrEqual(400);
    await ctx.close();
  });
});
