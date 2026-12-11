import type { Page } from '@playwright/test';
import type { TestData } from '../../src/data.ts';

export async function performRecordedActions(page: Page, data: TestData): Promise<void> {
  await page.goto('/');
  await page.getByRole('link', { name: 'Women', exact: true }).click();
  await page.getByRole('link', { name: 'View Coastline Canvas Tote' }).click();
  await page.getByRole('button', { name: /^Add to bag ·/ }).click();
  await page.getByRole('link', { name: /^Shopping bag,/ }).click();
}
