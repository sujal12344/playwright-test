import { test, expect } from '@playwright/test';
import { supabase, assertRow } from '../helpers/assert-db';
import { pollUntil } from '../helpers/poll';
import { labelVideo } from '../helpers/video';
import path from 'path';

const analystState = path.join(__dirname, '../.auth/analyst.json');

test.describe('H — Briefs', () => {
  let briefId: string;

  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'H'); });

  test.afterAll(async () => {
    if (briefId) {
      await supabase.from('atnm_user_brief').delete().eq('id', briefId);
    }
  });

  test('H1 — Author and publish a brief → visible in atnm_user_brief', async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: analystState });
    const page = await ctx.newPage();

    await page.goto('/hub/briefs/new');

    // Fill in brief title (use placeholder as fallback if testid not present in deployed build)
    const titleInput = page.getByTestId('brief-title-input').or(page.getByPlaceholder('Untitled Brief...'));
    await expect(titleInput.first()).toBeVisible({ timeout: 15_000 });

    const briefTitle = `e2e-brief-${Date.now().toString(36)}`;
    await titleInput.first().fill(briefTitle);

    // Publish the brief
    const publishBtn = page.getByTestId('brief-publish-btn').or(page.getByRole('button', { name: /publish brief/i }));
    await publishBtn.first().click();

    // After publish, redirected to the briefs list page (not the /new editor)
    await page.waitForURL(/\/hub\/briefs(\?|$|#)/, { timeout: 20_000 });

    await pollUntil(
      async () => {
        const { data } = await supabase
          .from('atnm_user_brief')
          .select('id')
          .eq('title', briefTitle)
          .eq('state', 'published')
          .maybeSingle();
        if (data) {
          briefId = data.id;
          return true;
        }
        return false;
      },
      { label: 'atnm_user_brief published row', timeoutMs: 15_000 }
    );

    expect(briefId).toBeTruthy();
    await assertRow('atnm_user_brief', { id: briefId }, { state: 'published' });

    await ctx.close();
  });

  test('H2 — Brief visibility scope is configurable (org-wide vs restricted)', async ({ browser }) => {
    test.skip(!briefId, 'H1 must pass first to get briefId');

    const ctx = await browser.newContext({ storageState: analystState });
    const page = await ctx.newPage();

    // Navigate to edit the existing brief
    await page.goto(`/hub/briefs/${briefId}/edit`);
    await expect(page.getByTestId('brief-title-input')).toBeVisible({ timeout: 15_000 });

    // Open settings panel and toggle to restricted
    await page.getByRole('button', { name: /settings/i }).click();

    // The restricted option should be clickable
    const restrictedOption = page.getByText('Restricted Access');
    await expect(restrictedOption).toBeVisible({ timeout: 5_000 });
    await restrictedOption.click();

    // Verify restricted scope is now selected in DB by checking the page saves it
    await page.getByTestId('brief-publish-btn').click();
    await page.waitForURL(/\/hub\/briefs(\?|$|#)/, { timeout: 15_000 });

    await assertRow('atnm_user_brief', { id: briefId }, { visibility_scope: 'restricted' });

    await ctx.close();
  });
});
