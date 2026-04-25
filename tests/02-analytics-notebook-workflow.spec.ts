import { expect, test } from '@playwright/test';
import { labelVideo } from '../helpers/video';

test.describe('Full Notebook Quickstart E2E User Journey', () => {
  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'A2'); });

  test('should quickstart a notebook and publish the dashboard', async ({ page }) => {

    // Set a very long timeout for this entire test to accommodate the long waits.
    test.setTimeout(60_000); // 1 minutes

    // 1. Navigate directly to the Analytic Notebook, bypassing the UI for speed and staAnalyticlity.
    const AnalyticNotebookUrl = `/hub/project/${process.env.TEST_PROJECT_ID!}?content_id=${process.env.TEST_ANALYTICS_NB_CONTENT_ID!}&content_type=notebook&notebookType=analytics`;
    await page.goto(AnalyticNotebookUrl);

    // 2. Wait for the initial, long-running database connection to complete.
    // This is the first critical wait, ensuring the app is ready.
    await expect(page.getByText(`Connected to ${process.env.TEST_DATA_SOURCE}`)).toBeVisible({ timeout: 120000 }); // 2-minute wait

    // 3. AI Assistant interaction
    await page.getByRole('tab', { name: 'AI Assistant' }).click();
    await page.getByRole('button', { name: 'Quickstart Analysis' }).click();
    await page.getByText('Quickstart (default)').click();

    // 4. Verification toasts
    // await page.getByText('Aggregated metric saved').first().click();
    // await page.getByText('Distributed metric saved').nth(2).click();
    // await page.getByText('Incident metric saved').nth(1).click();
    // await page.getByText('Incident metric saved').first().click();

    // 5. Now that the app is ready, click "Run All Codeblocks".
    await page.getByRole('button', { name: 'Run All Codeblocks' }).click();

    // 4. Wait for the execution to finish by checking for the success toast.
    // This is the second critical wait.
    await expect(page.getByText('All code blocks executed successfully')).toBeVisible({ timeout: 60_000 }); // 5-minute wait

    // 5. PUBLISH THE DASHBOARD
    // As per your instructions, navigate to the Dashboard tab and publish.
    await page.getByRole('tab', { name: 'Dashboard' }).click();
    const firstMetricCheckbox = page.getByRole('checkbox', { name: /select row/i }).first();
    await firstMetricCheckbox.check();
    await expect(firstMetricCheckbox).toBeChecked();
    await page.getByRole('button', { name: 'Publish Metrics' }).click();

    // 6. ASSERT: Verify publishing was successful.
    // We expect a confirmation toast message to appear.
    await expect(page.getByText('Dashboard updated successfully.')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Operation NB')).toBeVisible();
    await expect(page.getByText('Total Notebooks')).toBeVisible();

    // DB assertion: verify dashboard row exists for this project
    // await pollUntil(
    //   () => assertRow('atnm_user_dashboard', { project_id: process.env.TEST_PROJECT_ID! }, {}).then(() => true).catch(() => false),
    //   { label: 'dashboard published to DB', timeoutMs: 60_000 }
    // );
  });
});