import { expect, test } from '@playwright/test';
import { loadFeatureData } from '../../src/data.ts';
import { performRecordedActions } from './actions.ts';

function stringValue(data: Awaited<ReturnType<typeof loadFeatureData>>, key: string): string {
  const value = data[key];
  if (typeof value !== 'string') {
    throw new Error(`Expected '${key}' to be a string in feature test data.`);
  }
  return value;
}

test('prepares the checkout address using the address controls available in the site', async ({ page }) => {
  const data = await loadFeatureData(import.meta.url);
  const result = await test.step('Manage saved addresses or fill the checkout delivery form', () =>
    performRecordedActions(page, data));

  if (result.mode === 'saved-addresses') {
    await expect(result.remainingAddress.getByRole('button', { name: 'Selected', exact: true })).toBeVisible();
  } else {
    await expect(result.fields.fullName).toHaveValue(stringValue(data, 'fullName'));
    await expect(result.fields.email).toHaveValue(stringValue(data, 'email'));
    await expect(result.fields.phone).toHaveValue(stringValue(data, 'phone'));
    await expect(result.fields.streetAddress).toHaveValue(stringValue(data, 'streetAddress'));
    await expect(result.fields.city).toHaveValue(stringValue(data, 'remainingAddressCity'));
    await expect(result.fields.state).toHaveValue(stringValue(data, 'state'));
    await expect(result.fields.postalCode).toHaveValue(stringValue(data, 'postalCode'));
    await expect(result.fields.country).toHaveValue(stringValue(data, 'country'));
  }

  const storageStatePath = process.env.PW_PIPELINE_STORAGE_STATE;
  if (storageStatePath) {
    await page.context().storageState({ path: storageStatePath, indexedDB: true });
  }
});
