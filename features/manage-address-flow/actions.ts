import { expect, type Locator, type Page } from '@playwright/test';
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
    throw new Error(`Expected '${key}' to be a finite number in feature test data.`);
  }
  return value;
}

function isPipelineCart(): boolean {
  const features = process.env.PW_PIPELINE_FEATURES?.split(',') ?? [];
  const cartIndex = features.indexOf('add-to-cart-flow');
  const manageAddressIndex = features.indexOf('manage-address-flow');
  return Boolean(process.env.PW_PIPELINE_STORAGE_STATE) &&
    cartIndex !== -1 && manageAddressIndex > cartIndex;
}

async function ensureShoppingBag(page: Page, data: TestData): Promise<void> {
  await page.goto('/cart');
  await expect(page.getByRole('heading', { name: 'Your bag.' })).toBeVisible();
  const bagItems = page.getByRole('spinbutton');
  if (await bagItems.count() > 0) {
    return;
  }

  if (isPipelineCart()) {
    throw new Error('The pipeline cart is empty before manage-address-flow.');
  }

  const productName = stringValue(data, 'productName');
  const unitPrice = numberValue(data, 'productUnitPrice');
  const quantity = numberValue(data, 'productQuantity');
  if (!Number.isSafeInteger(quantity) || quantity < 1 || unitPrice < 0) {
    throw new Error('Product quantity and unit price are invalid in feature test data.');
  }

  await page.goto('/products');
  await page.getByRole('link', { name: `View ${productName}` }).click();
  await expect(page.getByRole('main')).toContainText(`$${unitPrice}`);
  for (let count = 1; count < quantity; count += 1) {
    await page.getByRole('button', { name: 'Increase quantity' }).click();
  }
  await page.getByRole('button', { name: /^Add to bag ·/ }).click();
  await page.getByRole('link', { name: /^Shopping bag,/ }).click();
  await expect(page.getByRole('spinbutton', { name: `${productName} quantity` }))
    .toHaveValue(String(quantity));
}

async function saveAddress(page: Page, data: TestData, cityKey: string): Promise<void> {
  await page.getByRole('button', { name: '+ Use a new address', exact: true }).click();
  await page.getByRole('textbox', { name: 'Full name' }).fill(stringValue(data, 'fullName'));
  await page.getByRole('textbox', { name: 'Email address' }).fill(stringValue(data, 'email'));
  await page.getByRole('textbox', { name: 'Phone number' }).fill(stringValue(data, 'phone'));
  await page.getByRole('textbox', { name: 'Street address' }).fill(stringValue(data, 'streetAddress'));
  await page.getByRole('textbox', { name: 'City' }).fill(stringValue(data, cityKey));
  await page.getByRole('textbox', { name: 'State / province' }).fill(stringValue(data, 'state'));
  await page.getByRole('textbox', { name: 'Postal code' }).fill(stringValue(data, 'postalCode'));
  await page.getByRole('textbox', { name: 'Country' }).fill(stringValue(data, 'country'));
  await page.getByRole('button', { name: 'Save address for next time' }).click();
}

export type AddressFlowResult =
  | { mode: 'saved-addresses'; remainingAddress: Locator }
  | { mode: 'inline-delivery-form'; fields: Record<string, Locator> };

export async function performRecordedActions(page: Page, data: TestData): Promise<AddressFlowResult> {
  await ensureShoppingBag(page, data);
  await page.goto('/checkout');
  const passwordField = page.getByRole('textbox', { name: 'Password' });
  const checkoutHeading = page.getByRole('heading', { name: /^(Where should we send it\?|Let's get it to you\.)$/ }).first();
  await expect(passwordField.or(checkoutHeading).first()).toBeVisible();
  if (await passwordField.isVisible()) {
    await page.getByRole('textbox', { name: 'Email address' }).fill(stringValue(data, 'email'));
    await passwordField.fill(stringValue(data, 'accountPassword'));
    await page.getByRole('button', { name: 'Sign in →' }).click();
    const signInError = page.getByRole('alert').filter({ hasText: /invalid|incorrect|failed|unable|try again/i });
    await expect(checkoutHeading.or(signInError).first()).toBeVisible();
    await expect(checkoutHeading).toBeVisible();
  }

  const inlineFields = {
    fullName: page.getByRole('textbox', { name: 'Full name', exact: true }),
    email: page.getByRole('textbox', { name: 'Email address', exact: true }),
    phone: page.getByRole('textbox', { name: 'Phone number', exact: true }),
    streetAddress: page.getByRole('textbox', { name: 'Street address', exact: true }),
    city: page.getByRole('textbox', { name: 'City', exact: true }),
    state: page.getByRole('textbox', { name: 'State / province', exact: true }),
    postalCode: page.getByRole('textbox', { name: 'Postal code', exact: true }),
    country: page.getByRole('textbox', { name: 'Country', exact: true }),
  };

  if (await inlineFields.fullName.count() > 0) {
    await inlineFields.fullName.fill(stringValue(data, 'fullName'));
    await inlineFields.email.fill(stringValue(data, 'email'));
    await inlineFields.phone.fill(stringValue(data, 'phone'));
    await inlineFields.streetAddress.fill(stringValue(data, 'streetAddress'));
    await inlineFields.city.fill(stringValue(data, 'remainingAddressCity'));
    await inlineFields.state.fill(stringValue(data, 'state'));
    await inlineFields.postalCode.fill(stringValue(data, 'postalCode'));
    await inlineFields.country.fill(stringValue(data, 'country'));
    await expect(page.getByRole('button', { name: /^Place order(?: ·|$)/ })).toBeVisible();
    return { mode: 'inline-delivery-form', fields: inlineFields };
  }

  await expect(page.getByRole('heading', { name: 'Where should we send it?' })).toBeVisible();

  const addresses = page.getByRole('article');
  const initialCount = await addresses.count();
  if (initialCount > 1) {
    throw new Error(`Expected zero or one saved address before the flow, found ${initialCount}.`);
  }

  const addressesToCreate = initialCount === 1 ? 1 : 2;
  await saveAddress(page, data, 'firstNewAddressCity');
  if (addressesToCreate === 2) {
    await saveAddress(page, data, 'remainingAddressCity');
  }
  await expect(addresses).toHaveCount(initialCount + addressesToCreate);

  const firstAddress = addresses.first();
  await firstAddress.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(addresses).toHaveCount(initialCount + addressesToCreate - 1);

  const remainingAddress = addresses.first();
  const remainingCity = stringValue(data, 'remainingAddressCity');
  await expect(remainingAddress).toContainText(stringValue(data, 'streetAddress'));
  await expect(remainingAddress).toContainText(remainingCity);

  const selectedAddress = remainingAddress.getByRole('button', { name: 'Selected', exact: true });
  const useAddress = remainingAddress.getByRole('button', { name: 'Use this address', exact: true });
  if (await selectedAddress.count() === 0 && await useAddress.isEnabled()) {
    await useAddress.click();
  }
  await expect(selectedAddress).toBeVisible();
  await expect(page.getByRole('button', { name: /^Place order ·/ })).toBeVisible();
  return { mode: 'saved-addresses', remainingAddress };
}
