import { test, expect } from '@playwright/test';
import { assertRow } from '../helpers/assert-db';
import { pollUntil } from '../helpers/poll';
import { labelVideo } from '../helpers/video';

test.describe('Full NoteApp E2E User Journey', () => {
  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'A1'); });

  test('should open a project, run a notebook, and publish a data app', async ({ page }) => {
    
    test.setTimeout(360000); // 6-minute timeout for the whole test

    // 1. Navigate and wait for the initial page shell to load.
    await page.goto('/hub/project');
    await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();

    await page.goto(`/hub/project/${process.env.TEST_NOTEAPP_PROJECT_ID!}`);

    await expect(page.getByText('Project Status')).toBeVisible({ timeout: 30000 });

    await page.waitForLoadState('networkidle');

    // 3. Now that the app is truly idle and ready, click to view the NoteApps.
    // The onClick handler will now have the correct state and build the correct URL.
    const noteAppUrl = `/hub/project/${process.env.TEST_NOTEAPP_PROJECT_ID!}?content_id=${process.env.TEST_NOTEAPP_CONTENT_ID!}&content_type=notebook&notebookType=operation`;
    await page.goto(noteAppUrl);

    await expect(page.getByText('Connected to lending_db')).toBeVisible({ timeout: 120000 });

    // ASSERT: Verify the notebook editor has loaded.
    await expect(page.getByRole('button', { name: 'Run All Codeblocks' })).toBeVisible();

    // (The rest of the test continues as before)
    await page.getByRole('button', { name: 'Run All Codeblocks' }).click();

    await expect(page.getByText('All code blocks executed successfully')).toBeVisible({ timeout: 300000 });

    await page.getByRole('tab', { name: 'Data App' }).click();
    await page.getByRole('button', { name: 'Publish Metrics' }).click();
    await expect(page.getByText('Lending Management Azure Test DataApp')).toBeVisible();

    // DB assertion: verify metrics row exists for this project
    await pollUntil(
      () => assertRow('atnm_user_metrics', { project_id: process.env.TEST_NOTEAPP_PROJECT_ID! }, {}).then(() => true).catch(() => false),
      { label: 'metrics published to DB', timeoutMs: 15_000 }
    );
  });
});