import { test, expect } from '@playwright/test';
import { supabase, assertRow } from '../../helpers/assert-db';
import { pollUntil } from '../../helpers/poll';
import { labelVideo } from '../../helpers/video';
import path from 'path';

async function createRecordedContext(browser: any, storageState: string) {
  return browser.newContext({
    storageState,
    recordVideo: { dir: 'test-results/videos' },
  });
}

test.describe('D - Executive review flow', () => {
  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'D'); });

  let dashboardId: string;
  let executiveRegId: number;

  const analystState = path.join(__dirname, '../../.auth/analyst.json');
  const executiveState = path.join(__dirname, '../../.auth/executive.json');

  test.beforeAll(async () => {
    const { data: dash, error: dashErr } = await supabase
      .from('atnm_user_dashboard')
      .select('id')
      .eq('user_project_id', process.env.TEST_PROJECT_ID!)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (dashErr || !dash) {
      throw new Error(
        `D-spec: dashboard not found for TEST_PROJECT_ID (${process.env.TEST_PROJECT_ID}): ${dashErr?.message ?? 'no data'}`
      );
    }
    dashboardId = dash.id;

    const { data: execReg, error: execErr } = await supabase
      .from('atnm_user_registration')
      .select('id')
      .eq('user_email', process.env.TEST_EXECUTIVE_EMAIL!)
      .maybeSingle();

    if (execErr || !execReg) {
      throw new Error(
        `D-spec: executive not found in atnm_user_registration for ${process.env.TEST_EXECUTIVE_EMAIL}: ${execErr?.message ?? 'no data'}`
      );
    }
    executiveRegId = execReg.id;

    // Reset to published - executive review requires a published dashboard
    await supabase
      .from('atnm_user_dashboard')
      .update({ lifecycle_state: 'published' })
      .eq('id', dashboardId);
  });

  test('D1 - Analyst submits dashboard for executive review', async ({ browser }) => {
    const ctx = await createRecordedContext(browser, analystState);
    const page = await ctx.newPage();
    await page.goto('/home');

    const status = await page.evaluate(
      async ({ id, executiveId }: { id: string; executiveId: number }) => {
        const res = await fetch(`/api/dashboard/${id}/submit-for-review`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ review_type: 'executive', executive_id: executiveId }),
        });
        return res.status;
      },
      { id: dashboardId, executiveId: executiveRegId }
    );

    expect(status).toBe(201);

    await pollUntil(
      async () => {
        const { data } = await supabase
          .from('atnm_user_dashboard')
          .select('lifecycle_state')
          .eq('id', dashboardId)
          .maybeSingle();
        return data?.lifecycle_state === 'pending_executive';
      },
      { label: 'lifecycle_state = pending_executive', timeoutMs: 15_000 }
    );

    await assertRow('atnm_user_dashboard', { id: dashboardId }, { lifecycle_state: 'pending_executive' });
    await ctx.close();
  });

  test('D2 - Executive sees review page; integrations nav not accessible', async ({ browser }) => {
    const { data: review, error } = await supabase
      .from('atnm_sys_dashboard_executive_reviews')
      .select('review_id')
      .eq('dashboard_id', dashboardId)
      .eq('status', 'pending')
      .order('requested_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !review) {
      throw new Error(
        `D2: pending executive review not found for dashboard ${dashboardId}: ${error?.message ?? 'no data'}`
      );
    }

    const ctx = await createRecordedContext(browser, executiveState);
    const page = await ctx.newPage();

    await page.goto(`/hub/executive-review/${review.review_id}`);

    const reviewPanel = page.getByTestId('exec-review-dashboard').or(
      page.locator('[data-testid*="review"]').first()
    ).or(
      page.locator('text=/executive review/i').first()
    );
    await expect(reviewPanel.first()).toBeVisible({ timeout: 20_000 });

    const navIntegrations = page.getByTestId('sidebar-nav-integrations').or(
      page.getByRole('link', { name: /integrations/i })
    ).or(
      page.getByRole('link', { name: /setup/i })
    );
    await expect(navIntegrations.first()).not.toBeVisible();

    await ctx.close();
  });

  test('D3 - Executive approves -> dashboard returns to published', async ({ browser }) => {
    const { data: review, error } = await supabase
      .from('atnm_sys_dashboard_executive_reviews')
      .select('review_id')
      .eq('dashboard_id', dashboardId)
      .eq('status', 'pending')
      .order('requested_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !review) {
      throw new Error(
        `D3: pending executive review not found for dashboard ${dashboardId}: ${error?.message ?? 'no data'}`
      );
    }

    const reviewId: string = review.review_id;

    const ctx = await createRecordedContext(browser, executiveState);
    const page = await ctx.newPage();

    await page.goto(`/hub/executive-review/${reviewId}`);
    await page.getByPlaceholder(/feedback|review notes/i).fill('Approved by E2E test');

    const approveBtn = page.getByTestId('exec-review-approve-btn').or(
      page.getByRole('button', { name: /approve/i })
    ).or(
      page.locator('button').filter({ hasText: /approve/i }).first()
    );
    await approveBtn.first().click();

    await pollUntil(
      async () => {
        const { data } = await supabase
          .from('atnm_sys_dashboard_executive_reviews')
          .select('status')
          .eq('review_id', reviewId)
          .maybeSingle();
        return data?.status === 'approved';
      },
      { label: 'review status = approved', timeoutMs: 15_000 }
    );

    await assertRow(
      'atnm_sys_dashboard_executive_reviews',
      { review_id: reviewId },
      { status: 'approved' }
    );
    await assertRow('atnm_user_dashboard', { id: dashboardId }, { lifecycle_state: 'published' });

    await ctx.close();
  });

  test('D4 - Executive rejects -> dashboard returns to draft', async ({ browser }) => {
    // Reset to published and submit a fresh review for the reject path
    await supabase
      .from('atnm_user_dashboard')
      .update({ lifecycle_state: 'published' })
      .eq('id', dashboardId);

    const analystCtx = await createRecordedContext(browser, analystState);
    const analystPage = await analystCtx.newPage();
    await analystPage.goto('/home');

    const submitStatus = await analystPage.evaluate(
      async ({ id, executiveId }: { id: string; executiveId: number }) => {
        const res = await fetch(`/api/dashboard/${id}/submit-for-review`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ review_type: 'executive', executive_id: executiveId }),
        });
        return res.status;
      },
      { id: dashboardId, executiveId: executiveRegId }
    );

    expect(submitStatus).toBe(201);
    await analystCtx.close();

    const { data: review, error } = await supabase
      .from('atnm_sys_dashboard_executive_reviews')
      .select('review_id')
      .eq('dashboard_id', dashboardId)
      .eq('status', 'pending')
      .order('requested_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !review) {
      throw new Error(
        `D4: pending executive review not found after re-submit: ${error?.message ?? 'no data'}`
      );
    }

    const reviewId: string = review.review_id;

    const ctx = await createRecordedContext(browser, executiveState);
    const page = await ctx.newPage();

    await page.goto(`/hub/executive-review/${reviewId}`);
    await page.getByPlaceholder(/feedback|review notes/i).fill('Changes requested by E2E test');

    const rejectBtn = page.getByTestId('exec-review-reject-btn').or(
      page.getByRole('button', { name: /reject/i })
    ).or(
      page.locator('button').filter({ hasText: /reject/i }).first()
    );
    await rejectBtn.first().click();

    await pollUntil(
      async () => {
        const { data } = await supabase
          .from('atnm_sys_dashboard_executive_reviews')
          .select('status')
          .eq('review_id', reviewId)
          .maybeSingle();
        return data?.status === 'rejected';
      },
      { label: 'review status = rejected', timeoutMs: 15_000 }
    );

    await assertRow(
      'atnm_sys_dashboard_executive_reviews',
      { review_id: reviewId },
      { status: 'rejected' }
    );
    await assertRow('atnm_user_dashboard', { id: dashboardId }, { lifecycle_state: 'draft' });

    await ctx.close();
  });
});
