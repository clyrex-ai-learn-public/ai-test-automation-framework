import { expect, test } from '@playwright/test';
import { performRecordedActions } from './actions.ts';
import { loadFeatureData } from '../../src/data.ts';

test('adds the configured product to the shopping bag', async ({ page }) => {
  const data = await loadFeatureData(import.meta.url);
  await performRecordedActions(page, data);

  await expect(page.getByRole('heading', { name: 'Your bag.' })).toBeVisible();

  const storageStatePath = process.env.PW_PIPELINE_STORAGE_STATE;
  if (storageStatePath) {
    await page.context().storageState({ path: storageStatePath, indexedDB: true });
  }
});
