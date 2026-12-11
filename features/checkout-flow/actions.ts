import { randomInt } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import type { TestData } from '../../src/data.ts';

export type CheckoutScenario = 'empty-cart' | 'checkout';

export type RecordedActionResult =
  | { scenario: 'empty-cart' }
  | { scenario: 'checkout'; orderId: string };

function stringValue(data: TestData, key: string): string {
  const value = data[key];
  if (typeof value !== 'string') {
    throw new Error(`Expected '${key}' to be a string in feature test data.`);
  }
  return value;
}

function numberValue(data: TestData, key: string): number {
  const value = data[key];
  if (typeof value !== 'number') {
    throw new Error(`Expected '${key}' to be a number in feature test data.`);
  }
  return value;
}

export async function performRecordedActions(
  page: Page,
  data: TestData,
  scenario: CheckoutScenario,
): Promise<RecordedActionResult> {
  await page.goto('/');
  await page.getByRole('link', { name: /^Shopping bag,/ }).click();

  if (scenario === 'empty-cart') {
    await expect(page.getByText('Your bag is taking a little breather')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Continue to checkout →' })).toHaveCount(0);
    return { scenario };
  }

  const productName = stringValue(data, 'productName');
  const detailQuantity = numberValue(data, 'productDetailQuantity');
  const quantity = numberValue(data, 'productQuantity');
  const unitPrice = numberValue(data, 'productUnitPrice');
  const total = unitPrice * quantity;

  await page.getByRole('banner').getByRole('link', { name: 'The ColoClothes home' }).click();
  await page.goto('/products');
  await page.getByRole('link', { name: `View ${productName}` }).click();
  for (let count = 1; count < detailQuantity; count += 1) {
    await page.getByRole('button', { name: 'Increase quantity' }).click();
  }
  await page.getByRole('button', { name: /^Add to bag ·/ }).click();
  await page.getByRole('link', { name: /^Shopping bag,/ }).click();

  const quantityInput = page.getByRole('spinbutton', { name: `${productName} quantity` });
  for (let count = detailQuantity; count < quantity; count += 1) {
    await page.getByRole('button', { name: `Increase ${productName}` }).click();
  }
  await expect(quantityInput).toHaveValue(String(quantity));
  await expect(page.getByRole('main')).toContainText(productName);
  await expect(page.getByRole('main')).toContainText(`$${total}`);
  await page.getByRole('link', { name: 'Continue to checkout →' }).click();

  await page.getByRole('textbox', { name: 'Email address' }).fill(stringValue(data, 'accountEmail'));
  await page.getByRole('textbox', { name: 'Password' }).fill(stringValue(data, 'accountPassword'));
  await page.getByRole('button', { name: 'Sign in →' }).click();

  const uniqueSuffix = `${Date.now().toString(36)}${randomInt(0, 36 ** 4).toString(36).padStart(4, '0')}`;
  await page.getByRole('textbox', { name: 'Phone number' }).fill(`74${randomInt(100_000_000, 1_000_000_000)}`);
  await page.getByRole('textbox', { name: 'Street address' }).fill(`${stringValue(data, 'streetAddress')} ${uniqueSuffix}`);
  await page.getByRole('textbox', { name: 'City' }).fill(stringValue(data, 'initialCity'));
  await page.getByRole('textbox', { name: 'City' }).fill(`${stringValue(data, 'city')} ${uniqueSuffix}`);
  await page.getByRole('textbox', { name: 'State / province' }).fill(`${stringValue(data, 'state')} ${uniqueSuffix}`);
  await page.getByRole('textbox', { name: 'Postal code' }).fill(String(randomInt(100_000, 1_000_000)));
  await page.getByRole('textbox', { name: 'Country' }).fill(stringValue(data, 'country'));

  await expect(page.getByRole('main')).toContainText(productName);
  await expect(page.getByRole('main')).toContainText(`Qty ${quantity}`);
  await expect(page.getByRole('main')).toContainText(`$${total}`);
  await page.getByRole('button', { name: /^Place order ·/ }).click();

  await expect(page.getByRole('heading', { name: "It's official. Good things are coming." })).toBeVisible();
  await expect(page.getByRole('main')).toContainText(productName);
  await expect(page.getByRole('main')).toContainText(`Quantity ${quantity}`);
  await expect(page.getByRole('main')).toContainText(`$${total}`);
  const orderLabel = await page.getByText(/^ORDER ORD-/).innerText();
  const orderId = orderLabel.replace(/^ORDER\s+/, '');

  await page.getByRole('link', { name: '← All orders' }).click();
  return { scenario, orderId };
}
