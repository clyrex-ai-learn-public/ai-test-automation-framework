import { expect, test } from '@playwright/test';
import { loadFeatureData } from '../../src/data.ts';
import { performRecordedActions } from './actions.ts';

test('removes the first saved address and selects the remaining address for checkout', async ({ page }) => {
  const data = await loadFeatureData(import.meta.url);
  const remainingAddress = await test.step('Manage saved addresses and select the remaining address', () =>
    performRecordedActions(page, data));

  await expect(remainingAddress.getByRole('button', { name: 'Selected', exact: true })).toBeVisible();
  const storageStatePath = process.env.PW_PIPELINE_STORAGE_STATE;
  if (storageStatePath) {
    await page.context().storageState({ path: storageStatePath, indexedDB: true });
  }
});
