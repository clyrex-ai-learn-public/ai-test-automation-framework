import { test, expect } from '@playwright/test';

test('add a Coastline Canvas Tote to the shopping bag', async ({ page }) => {
  await page.goto('http://localhost:3000/');
  await page.getByRole('link', { name: 'Women', exact: true }).click();
  await page.getByRole('link', { name: 'View Coastline Canvas Tote' }).click();
  await page.getByRole('button', { name: /^Add to bag ·/ }).click();
  await page.getByRole('link', { name: /^Shopping bag,/ }).click();
});