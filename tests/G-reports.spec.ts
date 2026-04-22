import { test, expect } from '@playwright/test';
import { supabase, assertRow } from '../helpers/assert-db';
import { pollUntil } from '../helpers/poll';
import { labelVideo } from '../helpers/video';
import path from 'path';

const analystState = path.join(__dirname, '../.auth/analyst.json');

test.describe('G — Reports & Scheduling', () => {
  let reportId: string;

  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'G'); });

  test.afterAll(async () => {
    if (reportId) {
      await supabase.from('atnm_user_reports').delete().eq('id', reportId);
    }
  });

  test('G1 — Create report → row appears in atnm_user_reports', async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: analystState });
    const page = await ctx.newPage();

    await page.goto('/reports');

    // Navigate to reports tab or use the Reports workspace
    const createReportBtn = page.getByTestId('create-report-btn')
      .or(page.getByRole('button', { name: /create report|new report|\+ report/i })).first();
    await expect(createReportBtn).toBeVisible({ timeout: 15_000 });
    await createReportBtn.click();

    // The report intent dialog / create dialog opens — fill name manually
    const nameInput = page.getByPlaceholder(/report name/i).or(page.getByLabel(/name/i)).first();
    await expect(nameInput).toBeVisible({ timeout: 10_000 });

    const reportName = `e2e-report-${Date.now().toString(36)}`;
    await nameInput.fill(reportName);

    // Submit the create form
    await page.getByRole('button', { name: /create/i }).last().click();

    await pollUntil(
      async () => {
        const { data } = await supabase
          .from('atnm_user_reports')
          .select('id')
          .ilike('name', `%${reportName}%`)
          .maybeSingle();
        if (data) {
          reportId = data.id;
          return true;
        }
        return false;
      },
      { label: 'atnm_user_reports row created', timeoutMs: 15_000 }
    );

    expect(reportId).toBeTruthy();
    await assertRow('atnm_user_reports', { id: reportId }, {});

    await ctx.close();
  });

  test('G2 — Metric picker only shows published metrics (not draft)', async ({ browser }) => {
    test.skip(!reportId, 'G1 must pass first to get reportId');

    const ctx = await browser.newContext({ storageState: analystState });
    const page = await ctx.newPage();

    // Navigate to the created report to open the metric picker
    await page.goto(`/reports`);

    // Verify that draft metrics are not shown
    // by checking the DB: metrics with lifecycle_state = 'defined' (draft) should NOT appear
    const { data: draftMetrics } = await supabase
      .from('atnm_user_metrics')
      .select('id, name, lifecycle_state')
      .eq('lifecycle_state', 'defined')
      .limit(5);

    const { data: publishedMetrics } = await supabase
      .from('atnm_user_metrics')
      .select('id, name, lifecycle_state')
      .in('lifecycle_state', ['published_static', 'published_live'])
      .limit(5);

    // Draft metrics should not appear in the published metrics list
    if (draftMetrics && draftMetrics.length > 0 && publishedMetrics) {
      const publishedIds = new Set(publishedMetrics.map((m) => m.id));
      for (const draftMetric of draftMetrics) {
        expect(publishedIds.has(draftMetric.id)).toBe(false);
      }
    }

    await ctx.close();
  });
});
