import { test } from '@playwright/test';
import { loadFeatureData } from '../../src/data.ts';
import { performRecordedActions } from './actions.ts';

test('registers with OTP and logs in again using the same mailbox', async ({ page }) => {
  test.setTimeout(660_000);
  const data = await loadFeatureData(import.meta.url);
  await performRecordedActions(page, data);
});
