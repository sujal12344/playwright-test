import { test, expect } from '@playwright/test';
import { labelVideo } from '../helpers/video';

test.describe('Data Source Connection', () => {
  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'A6'); });

  test('should successfully test a data source connection', async ({ page }) => {

    // Set a reasonable timeout for this test.
    test.setTimeout(120000); // 2 minutes

    // 1. Navigate directly to the confirmed Data Integrations page URL.
    await page.goto('/integrations');

    // 2. Click the "+ Source" button.
    await page.getByRole('button', { name: '+ Source' }).nth(1).click();

    // 3. Click on the "source-sds" data source.
    const sourceCardText = page.getByText('source-sds', { exact: true });
    await sourceCardText.scrollIntoViewIfNeeded();
    await sourceCardText.click({ force: true });

    // 4. Click the "Test Connection" button.
    const testConnectionButton = page.getByRole('button', { name: 'Test Connection' });
    await expect(testConnectionButton).toBeVisible();
    await testConnectionButton.click();

    // 5. ASSERT: Double-click the success message.
    await page.getByText('Connection test successful!').dblclick();
  });
});