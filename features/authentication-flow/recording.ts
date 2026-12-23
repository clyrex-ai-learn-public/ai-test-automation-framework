import { test } from '@playwright/test';

test('open the OTP sign-in form', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: /Login via OTP/i }).click();
});
