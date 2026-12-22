import { test, expect } from '@playwright/test';

test('remove the first saved address and continue with the remaining address', async ({ page }) => {
  await page.goto('/cart');
  await page.getByRole('link', { name: 'Continue to checkout →' }).click();
  await page.getByRole('textbox', { name: 'Email address' }).fill('alex@example.com');
  await page.getByRole('textbox', { name: 'Password' }).fill('summer2025');
  await page.getByRole('button', { name: 'Sign in →' }).click();
  const addresses = page.getByRole('article');
  await expect(addresses).toHaveCount(1);
  await page.getByRole('button', { name: '+ Use a new address' }).click();
  await page.getByRole('textbox', { name: 'Full name' }).fill('Alex Morgan');
  await page.getByRole('textbox', { name: 'Email address' }).fill('alex@example.com');
  await page.getByRole('textbox', { name: 'Phone number' }).fill('74358975894');
  await page.getByRole('textbox', { name: 'Street address' }).fill('abc street');
  await page.getByRole('textbox', { name: 'City' }).fill('haryana');
  await page.getByRole('textbox', { name: 'State / province' }).fill('chandigarh');
  await page.getByRole('textbox', { name: 'Postal code' }).fill('734834');
  await page.getByRole('textbox', { name: 'Country' }).fill('india');
  await page.getByRole('button', { name: 'Save address for next time' }).click();
  await expect(addresses).toHaveCount(2);
  await addresses.first().getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(addresses).toHaveCount(1);
  const remainingAddress = addresses.first();
  const selectedAddress = remainingAddress.getByRole('button', { name: 'Selected', exact: true });
  const useAddress = remainingAddress.getByRole('button', { name: 'Use this address', exact: true });
  if (await selectedAddress.count() === 0 && await useAddress.isEnabled()) {
    await useAddress.click();
  }
  await expect(selectedAddress).toBeVisible();
  await expect(page.getByRole('button', { name: 'Place order · $32 →' })).toBeVisible();
});
