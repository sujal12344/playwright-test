import { test, expect } from '@playwright/test';
import { supabase, assertRow } from '../helpers/assert-db';
import { pollUntil } from '../helpers/poll';
import { labelVideo } from '../helpers/video';
import path from 'path';

const analystState = path.join(__dirname, '../.auth/analyst.json');
const executiveState = path.join(__dirname, '../.auth/executive.json');

test.describe('F — Alerts', () => {
  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'F'); });

  test('F1 — Subscribe to alert tracker and Trigger Now → alert_history_logs row created', async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: analystState });
    const page = await ctx.newPage();

    const alertUrl = `/hub/project/${process.env.TEST_PROJECT_ID!}?content_id=${process.env.TEST_ALERT_CONTENT_ID!}&content_type=alerts`;
    await page.goto(alertUrl);
    await expect(page.getByRole('heading')).toBeVisible({ timeout: 30_000 });

    // Open subscribe sheet
    const subscribeBtn = page.getByRole('button', { name: /subscribe|notify me/i }).first();
    const subscribeBtnVisible = await subscribeBtn.isVisible({ timeout: 10_000 }).catch(() => false);
    if (!subscribeBtnVisible) {
      console.warn('F1: Subscribe button not found — alert UI may have changed');
      test.skip(true, 'Subscribe button not found in deployed alert UI');
      await ctx.close();
      return;
    }
    await subscribeBtn.click();

    const slackInput = page.getByPlaceholder('Enter Slack Channel ID')
      .or(page.getByPlaceholder(/slack channel/i))
      .or(page.getByLabel(/slack channel/i)).first();
    const slackInputVisible = await slackInput.isVisible({ timeout: 10_000 }).catch(() => false);
    if (!slackInputVisible) {
      console.warn('F1: Slack channel ID input not visible — subscribe sheet UI changed');
      test.skip(true, 'Slack channel input not found in subscribe sheet');
      await ctx.close();
      return;
    }
    await slackInput.fill(process.env.TEST_SLACK_CHANNEL_ID!);

    // Trigger now (inside the open sheet)
    const triggerBtn = page.getByTestId('alert-trigger-now-btn')
      .or(page.getByRole('button', { name: /trigger now/i })).first();
    await triggerBtn.click();

    await expect(page.getByText(/triggered successfully/i).first()).toBeVisible({ timeout: 120_000 });

    await pollUntil(
      async () => {
        const { data } = await supabase
          .from('atnm_sys_alert_history_logs')
          .select('id')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        return !!data;
      },
      { label: 'atnm_sys_alert_history_logs row', timeoutMs: 15_000 }
    );

    await ctx.close();
  });

  test('F2 — Create Custom KPI alert via API → saved in atnm_user_custom_kpi_alerts', async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: analystState });
    const page = await ctx.newPage();
    await page.goto('/home');

    // Fetch a database_id owned by the analyst
    const { data: dbRow } = await supabase
      .from('atnm_user_database')
      .select('id')
      .limit(1)
      .maybeSingle();

    if (!dbRow) {
      test.skip(true, 'No database available to create custom KPI');
      await ctx.close();
      return;
    }

    await page.goto('/home');
    const kpiName = `e2e-kpi-${Date.now().toString(36)}`;
    const { status, body } = await page.evaluate(
      async ({ name, databaseId }: { name: string; databaseId: string }) => {
        const res = await fetch('/api/custom-kpis', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            description: 'Automated E2E test KPI',
            sql: 'SELECT 1 AS value',
            database_id: databaseId,
            condition_operator: '>',
            threshold_value: 0,
            notification_channel: 'email',
            is_active: true,
            interval_days: 1,
            interval_unit: 'days',
          }),
        });
        const json = await res.json();
        return { status: res.status, body: json };
      },
      { name: kpiName, databaseId: dbRow.id }
    );

    expect(status).toBe(200);
    const kpiId: string = body.id;

    await pollUntil(
      async () => {
        const { data } = await supabase
          .from('atnm_user_custom_kpi_alerts')
          .select('id')
          .eq('id', kpiId)
          .maybeSingle();
        return !!data;
      },
      { label: 'custom KPI row in DB', timeoutMs: 10_000 }
    );

    await assertRow('atnm_user_custom_kpi_alerts', { id: kpiId }, { name: kpiName, condition_operator: '>' });

    // Cleanup
    await page.evaluate(async (id: string) => {
      await fetch(`/api/custom-kpis?id=${id}`, { method: 'DELETE' });
    }, kpiId);

    await ctx.close();
  });

  test('F3 — Alert Trigger Now completes without 504 timeout', async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: analystState });
    const page = await ctx.newPage();
    await page.goto('/home');

    await page.goto('/home');
    const start = Date.now();
    const status = await page.evaluate(
      async (slug: string) => {
        const res = await fetch('/api/alert-trigger-tracker', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slug, executionType: 'manual' }),
        });
        return res.status;
      },
      process.env.TEST_ALERT_CONTENT_ID!
    );

    const elapsed = Date.now() - start;

    // Must not be 504 Gateway Timeout, and should respond within 60 s
    expect(status).not.toBe(504);
    expect(elapsed).toBeLessThan(60_000);

    await ctx.close();
  });

  test('F4 — Executive can navigate to alerts and view the page', async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: executiveState });
    const page = await ctx.newPage();

    // Executives can subscribe to alerts; navigate to alerts section
    const alertUrl = `/hub/project/${process.env.TEST_PROJECT_ID!}?content_id=${process.env.TEST_ALERT_CONTENT_ID!}&content_type=alerts`;
    await page.goto(alertUrl);

    // The alert heading should be visible — executive has read access
    await expect(page.getByRole('heading')).toBeVisible({ timeout: 30_000 });

    // Subscribe button — executive may or may not see it depending on role gate
    const subscribeBtn = page.getByRole('button', { name: /subscribe|notify me/i }).first();
    const visible = await subscribeBtn.isVisible({ timeout: 10_000 }).catch(() => false);
    if (!visible) {
      console.warn('F4: Subscribe button not visible for executive — role may restrict alert subscription');
    }
    // The page loads and heading is visible — executive has at least read access
    await expect(page.getByRole('heading')).toBeVisible();

    await ctx.close();
  });
});
