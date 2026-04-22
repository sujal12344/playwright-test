import { test, expect } from '@playwright/test';
import { assertRow } from '../helpers/assert-db';
import { supabase } from '../helpers/assert-db';
import { pollUntil } from '../helpers/poll';
import { labelVideo } from '../helpers/video';

test.describe('Full Report Generation and Trigger Journey', () => {
  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'A4'); });

  test('should generate a report and trigger a Slack notification', async ({ page }) => {

    test.setTimeout(300000); // 5 minutes

    // 1. Navigate directly to the specific report page.
    const reportUrl = `/hub/project/${process.env.TEST_PROJECT_ID!}?content_id=${process.env.TEST_REPORT_CONTENT_ID!}&content_type=reports`;
    await page.goto(reportUrl);

    // 2. Wait for the report data to finish generating.
    await expect(page.getByRole('cell', { name: 'Active Customer Base' })).toBeVisible({ timeout: 180000 });

    // 3. Click the "Subscribe" button.
    await page.getByRole('button', { name: 'Subscribe' }).click();

    // --- THIS IS THE CRITICAL IMPROVEMENT ---

    // 4. Wait for the modal to appear and locate the input by its placeholder.
    const slackInput = page.getByPlaceholder('Enter your Slack Channel ID');
    await slackInput.scrollIntoViewIfNeeded();
    await expect(slackInput).toBeVisible();

    // 5. ACTION: Fill the input field with the correct value if it's empty.
    // This ensures the Slack notification journey can proceed correctly.
    await slackInput.fill(process.env.TEST_SLACK_CHANNEL_ID!);
    await expect(slackInput).toHaveValue(process.env.TEST_SLACK_CHANNEL_ID!);

    // --- END OF IMPROVEMENT ---

    // 6. Click the "Trigger Now" button and assert manual delivery happens immediately.
    const triggerResponsePromise = page.waitForResponse(
      response =>
        response.url().includes('/api/report-trigger') &&
        response.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Trigger Now' }).click();
    const triggerResponse = await triggerResponsePromise;
    expect(triggerResponse.status()).toBe(200);
    const triggerPayload = await triggerResponse.json();
    expect(triggerPayload?.queued).not.toBe(true);
    expect(triggerPayload?.success).toBe(true);

    // 7. ASSERT: Wait for the success toast message to appear.
    await expect(page.getByText(/report generated successfully/i)).toBeVisible({ timeout: 180000 });

    // DB assertion: verify report row exists for this project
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

    // 8. (Optional) Close the modal to leave the page in a clean state.
  });
});
