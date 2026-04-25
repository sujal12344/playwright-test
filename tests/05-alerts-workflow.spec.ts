import { expect, test } from '@playwright/test';
import { assertRow } from '../helpers/assert-db';
import { pollUntil } from '../helpers/poll';
import { labelVideo } from '../helpers/video';

test.describe('Full Alert Tracker Trigger Journey', () => {
  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'A5'); });

  test('should trigger an alert tracker notification to Slack', async ({ page }) => {

    test.setTimeout(120000); // 2 minutes

    // 1. Navigate directly to the specific Alert Tracker page.
    const alertTrackerUrl = `/development/alerts`;
    await page.goto(alertTrackerUrl);

    // 2. Wait for the page to finish loading by checking for the main heading.
    const alertCard = page.getByRole('heading', { name: 'Loan Application Rejection' });
    await expect(alertCard).toBeVisible({ timeout: 30000 });
    await alertCard.scrollIntoViewIfNeeded();
    await alertCard.click();

    // 3. Click the "Subscribe" button to open the modal.
    await page.getByRole('button', { name: 'Subscribe' }).click();

    // --- THIS IS THE CRITICAL IMPROVEMENT ---

    // 4. Wait for the modal to appear and locate the input by its placeholder.
    const slackInput = page.getByPlaceholder('Enter Slack Channel ID');
    await expect(slackInput).toBeVisible();

    // 5. Fill the Slack Channel ID since it starts empty.
    await slackInput.fill(process.env.TEST_SLACK_CHANNEL_ID!);

    // --- END OF IMPROVEMENT ---

    // 6. Click the "Trigger Now" button.
    // We expect the button to become enabled after we fill the input.
    // Playwright's auto-wait within the .click() action will handle this.
    await page.getByRole('button', { name: 'Trigger Now' }).click();

    // 7. ASSERT: Wait for the success toast message to appear.
    await expect(page.getByText('Alert Tracker triggered successfully')).toBeVisible({ timeout: 180000 });

    // DB assertion: verify alert row created in history
    await pollUntil(
      () => assertRow('alert_history_logs', { project_id: process.env.TEST_PROJECT_ID! }, {}).then(() => true).catch(() => false),
      { label: 'alert triggered in DB', timeoutMs: 15_000 }
    );

  });
});