import { test, expect } from '@playwright/test';
import { assertRow } from '../helpers/assert-db';
import { pollUntil } from '../helpers/poll';
import { labelVideo } from '../helpers/video';

test.describe('Full Notebook Quickstart E2E User Journey', () => {
  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'A2'); });

  test('should quickstart a notebook and publish the dashboard', async ({ page }) => {

    // Set a very long timeout for this entire test to accommodate the long waits.
    test.setTimeout(480000); // 8 minutes

    // 1. Navigate directly to the BI Notebook, bypassing the UI for speed and stability.
    const biNotebookUrl = `/hub/project/${process.env.TEST_PROJECT_ID!}?content_id=${process.env.TEST_BI_CONTENT_ID!}&content_type=notebook&notebookType=analytics`;
    await page.goto(biNotebookUrl);

    // 2. Wait for the initial, long-running database connection to complete.
    // This is the first critical wait, ensuring the app is ready.
    await expect(page.getByText('Connected to Source_Ecom')).toBeVisible({ timeout: 120000 }); // 2-minute wait

    // 3. AI Assistant interaction
    await page.getByRole('tab', { name: 'AI Assistant' }).click();
    await page.getByRole('button', { name: 'Quickstart Analysis' }).click();
    await page.getByText(/I've generated \d+ quickstart/).click();

    // 4. Verification toasts
    await page.getByText('Aggregated metric saved').first().click();
    await page.getByText('Distributed metric saved').nth(2).click();
    await page.getByText('Incident metric saved').nth(1).click();
    await page.getByText('Incident metric saved').first().click();

    // 5. Now that the app is ready, click "Run All Codeblocks".
    await page.getByRole('button', { name: 'Run All Codeblocks' }).click();

    // 4. Wait for the execution to finish by checking for the success toast.
    // This is the second critical wait.
    await expect(page.getByText('All code blocks executed successfully')).toBeVisible({ timeout: 300000 }); // 5-minute wait

    // 5. PUBLISH THE DASHBOARD
    // As per your instructions, navigate to the Dashboard tab and publish.
    await page.getByRole('tab', { name: 'Dashboard' }).click();
    await page.getByRole('button', { name: 'Publish Metrics' }).click();

    // 6. ASSERT: Verify publishing was successful.
    // We expect a confirmation toast message to appear.
    await expect(page.getByText('new-test Dashboard')).toBeVisible();

    // DB assertion: verify dashboard row exists for this project
    await pollUntil(
      () => assertRow('atnm_user_dashboard', { project_id: process.env.TEST_PROJECT_ID! }, {}).then(() => true).catch(() => false),
      { label: 'dashboard published to DB', timeoutMs: 15_000 }
    );
  });
});