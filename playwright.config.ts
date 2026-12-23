import 'dotenv/config';
import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';
import { getAppBaseURL } from './src/environment.ts';

const featureName = process.env.PW_FEATURE_NAME;

export default defineConfig({
  reporter: [['./src/feature-reporter.ts']],
  testDir: './features',
  testMatch: '**/*.spec.ts',
  outputDir: featureName
    ? resolve('features', featureName, 'artifacts', 'test-results')
    : resolve('artifacts', 'test-results'),
  use: {
    baseURL: getAppBaseURL(),
    ...(process.env.PW_PIPELINE_STORAGE_STATE
      ? { storageState: process.env.PW_PIPELINE_STORAGE_STATE }
      : {}),
    headless: process.env.PW_HEADLESS !== 'false',
    trace: 'retain-on-failure',
    screenshot: 'on',
  },
});
