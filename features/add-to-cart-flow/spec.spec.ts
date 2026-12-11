import { expect, test } from '@playwright/test';
import { performRecordedActions } from './actions.ts';
import { loadFeatureData } from '../../src/data.ts';

test('adds the Coastline Canvas Tote to the shopping bag', async ({ page }) => {
  const data = await loadFeatureData(import.meta.url);
  await performRecordedActions(page, data);

  await expect(page.getByRole('heading', { name: 'Your bag.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Coastline Canvas Tote', exact: true })).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: 'Coastline Canvas Tote quantity' })).toHaveValue('1');
});
