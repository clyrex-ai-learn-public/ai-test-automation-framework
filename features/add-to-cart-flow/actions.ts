import { expect, type Page } from '@playwright/test';
import type { TestData } from '../../src/data.ts';

function stringValue(data: TestData, key: string): string {
  const value = data[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Expected '${key}' to be a non-empty string in feature test data.`);
  }
  return value;
}

function numberValue(data: TestData, key: string): number {
  const value = data[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Expected '${key}' to be a number in feature test data.`);
  }
  return value;
}

export async function performRecordedActions(page: Page, data: TestData): Promise<void> {
  const productTitle = stringValue(data, 'productTitle');
  const unitPrice = numberValue(data, 'unitPrice');
  const quantity = numberValue(data, 'quantity');
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    throw new Error("Expected 'quantity' to be a positive integer in feature test data.");
  }
  if (unitPrice < 0) {
    throw new Error("Expected 'unitPrice' to be zero or greater in feature test data.");
  }

  await page.goto('/');
  await page.getByRole('link', { name: 'Shop all', exact: true }).click();
  await page.getByRole('link', { name: `View ${productTitle}` }).click();
  await expect(page.getByRole('main')).toContainText(`$${unitPrice}`);
  for (let count = 1; count < quantity; count += 1) {
    await page.getByRole('button', { name: 'Increase quantity' }).click();
  }
  await page.getByRole('button', { name: /^Add to bag ·/ }).click();
  await page.getByRole('link', { name: /^Shopping bag,/ }).click();

  await expect(page.getByRole('link', { name: productTitle, exact: true })).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: `${productTitle} quantity` })).toHaveValue(String(quantity));
  await expect(page.getByRole('main')).toContainText(`$${unitPrice * quantity}`);
}
