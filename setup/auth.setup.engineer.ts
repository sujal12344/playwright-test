import { test as setup } from '@playwright/test';
import path from 'path';

const authFile = path.join(__dirname, '../.auth/engineer.json');

setup('authenticate as engineer', async ({ page }) => {
  await page.goto('/');
  const loginHeading = page.getByText('Enter your email below to sign in');
  if (await loginHeading.isVisible({ timeout: 10000 })) {
    await page.getByPlaceholder('you@example.com').fill(process.env.TEST_ENGINEER_EMAIL!);
    await page.locator('input[type="password"]').fill(process.env.TEST_ENGINEER_PASSWORD!);
    await page.locator('button[type="submit"]').click();
  }
  await page.waitForURL(url => !url.pathname.match(/^\/(login|auth|sign-?in)?$/), { timeout: 30000 });
  await page.context().storageState({ path: authFile });
});
