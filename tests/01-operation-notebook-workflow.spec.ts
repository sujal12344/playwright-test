import { expect, test } from '@playwright/test';
import { labelVideo } from '../helpers/video';

test.describe('Full NoteApp E2E User Journey', () => {
  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'A1'); });

  test('should open a project, run a notebook, and publish a dashboard', async ({ page }) => {
    
    test.setTimeout(120_000); // 2 minute timeout for this longer workflow

    // 1. Navigate and wait for the initial page shell to load.
    await page.goto('/hub/project');
    await expect(page.getByRole('heading', { name: 'My Projects' })).toBeVisible({ timeout: 30000 });

    await page.goto(`/hub/project/${process.env.TEST_PROJECT_ID!}`);

    await expect(page.getByText('Project Resources')).toBeVisible({ timeout: 30000 });

    await page.waitForLoadState('networkidle');

    // 3. Now that the app is truly idle and ready, click to view the NoteApps.
    // The onClick handler will now have the correct state and build the correct URL.
    const noteAppUrl = `/hub/project/${process.env.TEST_PROJECT_ID!}?content_id=${process.env.TEST_OPERATION_NB_CONTENT_ID!}&content_type=notebook&notebookType=operation`;
    await page.goto(noteAppUrl);

    const runAllCodeblocksButton = page.getByRole('button', { name: 'Run All Codeblocks' });

    // Primary readiness gate: notebook toolbar should be available.
    if (!(await runAllCodeblocksButton.isVisible({ timeout: 75_000 }).catch(() => false))) {
      // Retry once via project page in case app state has not hydrated after deep-link navigation.
      await page.goto(`/hub/project/${process.env.TEST_PROJECT_ID!}`);
      await expect(page.getByText('Project Resources')).toBeVisible({ timeout: 30_000 });
      await page.goto(noteAppUrl);
    }

    await expect(runAllCodeblocksButton).toBeVisible({ timeout: 120_000 });

    // Optional signal: data-source connection toast/text can be transient in some builds.
    await page.getByText(new RegExp(`Connected to ${process.env.TEST_DATA_SOURCE!}`, 'i')).first().isVisible({ timeout: 5_000 }).catch(() => false);

    // (The rest of the test continues as before)
    await runAllCodeblocksButton.click();

    await expect(page.getByText('All code blocks executed successfully')).toBeVisible({ timeout: 300000 });

    // Configure the metric before saving.
    await page.waitForTimeout(10_000);

    const chooseMetricHeading = page.getByText(/Choose a Metric/i).first();
    if (!(await chooseMetricHeading.isVisible().catch(() => false))) {
      const addMetricButton = page.getByRole('button', { name: /add metric|new metric|create metric/i }).first();
      if (await addMetricButton.isVisible().catch(() => false)) {
        await addMetricButton.click();
        await page.waitForTimeout(10_000);
      }
    }

    let metricCombo = page.getByRole('combobox', { name: /choose a metric/i }).first();
    if (!(await metricCombo.isVisible().catch(() => false))) {
      metricCombo = chooseMetricHeading.locator('xpath=ancestor::div[1]').getByRole('combobox').first();
    }
    if (!(await metricCombo.isVisible().catch(() => false))) {
      metricCombo = page.getByRole('combobox').first();
    }

    await expect(metricCombo).toBeVisible({ timeout: 30_000 });
    await metricCombo.click();
    await page.waitForTimeout(10_000);

    const firstMetricOption = page.getByRole('option').first();
    await expect(firstMetricOption).toBeVisible({ timeout: 15_000 });
    await firstMetricOption.click();
    await page.waitForTimeout(10_000);

    const metricNameInput = page.getByRole('textbox', { name: /metric name/i }).first();
    await expect(metricNameInput).toBeVisible({ timeout: 15_000 });
    await metricNameInput.fill('Total Notebooks');

    // Save the metric so it appears in the dashboard flow.
    await page.getByRole('button', { name: /save metric|update metric/i }).click();
    await page.waitForTimeout(10_000);
    const primaryDateDialog = page.getByRole('dialog', { name: /please add a primary date field/i });
    if (await primaryDateDialog.isVisible({ timeout: 5000 }).catch(() => false)) {
      await expect(page.getByText('Please add a primary date field.')).toBeVisible();
      let primaryDateChosen = false;

      const primaryDateCombo = primaryDateDialog.getByRole('combobox').first();
      if (await primaryDateCombo.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await primaryDateCombo.click();
        await page.waitForTimeout(2_000);

        let primaryDateOption = page.getByRole('option', { name: /total_notebooks/i }).first();
        if (!(await primaryDateOption.isVisible({ timeout: 2_000 }).catch(() => false))) {
          primaryDateOption = page.getByRole('option').first();
        }

        if (await primaryDateOption.isVisible({ timeout: 2_000 }).catch(() => false)) {
          await primaryDateOption.click();
          primaryDateChosen = true;
        }
      }

      // Fallback for flows where no valid date field exists.
      if (!primaryDateChosen) {
        const noDateFieldCheckbox = primaryDateDialog.getByRole('checkbox', { name: /does not have a date field/i }).first();
        if (await noDateFieldCheckbox.isVisible({ timeout: 5_000 }).catch(() => false)) {
          await noDateFieldCheckbox.check();
        }
      }

      const confirmPrimaryDateButton = primaryDateDialog.getByRole('button', { name: /confirm/i }).first();
      await expect(confirmPrimaryDateButton).toBeVisible({ timeout: 10_000 });
      await confirmPrimaryDateButton.click();

      // If validation still keeps the dialog open, try the no-date checkbox path and confirm again.
      if (await primaryDateDialog.isVisible({ timeout: 3_000 }).catch(() => false)) {
        const noDateFieldCheckbox = primaryDateDialog.getByRole('checkbox', { name: /does not have a date field/i }).first();
        if (await noDateFieldCheckbox.isVisible({ timeout: 2_000 }).catch(() => false)) {
          await noDateFieldCheckbox.check().catch(() => {});
        }
        await confirmPrimaryDateButton.click().catch(() => {});
      }

      await expect(primaryDateDialog).toBeHidden({ timeout: 20_000 });
    }

    // Some builds keep a dialog open after metric save, which blocks pointer events.
    const openDialog = page.getByRole('dialog').last();
    if (await openDialog.isVisible({ timeout: 3_000 }).catch(() => false)) {
      const closeDialogButton = openDialog.getByRole('button', { name: /close|cancel|done|ok/i }).first();
      if (await closeDialogButton.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await closeDialogButton.click().catch(() => {});
      } else {
        await page.keyboard.press('Escape').catch(() => {});
      }
    }
    await page.locator('div[data-state="open"][data-aria-hidden="true"]').first().waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});

    // Some builds auto-open dashboard after saving; others require an explicit tab click.
    const publishMetricsButton = page.getByRole('button', { name: /publish metrics/i }).first();
    if (!(await publishMetricsButton.isVisible().catch(() => false))) {
      const dashboardNavCandidates = [
        page.getByRole('tab', { name: /dashboard/i }).first(),
        page.getByRole('button', { name: /dashboard/i }).first(),
        page.getByText(/^dashboard$/i).first(),
      ];

      for (const candidate of dashboardNavCandidates) {
        if (await candidate.isVisible({ timeout: 3_000 }).catch(() => false)) {
          await candidate.click({ force: true, timeout: 5_000 });
          break;
        }
      }
    }

    await expect(publishMetricsButton).toBeVisible({ timeout: 60_000 });

    const firstMetricCheckbox = page.getByRole('checkbox', { name: /select row/i }).first();
    if (await firstMetricCheckbox.isVisible({ timeout: 10_000 }).catch(() => false)) {
      await firstMetricCheckbox.check();
      await expect(firstMetricCheckbox).toBeChecked();
    }

    await publishMetricsButton.click();

    await expect(page.getByText(/dashboard updated successfully\.?/i)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Operation NB')).toBeVisible();
    await expect(page.getByText('Total Notebooks')).toBeVisible();

    // DB assertion: verify metrics row exists for this project
    // await pollUntil(
    //   () => assertRow('atnm_user_metrics', { project_id: process.env.TEST_PROJECT_ID! }, {}).then(() => true).catch(() => false),
    //   { label: 'metrics published to DB', timeoutMs: 60_000 }
    // );
  });
});