import { test } from '@playwright/test';
import { loadFeatureData } from '../../src/data.ts';
import { performRecordedActions } from './actions.ts';

test(
  process.env.TEST_ENV === 'prod'
    ? 'signs in with the deployed production account'
    : 'registers with OTP and logs in again using the same mailbox',
  async ({ page }) => {
  test.setTimeout(660_000);
  const data = await loadFeatureData(import.meta.url);
  await performRecordedActions(page, data);
  },
);
