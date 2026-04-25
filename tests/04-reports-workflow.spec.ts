import { expect, test } from '@playwright/test';
import { assertRow, supabase } from '../helpers/assert-db';
import { pollUntil } from '../helpers/poll';
import { labelVideo } from '../helpers/video';

test.describe('Full Report Generation and Trigger Journey', () => {
  test.afterEach(async ({}, testInfo) => {
    labelVideo(testInfo, 'A4');
  });

  test('should generate a report and trigger a Slack notification', async ({ page }) => {
    test.setTimeout(420000); // 7 minutes

    const slackChannelId = process.env.TEST_SLACK_CHANNEL_ID;
    test.skip(!slackChannelId, 'TEST_SLACK_CHANNEL_ID is not set');

    // 1. Navigate directly to the specific report page.
    await page.goto('/development/reports');

    // 2. Wait for the report data to finish generating.
    const reportCard = page.getByRole('button', { name: 'Report Automation-test-report' });
    await expect(reportCard).toBeVisible({ timeout: 30000 });
    await reportCard.scrollIntoViewIfNeeded();
    await reportCard.click();

    // Wait until the report finishes rendering its right-side controls.
    await page.getByText(/sit tight while we compute your metrics/i).waitFor({
      state: 'hidden',
      timeout: 120_000,
    }).catch(() => {});

    // Trigger flow requires at least one metric in the report.
    const emptyReportMessage = page.getByText(/No metrics available for this tracker/i);
    if (await emptyReportMessage.isVisible({ timeout: 5_000 }).catch(() => false)) {
      test.skip(true, 'Selected report has no metrics, Trigger Now remains disabled');
    }

    // 3. Open the Subscribe flow.
    const subscribeButton = page.getByRole('button', { name: /^Subscribe$/i }).first();
    await page.mouse.wheel(2500, 0);
    await subscribeButton.scrollIntoViewIfNeeded();
    await expect(subscribeButton).toBeVisible({ timeout: 10_000 });

    // The page overlays a small span over the button during transitions.
    // Force the click after the button is visible and scrolled into view.
    await subscribeButton.click({ force: true });

    // 4. Wait for the modal to appear and locate the input by its placeholder.
    const slackInput = page.getByPlaceholder('Enter your Slack Channel ID');
    await expect(slackInput).toBeVisible({ timeout: 30_000 });

    // 5. Fill the Slack channel ID so the flow can continue.
    await slackInput.fill(slackChannelId!);
    await expect(slackInput).toHaveValue(slackChannelId!);
    await slackInput.press('Tab').catch(() => {});

    // 6. Click the "Trigger Now" button and assert manual delivery happens immediately.
    const triggerNowButton = page.getByRole('button', { name: /trigger now/i }).last();
    // If not enabled after filling input, there may be a validation error message we can check for.
    if (!(await triggerNowButton.isEnabled().catch(() => false))) {
      const validationError = page.getByText(/invalid channel id/i);
      await expect(validationError).toBeVisible({ timeout: 5_000 });
      test.fail(true, 'Trigger Now button is not enabled after filling Slack Channel ID');
    }
    await expect(triggerNowButton).toBeEnabled({ timeout: 30_000 });

    const triggerResponsePromise = page.waitForResponse(
      response =>
        response.url().includes('/api/report-trigger') &&
        response.request().method() === 'POST'
    );
    await triggerNowButton.click();
    const triggerResponse = await triggerResponsePromise;
    expect(triggerResponse.status()).toBe(200);
    const triggerPayload = await triggerResponse.json();
    expect(triggerPayload?.queued).not.toBe(true);
    expect(triggerPayload?.success).toBe(true);

    // 7. Wait for the success toast message to appear.
    await expect(page.getByText(/report generated successfully/i)).toBeVisible({ timeout: 180000 });

    // DB assertion: verify report row exists for this project.
    await pollUntil(
      () => assertRow('atnm_user_reports', { project_id: process.env.TEST_PROJECT_ID! }, {}).then(() => true).catch(() => false),
      { label: 'report triggered in DB', timeoutMs: 15_000 }
    );

    // DB assertion: manual trigger should also write a history row instead of only queueing.
    await pollUntil(
      async () => {
        const { data, error } = await supabase
          .from('atnm_sys_report_history_logs')
          .select('status, details')
          .eq('report_id', process.env.TEST_REPORT_CONTENT_ID!)
          .eq('status', 'triggered')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (error || !data) return false;
        const message =
          typeof data.details === 'object' && data.details !== null && 'message' in data.details
            ? String((data.details as { message?: unknown }).message ?? '')
            : '';
        return /delivered via manual trigger/i.test(message);
      },
      { label: 'report history log for manual trigger', timeoutMs: 20_000 }
    );
  });
});
