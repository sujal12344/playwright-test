import { expect, test } from '@playwright/test';
import { labelVideo } from '../helpers/video';

test.describe('Data Source Connection', () => {
  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'A6'); });

  test('should successfully test a data source connection', async ({ page }) => {
    const postgresConnectionString = process.env.TEST_POSTGRES_CONNECTION_STRING;
    const connectionName = process.env.TEST_CONNECTION_SOURCE_NAME ?? 'playwright_testdb_source';
    expect(postgresConnectionString, 'TEST_POSTGRES_CONNECTION_STRING must be set').toBeTruthy();

    // Set a reasonable timeout for this test.
    test.setTimeout(120_000); // 2 minutes

    // 1. Navigate to integrations.
    await page.goto('/integrations');
    await expect(page.getByRole('button', { name: '3. Data Sources (Optional)' })).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: '3. Data Sources (Optional)' }).click();

    // 2. Add another data source.
    await page.getByText('Add another Data Source', { exact: true }).click();

    // 3. Wait for the modal to load fully, then filter and choose Postgres.
    const addSourceDialog = page.getByRole('dialog', { name: 'Add Data Source' });
    await expect(addSourceDialog).toBeVisible({ timeout: 30_000 });

    // TEMP: Skip search/loading wait for now and click the visible Postgres card directly.
    // const searchRecords = addSourceDialog.getByRole('textbox', { name: 'Search Records' });
    // await expect(searchRecords).toBeVisible({ timeout: 30_000 });
    // await searchRecords.fill('postgres');
    // await expect(addSourceDialog.getByText(/\d+ record\(s\) found/i)).toBeVisible({ timeout: 30_000 });
    // const postgresConnector = addSourceDialog.getByRole('button', { name: /Postgres\s+database/i });
    // await expect(postgresConnector).toBeVisible({ timeout: 30_000 });
    // await postgresConnector.click();

    const postgresCard = addSourceDialog.getByText('Postgres', { exact: true }).first();
    await postgresCard.scrollIntoViewIfNeeded();
    await expect(postgresCard).toBeVisible({ timeout: 30_000 });
    await postgresCard.click();

    // 4. Fill connection string and parse.
    const connectionStringInput = page.getByRole('textbox', { name: 'postgresql://user:password@' });
    await expect(connectionStringInput).toBeVisible({ timeout: 30_000 });
    await connectionStringInput.fill(postgresConnectionString!);
    await page.getByRole('button', { name: 'Parse & fill form' }).click();
    await expect(page.getByText('Connection details filled. Review and test connection.')).toBeVisible({ timeout: 60_000 });

    // 5. Set connection name.
    const connectionNameInput = page.getByRole('textbox', { name: 'Connection Name' });
    await expect(connectionNameInput).toBeVisible({ timeout: 30_000 });
    await connectionNameInput.fill(connectionName);

    // 6. Test the connection.
    const testConnectionButton = page.getByRole('button', { name: 'Test Connection' });
    await expect(testConnectionButton).toBeVisible({ timeout: 30_000 });
    await testConnectionButton.click();

    // 8. ASSERT: Verify success message.
    await expect(page.getByText('Connection test successful!')).toBeVisible({ timeout: 60_000 });
  });
});