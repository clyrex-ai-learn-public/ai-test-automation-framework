import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { getAppBaseURL, getDefaultEnvironment, getEnvironmentConfig, getSelectedEnvironment } from './environment.ts';

const originalTestEnvironment = process.env.TEST_ENV;
const originalBaseURL = process.env.APP_BASE_URL;

afterEach(() => {
  if (originalTestEnvironment === undefined) delete process.env.TEST_ENV;
  else process.env.TEST_ENV = originalTestEnvironment;
  if (originalBaseURL === undefined) delete process.env.APP_BASE_URL;
  else process.env.APP_BASE_URL = originalBaseURL;
});

test('loads the configured default environment and its URL', () => {
  delete process.env.TEST_ENV;
  delete process.env.APP_BASE_URL;

  assert.equal(getDefaultEnvironment(), 'dev');
  assert.equal(getSelectedEnvironment(), 'dev');
  assert.equal(getAppBaseURL(), 'http://localhost:3000');
});

test('uses the selected environment URL and supports the base-data alias', () => {
  delete process.env.APP_BASE_URL;
  process.env.TEST_ENV = 'qa';
  assert.equal(getEnvironmentConfig().baseURL, 'http://localhost:3000/');

  process.env.TEST_ENV = 'base';
  assert.equal(getSelectedEnvironment(), 'base');
  assert.equal(getAppBaseURL(), 'http://localhost:3000');
});

test('lets APP_BASE_URL override the configured environment URL', () => {
  process.env.TEST_ENV = 'prod';
  process.env.APP_BASE_URL = 'https://shop.example.test/';
  assert.equal(getAppBaseURL(), 'https://shop.example.test/');
});

test('rejects invalid application URL overrides', () => {
  process.env.APP_BASE_URL = 'file:///tmp/not-a-web-site';
  assert.throws(() => getAppBaseURL(), /valid HTTP or HTTPS baseURL/);
});
