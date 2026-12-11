import { expect, test } from '@playwright/test';
import { performRecordedActions } from './actions.ts';
import { loadFeatureData } from '../../src/data.ts';

test('an empty shopping bag cannot proceed to checkout', async ({ page }) => {
  const data = await loadFeatureData(import.meta.url);
  const result = await test.step('Verify the empty-cart path', () =>
    performRecordedActions(page, data, 'empty-cart'));

  expect(result.scenario).toBe('empty-cart');
  await expect(page.getByText('Your bag is taking a little breather')).toBeVisible();
});

test('checks out the recorded products and lists the new order first', async ({ page }) => {
  const data = await loadFeatureData(import.meta.url);
  const result = await test.step('Complete checkout and open the orders list', () =>
    performRecordedActions(page, data, 'checkout'));

  if (result.scenario !== 'checkout') {
    throw new Error('The checkout actions did not return an order.');
  }

  const firstOrder = page.getByRole('main').getByRole('link').first();
  await expect(firstOrder).toHaveAttribute('href', `/orders/${result.orderId}`);
  await expect(firstOrder).toContainText(String(data.productName));
});
