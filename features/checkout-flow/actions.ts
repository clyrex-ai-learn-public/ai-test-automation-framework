import { expect, type Locator, type Page } from '@playwright/test';
import type { TestData } from '../../src/data.ts';

export type CheckoutScenario = 'empty-cart' | 'checkout' | 'pipeline-checkout';

type CartItem = { productName: string; quantity: number };

export type RecordedActionResult =
  | { scenario: 'empty-cart' }
  | { scenario: 'checkout' | 'pipeline-checkout'; orderId: string; items: CartItem[] };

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

async function readCartItems(page: Page): Promise<CartItem[]> {
  const quantityInputs = page.getByRole('spinbutton');
  await expect(quantityInputs.first()).toBeVisible();
  const items = await quantityInputs.evaluateAll((inputs) => inputs.map((input) => {
    const field = input as HTMLInputElement;
    const label = field.getAttribute('aria-label') ?? field.labels?.[0]?.textContent ?? '';
    return {
      productName: label.replace(/\s+quantity$/i, '').trim(),
      quantity: Number(field.value),
    };
  }));

  if (items.length === 0) {
    throw new Error('Expected the add-to-cart flow to leave at least one item in the shopping bag.');
  }
  if (items.some((item) => !item.productName || !Number.isSafeInteger(item.quantity) || item.quantity < 1)) {
    throw new Error('The shopping bag contains an item with an unreadable name or quantity.');
  }
  return items;
}

async function selectOrEnterAddress(page: Page, data: TestData): Promise<void> {
  const streetAddress = stringValue(data, 'streetAddress');
  const city = stringValue(data, 'city');
  const state = stringValue(data, 'state');
  const postalCode = stringValue(data, 'postalCode');
  const country = stringValue(data, 'country');
  const fullNameField = page.getByRole('textbox', { name: 'Full name', exact: true });

  if (await fullNameField.count() > 0) {
    await fullNameField.fill(stringValue(data, 'fullName'));
    await page.getByRole('textbox', { name: 'Email address', exact: true }).fill(stringValue(data, 'accountEmail'));
    await page.getByRole('textbox', { name: 'Phone number', exact: true }).fill(stringValue(data, 'phone'));
    await page.getByRole('textbox', { name: 'Street address', exact: true }).fill(streetAddress);
    await page.getByRole('textbox', { name: 'City', exact: true }).fill(city);
    await page.getByRole('textbox', { name: 'State / province', exact: true }).fill(state);
    await page.getByRole('textbox', { name: 'Postal code', exact: true }).fill(postalCode);
    await page.getByRole('textbox', { name: 'Country', exact: true }).fill(country);
    return;
  }

  const addressText = [streetAddress, `${city}, ${state} ${postalCode}`, country]
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase();
  const savedAddresses = page.getByRole('article');
  const noSavedAddresses = page.getByText('No saved addresses yet.', { exact: true });
  await expect(noSavedAddresses.or(savedAddresses.first())).toBeVisible();

  let matchingAddress: Locator | undefined;
  for (let index = 0; index < await savedAddresses.count(); index += 1) {
    const addressCard = savedAddresses.nth(index);
    const cardText = (await addressCard.innerText()).replace(/\s+/g, ' ').trim().toLocaleLowerCase();
    if (cardText.includes(addressText)) {
      matchingAddress = addressCard;
      break;
    }
  }

  if (matchingAddress) {
    const selectButton = matchingAddress.getByRole('button', { name: 'Use this address', exact: true });
    if (await selectButton.count() > 0) {
      await selectButton.click();
    }
    await expect(matchingAddress.getByRole('button', { name: 'Selected', exact: true })).toBeVisible();
    return;
  }

  await page.getByRole('button', { name: '+ Use a new address', exact: true }).click();
  await page.getByRole('textbox', { name: 'Phone number' }).fill(stringValue(data, 'phone'));
  await page.getByRole('textbox', { name: 'Street address' }).fill(streetAddress);
  await page.getByRole('textbox', { name: 'City' }).fill(city);
  await page.getByRole('textbox', { name: 'State / province' }).fill(state);
  await page.getByRole('textbox', { name: 'Postal code' }).fill(postalCode);
  await page.getByRole('textbox', { name: 'Country' }).fill(country);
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

  let items: CartItem[];
  let total: number | undefined;
  if (scenario === 'pipeline-checkout') {
    items = await readCartItems(page);
  } else {
    const productName = stringValue(data, 'productName');
    const detailQuantity = numberValue(data, 'productDetailQuantity');
    const quantity = numberValue(data, 'productQuantity');
    const unitPrice = numberValue(data, 'productUnitPrice');
    total = unitPrice * quantity;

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
    items = [{ productName, quantity }];
  }

  for (const item of items) {
    await expect(page.getByRole('main')).toContainText(item.productName);
  }
  if (total !== undefined) {
    await expect(page.getByRole('main')).toContainText(`$${total}`);
  }
  await page.getByRole('link', { name: 'Continue to checkout →' }).click();

  const passwordField = page.getByRole('textbox', { name: 'Password' });
  const checkoutHeading = page.getByRole('heading', { name: "Let's get it to you." });
  await expect(passwordField.or(checkoutHeading).first()).toBeVisible();
  if (await passwordField.isVisible()) {
    await page.getByRole('textbox', { name: 'Email address' }).fill(stringValue(data, 'accountEmail'));
    await passwordField.fill(stringValue(data, 'accountPassword'));
    await page.getByRole('button', { name: 'Sign in →' }).click();
    const signInError = page.getByRole('alert').filter({ hasText: /invalid|incorrect|failed|unable|try again/i });
    await expect(checkoutHeading.or(signInError).first()).toBeVisible();
    await expect(checkoutHeading).toBeVisible();
  }

  await expect(checkoutHeading).toBeVisible();

  await selectOrEnterAddress(page, data);

  for (const item of items) {
    await expect(page.getByRole('main')).toContainText(item.productName);
    await expect(page.getByRole('main')).toContainText(`Qty ${item.quantity}`);
  }
  if (total !== undefined) {
    await expect(page.getByRole('main')).toContainText(`$${total}`);
  }
  await page.getByRole('button', { name: /^Place order(?: ·|$)/ }).click();

  await expect(page.getByRole('heading', { name: "It's official. Good things are coming." })).toBeVisible();
  for (const item of items) {
    await expect(page.getByRole('main')).toContainText(item.productName);
    await expect(page.getByRole('main')).toContainText(`Quantity ${item.quantity}`);
  }
  if (total !== undefined) {
    await expect(page.getByRole('main')).toContainText(`$${total}`);
  }
  const orderLabel = await page.getByText(/^ORDER ORD-/).innerText();
  const orderId = orderLabel.replace(/^ORDER\s+/, '');

  await page.getByRole('link', { name: '← All orders' }).click();
  return { scenario, orderId, items };
}
