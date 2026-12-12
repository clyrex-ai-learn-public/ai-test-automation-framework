import { expect, test } from '@playwright/test';
import { performRecordedActions } from './actions.ts';
import { loadFeatureData } from '../../src/data.ts';

const pipelineFeatures = process.env.PW_PIPELINE_FEATURES?.split(',') ?? [];
const addToCartIndex = pipelineFeatures.indexOf('add-to-cart-flow');
const checkoutIndex = pipelineFeatures.indexOf('checkout-flow');
const usePipelineCart = Boolean(process.env.PW_PIPELINE_STORAGE_STATE) &&
  addToCartIndex !== -1 && checkoutIndex > addToCartIndex;

if (!usePipelineCart) {
  test('an empty shopping bag cannot proceed to checkout', async ({ page }) => {
    const data = await loadFeatureData(import.meta.url);
    const result = await test.step('Verify the empty-cart path', () =>
      performRecordedActions(page, data, 'empty-cart'));

    expect(result.scenario).toBe('empty-cart');
    await expect(page.getByText('Your bag is taking a little breather')).toBeVisible();
  });
}

const checkoutScenario = usePipelineCart ? 'pipeline-checkout' : 'checkout';
test(
  usePipelineCart
    ? 'checks out the cart carried forward from add-to-cart-flow'
    : 'checks out the recorded products and lists the new order first',
  async ({ page }) => {
    const data = await loadFeatureData(import.meta.url);
    const result = await test.step('Complete checkout and open the orders list', () =>
      performRecordedActions(page, data, checkoutScenario));

    if (result.scenario === 'empty-cart') {
      throw new Error('The checkout actions did not return an order.');
    }

    const firstOrder = page.getByRole('main').getByRole('link').first();
    await expect(firstOrder).toHaveAttribute('href', `/orders/${result.orderId}`);
    for (const item of result.items) {
      await expect(firstOrder).toContainText(item.productName);
    }
  },
);
