import { test as setup, expect } from '@playwright/test';

// Define the path where the authentication state will be saved.
const authFile = 'playwright/.auth/user.json';

setup('authenticate', async ({ page }) => {
  await page.goto('/');

  // If already logged in, we might be redirected to /home immediately.
  const loginHeading = page.getByText('Enter your email below to sign in');

  if (await loginHeading.isVisible({ timeout: 10000 })) {
    await page.getByPlaceholder('you@example.com').fill('abhranshu.bagchi@gmail.com');
    await page.locator('input[type="password"]').fill('123456');

    // Use a more robust locator for the submit button.
    const signInButton = page.locator('button[type="submit"]');
    await signInButton.click();
  }

  // Wait for the final URL and heading to ensure a successful login.
  // We use a regex to match "Welcome back, ..." and give it a generous timeout.
  await expect(page.getByRole('heading', { name: /Welcome back,/i })).toBeVisible({ timeout: 30000 });

  // Save the session state.
  await page.context().storageState({ path: authFile });
});