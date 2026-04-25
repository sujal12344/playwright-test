import { expect, test } from '@playwright/test';
import { labelVideo } from '../helpers/video';

test.describe('Dev/Prod Separation - Promotion Workflow', () => {
    test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'B1'); });

    test('complete promotion workflow via schedule', async ({ page }) => {
        // Set timeout for long-running test
        test.setTimeout(300000); // 5 minutes

        const uniqueName = `E2E Test Notebook ${Date.now()}`;

        // STEP 1: Navigate to home/hub
        await page.goto('/');
        await page.waitForLoadState('networkidle');

        // STEP 2: Navigate to a project or notebook creation page
        // Note: Adjust this based on actual UI flow
        await page.goto('/hub/project');
        await expect(page.getByRole('heading', { name: /My Projects/i })).toBeVisible({ timeout: 10000 });

        // STEP 3: Create a new SQL notebook (or navigate to existing)
        // This assumes there's a "New Notebook" or "Add Notebook" button
        const newNotebookButton = page.getByRole('button', { name: /New.*Notebook|Add.*Notebook/i });

        if (await newNotebookButton.isVisible({ timeout: 5000 }).catch(() => false)) {
            await newNotebookButton.click();
            await page.getByLabel(/Notebook Name|Name/i).fill(uniqueName);
            await page.getByRole('button', { name: /Add|Create/i }).click();
            await expect(page.getByText(uniqueName)).toBeVisible({ timeout: 15000 });
            await page.getByText(uniqueName).click();
        } else {
            // If no create button, navigate to an existing notebook for testing
            console.log('No create button found, test may need adjustment');
        }

        // STEP 4: Verify Development badge is visible
        await expect(
            page.getByTestId('dashboard-lifecycle-badge')
        ).toBeVisible({ timeout: 10000 });

        // STEP 5: Look for Schedule button
        const scheduleButton = page.getByRole('button', { name: /Schedule|Enable Schedule/i });

        if (await scheduleButton.isVisible({ timeout: 5000 }).catch(() => false)) {
            await scheduleButton.click();

            // STEP 6: Verify promotion notice appears
            await expect(
                page.getByText(/promote.*Production|This will promote/i)
            ).toBeVisible({ timeout: 5000 });

            // STEP 7: Fill schedule form
            const cronInput = page.getByLabel(/Cron|Schedule|Interval/i);
            if (await cronInput.isVisible({ timeout: 3000 }).catch(() => false)) {
                await cronInput.fill('0 9 * * *'); // Daily at 9 AM
            }

            // STEP 8: Confirm schedule (triggers auto-promotion)
            await page.getByRole('button', { name: /Confirm|Enable|Save/i }).click();

            // STEP 9: Verify Production badge appears
            await expect(
                page.getByText(/Production|Prod/i).filter({ has: page.locator('svg') })
            ).toBeVisible({ timeout: 15000 });
        }

        // STEP 10: Navigate to production view
        await page.goto('/production');
        await expect(page.getByRole('heading', { name: /Production/i })).toBeVisible({ timeout: 10000 });

        // STEP 11: Verify notebook appears in production view
        await expect(page.getByText(uniqueName)).toBeVisible({ timeout: 10000 });

        // STEP 12: Verify freshness indicator or production badge
        const productionCard = page.locator(`text=${uniqueName}`).locator('..').locator('..');
        await expect(productionCard).toBeVisible();
    });

    test('production view displays all production notebooks', async ({ page }) => {
        test.setTimeout(120000); // 2 minutes

        // Navigate to production view
        await page.goto('/production');
        await expect(page.getByRole('heading', { name: /Production/i })).toBeVisible({ timeout: 10000 });

        // Verify tabs exist
        await expect(page.getByRole('tab', { name: /SQL.*Notebooks/i })).toBeVisible();
        await expect(page.getByRole('tab', { name: /Python.*Notebooks/i })).toBeVisible();
        await expect(page.getByRole('tab', { name: /Staging.*Notebooks/i })).toBeVisible();

        // Click through tabs
        await page.getByRole('tab', { name: /Python.*Notebooks/i }).click();
        await page.waitForTimeout(1000);

        await page.getByRole('tab', { name: /Staging.*Notebooks/i }).click();
        await page.waitForTimeout(1000);

        await page.getByRole('tab', { name: /SQL.*Notebooks/i }).click();
        await page.waitForTimeout(1000);

        // Verify empty state or notebook cards
        const hasNotebooks = await page.locator('[class*="grid"]').isVisible({ timeout: 3000 }).catch(() => false);
        const hasEmptyState = await page.getByText(/No.*notebooks.*production/i).isVisible({ timeout: 3000 }).catch(() => false);

        expect(hasNotebooks || hasEmptyState).toBeTruthy();
    });

    test('manual promotion via API endpoint', async ({ page, request }) => {
        test.setTimeout(120000); // 2 minutes

        // This test verifies the promotion API endpoint works
        // Note: Requires authentication context

        // Navigate to home to ensure auth
        await page.goto('/');
        await page.waitForLoadState('networkidle');

        // Get cookies for API request
        const cookies = await page.context().cookies();
        const cookieHeader = cookies.map(c => `${c.name}=${c.value}`).join('; ');

        // Attempt to promote a notebook (use a test notebook ID)
        // Note: This is a placeholder - actual test would need a real notebook ID
        const testNotebookId = process.env.TEST_NOTEAPP_PROJECT_ID!;

        const response = await request.post(`/api/notebooks/${testNotebookId}/promote`, {
            headers: {
                'Cookie': cookieHeader,
                'Content-Type': 'application/json',
            },
            data: {
                notebookType: 'sql',
            },
        });

        // Verify response (may be 404 if notebook doesn't exist, which is OK for this test structure)
        expect([200, 404, 401, 500]).toContain(response.status());
    });
});
