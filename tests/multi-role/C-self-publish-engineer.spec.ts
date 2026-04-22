import { test, expect } from '@playwright/test';
import { supabase, assertRow } from '../../helpers/assert-db';
import { pollUntil } from '../../helpers/poll';
import { labelVideo } from '../../helpers/video';
import fs from 'fs';
import path from 'path';

async function createRecordedContext(browser: any, storageState: string) {
  return browser.newContext({
    storageState,
    recordVideo: { dir: 'test-results/videos' },
  });
}

const evidenceDir = path.join('test-results', 'evidence');

async function copyNamedVideo(video: any, fileName: string) {
  if (!video) return;
  const rawVideoPath = await video.path();
  const destPath = path.join('test-results', 'videos', fileName);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.copyFileSync(rawVideoPath, destPath);
}

async function captureEvidence(page: any, fileName: string) {
  fs.mkdirSync(evidenceDir, { recursive: true });
  await page.screenshot({
    path: path.join(evidenceDir, fileName),
    fullPage: true,
  });
}

test.describe('C - Self-publish + Engineer live approval', () => {
  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'C'); });

  let dashboardId: string;
  let dashboardOwnerId: number;

  const analystState = path.join(__dirname, '../../.auth/analyst.json');
  const engineerState = path.join(__dirname, '../../.auth/engineer.json');

  test.beforeAll(async () => {
    const { data, error } = await supabase
      .from('atnm_user_dashboard')
      .select('id, user_id')
      .eq('user_project_id', process.env.TEST_PROJECT_ID!)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (error || !data) {
      throw new Error(
        `C-spec: dashboard not found for TEST_PROJECT_ID (${process.env.TEST_PROJECT_ID}): ${error?.message ?? 'no data'}`
      );
    }
    dashboardId = data.id;
    dashboardOwnerId = data.user_id;

    // Reset to draft for a clean run
    await supabase
      .from('atnm_user_dashboard')
      .update({ lifecycle_state: 'draft' })
      .eq('id', dashboardId);
  });

  test('C1 - Analyst publishes dashboard via self-review', async ({ browser }) => {
    const ctx = await createRecordedContext(browser, analystState);
    const page = await ctx.newPage();
    const c1Video = page.video();
    await page.goto('/home');

    const { status, body } = await page.evaluate(async (id: string) => {
      const res = await fetch(`/api/dashboard/${id}/submit-for-review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ review_type: 'self' }),
      });
      const text = await res.text();
      return { status: res.status, body: text };
    }, dashboardId);

    expect(status, `C1 API error body: ${body}`).toBe(200);

    await pollUntil(
      async () => {
        const { data } = await supabase
          .from('atnm_user_dashboard')
          .select('lifecycle_state')
          .eq('id', dashboardId)
          .maybeSingle();
        return data?.lifecycle_state === 'published';
      },
      { label: 'lifecycle_state = published', timeoutMs: 15_000 }
    );

    await assertRow('atnm_user_dashboard', { id: dashboardId }, { lifecycle_state: 'published' });
    await captureEvidence(page, 'C1-self-publish-success.png');
    await ctx.close();
    await copyNamedVideo(c1Video, 'C1-self-publish.webm');
  });

  test('C2 - Analyst requests scheduling (Make Live)', async ({ browser }) => {
    const ctx = await createRecordedContext(browser, analystState);
    const page = await ctx.newPage();
    const c2Video = page.video();
    await page.goto('/home');

    const { status, body } = await page.evaluate(async (id: string) => {
      const res = await fetch(`/api/dashboard/${id}/request-scheduling`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          analyst_notes: 'Automated E2E test - requesting live',
          analyst_message: 'Please make this dashboard live for the weekly business review.',
          requested_schedule: { interval: 'daily', time: '07:00', timezone: 'UTC' },
        }),
      });
      const text = await res.text();
      return { status: res.status, body: text };
    }, dashboardId);

    expect(status, `C2 API error body: ${body}`).toBe(200);

    await pollUntil(
      async () => {
        const { data } = await supabase
          .from('atnm_user_dashboard')
          .select('lifecycle_state')
          .eq('id', dashboardId)
          .maybeSingle();
        return data?.lifecycle_state === 'pending_engineer';
      },
      { label: 'lifecycle_state = pending_engineer', timeoutMs: 15_000 }
    );

    await assertRow('atnm_user_dashboard', { id: dashboardId }, { lifecycle_state: 'pending_engineer' });
    await captureEvidence(page, 'C2-request-make-live-success.png');
    await ctx.close();
    await copyNamedVideo(c2Video, 'C2-request-make-live.webm');
  });

  test('C3 - Engineer receives notification and approves in UI -> dashboard goes live', async ({ browser }) => {
    const { data: req, error } = await supabase
      .from('atnm_sys_dashboard_scheduling_requests')
      .select('request_id')
      .eq('dashboard_id', dashboardId)
      .eq('status', 'pending_review')
      .order('requested_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !req) {
      throw new Error(
        `C3: pending scheduling request not found for dashboard ${dashboardId}: ${error?.message ?? 'no data'}`
      );
    }

    const { count: engineerNotifCount } = await supabase
      .from('atnm_sys_notification')
      .select('*', { count: 'exact', head: true })
      .eq('object_id', req.request_id)
      .eq('notification_type', 'request_schedule');
    expect((engineerNotifCount ?? 0) > 0).toBe(true);

    const ctx = await createRecordedContext(browser, engineerState);
    const page = await ctx.newPage();
    const c3Video = page.video();
    await page.goto('/home');

    // Engineer opens notifications and enters review panel from scheduling request notification
    await page.getByTestId('sidebar-profile-btn').click();
    await page.getByRole('menuitem').filter({ hasText: /^Notifications$/i }).click();
    await expect(page.getByText(/Scheduling Review Request/i).first()).toBeVisible({ timeout: 15_000 });
    await captureEvidence(page, 'C3-engineer-notification-visible.png');
    await page.getByRole('button', { name: /Review Request/i }).first().click();

    // Engineer confirms approval via UI flow
    await expect(page.getByText('Engineer Review')).toBeVisible({ timeout: 15_000 });
    await captureEvidence(page, 'C3-engineer-review-panel.png');
    await page.getByRole('button', { name: /^Approve$/ }).first().click();
    await page.getByPlaceholder(/instructions|comments/i).fill('Approved via notification handoff test');
    await page.getByRole('button', { name: /Continue/i }).click();
    await page.getByRole('button', { name: /Confirm approval/i }).click();

    await pollUntil(
      async () => {
        const { data } = await supabase
          .from('atnm_user_dashboard')
          .select('lifecycle_state')
          .eq('id', dashboardId)
          .maybeSingle();
        return data?.lifecycle_state === 'live';
      },
      { label: 'lifecycle_state = live', timeoutMs: 25_000 }
    );

    await assertRow('atnm_user_dashboard', { id: dashboardId }, { lifecycle_state: 'live' });

    // Analyst receives a follow-up approval notification
    await pollUntil(
      async () => {
        const { data } = await supabase
          .from('atnm_sys_notification')
          .select('id')
          .eq('recipient_user_id', dashboardOwnerId)
          .eq('notification_type', 'schedule_approved')
          .eq('object_id', dashboardId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        return !!data;
      },
      { label: 'analyst schedule_approved notification', timeoutMs: 20_000 }
    );

    await captureEvidence(page, 'C3-engineer-approval-complete.png');
    await ctx.close();

    await copyNamedVideo(c3Video, 'C3-make-live-handoff.webm');
  });
});
