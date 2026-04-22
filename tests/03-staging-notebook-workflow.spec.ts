import { test, expect } from '@playwright/test';
import { pollUntil } from '../helpers/poll';
import { labelVideo } from '../helpers/video';

test.describe('Full Staging Notebook Creation and Monitoring Journey', () => {
  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'A3'); });

  test('should create, schedule, and monitor a staging notebook', async ({ page }) => {

    // Set a long timeout for this complex, multi-step test.
    test.setTimeout(300000); // 5 minutes

    // --- PART 1: NAVIGATE AND FIND THE NOTEBOOK ---

    const projectUrl = `/hub/project/${process.env.TEST_PROJECT_ID!}?content_id=${process.env.TEST_PROJECT_ID!}&content_type=home`;
    await page.goto(projectUrl);

    // 1. Scroll and click the "View All Notebook" button.
    const viewAllButton = page.getByRole('button', { name: /View All Notebook/i });
    await viewAllButton.scrollIntoViewIfNeeded();
    await expect(viewAllButton).toBeVisible({ timeout: 60000 });
    await viewAllButton.click();

    // 2. Identify and click the "View" button for "ECom Staging".
    const stagingCard = page.getByRole('button').filter({ hasText: /ECom Staging/i }).first();
    await expect(stagingCard).toBeVisible({ timeout: 30000 });
    await stagingCard.getByRole('button', { name: 'View', exact: true }).click();

    // --- PART 2: CONFIGURE AND SAVE ---

    // 1. Wait for the connection to be confirmed.
    await expect(page.getByText('Connected to Ecom_DWH')).toBeVisible({ timeout: 45000 });

    // 2. Save the notebook to ensure state is consistent.
    await page.getByRole('button', { name: 'Save Notebook' }).click();
    // Use a regex and a longer timeout for the save toast.
    await expect(page.getByText(/Notebook saved successfully/i)).toBeVisible({ timeout: 40000 });

    // --- PART 3: SCHEDULE THE NOTEBOOK ---

    // 1. Open the actions menu.
    await page.getByTestId('notebook-actions-trigger').click();

    // 2. Click the "Schedule" option.
    const scheduleMenuButton = page.getByRole('button', { name: 'Schedule Set up automated' });
    await expect(scheduleMenuButton).toBeVisible();
    await scheduleMenuButton.click();

    // Wait for the modal content to finish loading (spinner to disappear).
    await expect(page.getByText(/Loading Job History/i)).not.toBeVisible({ timeout: 60000 });

    // 3. Handle state cleanup: If a schedule already exists, delete it first.
    const deleteScheduleButton = page.getByRole('button', { name: 'Delete Schedule' });
    if (await deleteScheduleButton.isVisible()) {
      // Handle the deletion confirmation dialog.
      // We use Promise.all to ensure the dialog listener is ready before the click.
      await Promise.all([
        page.waitForEvent('dialog').then(dialog => dialog.accept()),
        deleteScheduleButton.click(),
      ]);

      // Assert the deletion status using the toast notification.
      const deletionToast = page.getByText(/Schedule deleted successfully/i);
      await expect(deletionToast).toBeVisible({ timeout: 20000 });

      // Re-open the scheduling modal for a fresh setup.
      await page.getByRole('button', { name: 'Save Notebook' }).click();
      await page.getByTestId('notebook-actions-trigger').click();
      await page.getByRole('button', { name: 'Schedule Set up automated' }).click();
    }

    // 4. In the scheduling modal, select the first row to run.
    const firstRowCheckbox = page.getByRole('row').nth(1).getByLabel('Select row');
    await expect(firstRowCheckbox).toBeVisible();
    await firstRowCheckbox.click();

    // 5. Proceed with the schedule setup.
    await page.getByRole('button', { name: 'Save and Next' }).click();
    await page.getByRole('button', { name: '1 Min' }).click();

    // Use an exact match to distinguish from the previous "Schedule" menu button.
    const finalScheduleButton = page.getByRole('button', { name: 'Schedule', exact: true });
    await expect(finalScheduleButton).toBeVisible();
    await finalScheduleButton.click();

    // Wait for the scheduling operation to complete.
    await expect(page.getByText(/Scheduling job/i)).not.toBeVisible({ timeout: 60000 });

    // ASSERT: Wait for the scheduling success toast.
    await expect(page.getByText(/Job has been successfully scheduled/i)).toBeVisible({ timeout: 30000 });

    // Brief pause to allow UI to stabilize after scheduling.
    await page.waitForTimeout(2000);

    // Some versions of the UI might have a Close button or stay on the page.
    // If a "Close" button appears in the modal, click it.
    const closeButton = page.getByRole('button', { name: 'Close' });
    if (await closeButton.isVisible()) {
      await closeButton.click();
    }

    // --- PART 4: MONITOR THE SCHEDULED RUN ---

    // 6. Navigate to the Monitoring page.
    await page.goto('/monitoring');

    // Wait for the monitoring page to load.
    await page.waitForLoadState('networkidle');

    // 7. Poll until the scheduled run appears in the monitoring table (up to 90 s).
    const refreshButton = page.getByRole('button', { name: 'Refresh' });
    await expect(refreshButton).toBeVisible({ timeout: 10000 });
    const runRow = page.getByRole('row', { name: /ECom Staging/i });
    await pollUntil(
      async () => {
        await refreshButton.click();
        return await runRow.isVisible().catch(() => false);
      },
      { timeoutMs: 90_000, intervalMs: 5_000, label: '1-minute scheduled run appears in monitoring' }
    );

    // 9. Click on the "ECom Staging" row to view detailed execution history.
    await runRow.click();

    // Wait for the detail view to load.
    await expect(page.getByText(/Execution history and logs for this scheduled notebook/i)).toBeVisible({ timeout: 10000 });

    // 10. Verify the most recent run was successful.
    // The detail view shows individual runs with "Success" status.
    const detailTable = page.locator('table').last();

    // Wait for the table to populate with data.
    await expect(detailTable.getByRole('row').nth(1)).toBeVisible({ timeout: 10000 });

    const firstDetailRow = detailTable.getByRole('row').nth(1);
    await expect(firstDetailRow.getByText(/Success/i)).toBeVisible({ timeout: 15000 });

    // 11. Optional: View query details if needed.
    // await firstDetailRow.getByText('View query details').click();
  });
});
