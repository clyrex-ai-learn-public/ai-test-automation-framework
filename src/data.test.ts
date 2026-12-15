import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, test } from 'node:test';
import { loadFeatureData } from './data.ts';

const originalEnvironment = process.env.TEST_ENV;
afterEach(() => {
  if (originalEnvironment === undefined) delete process.env.TEST_ENV;
  else process.env.TEST_ENV = originalEnvironment;
});

async function makeFeature(base: object, overlays: Record<string, object> = {}): Promise<string> {
  const featureDirectory = await mkdtemp(join(tmpdir(), 'playwright-feature-data-'));
  const dataDirectory = join(featureDirectory, 'data');
  await mkdir(dataDirectory);
  await writeFile(join(dataDirectory, 'base.json'), JSON.stringify(base));
  await Promise.all(Object.entries(overlays).map(([environment, overlay]) =>
    writeFile(join(dataDirectory, `${environment}.json`), JSON.stringify(overlay))));
  return pathToFileURL(join(featureDirectory, 'spec.spec.ts')).href;
}

test('loads base data and recursively applies only environment overrides', async (context) => {
  const specUrl = await makeFeature(
    { account: { user: 'recorded-user', password: 'recorded-password' }, remember: true },
    { staging: { account: { password: 'staging-password' } } },
  );
  const directory = new URL('.', specUrl);
  context.after(() => rm(directory, { recursive: true, force: true }));
  process.env.TEST_ENV = 'staging';

  assert.deepEqual(await loadFeatureData(specUrl), {
    account: { user: 'recorded-user', password: 'staging-password' },
    remember: true,
  });
});

test('uses base data when the selected environment file is absent', async (context) => {
  const specUrl = await makeFeature({ query: 'recorded query' });
  const directory = new URL('.', specUrl);
  context.after(() => rm(directory, { recursive: true, force: true }));
  process.env.TEST_ENV = 'staging';

  assert.deepEqual(await loadFeatureData(specUrl), { query: 'recorded query' });
});

test('applies Dev, QA, and Prod overlays independently', async (context) => {
  const specUrl = await makeFeature(
    { account: { email: 'base@example.com', region: 'base' }, quantity: 1 },
    {
      dev: { account: { region: 'dev' } },
      qa: { quantity: 2 },
      prod: { account: { email: 'prod@example.com' } },
    },
  );
  const directory = new URL('.', specUrl);
  context.after(() => rm(directory, { recursive: true, force: true }));

  for (const [environment, expected] of [
    ['dev', { account: { email: 'base@example.com', region: 'dev' }, quantity: 1 }],
    ['qa', { account: { email: 'base@example.com', region: 'base' }, quantity: 2 }],
    ['prod', { account: { email: 'prod@example.com', region: 'base' }, quantity: 1 }],
  ] as const) {
    process.env.TEST_ENV = environment;
    assert.deepEqual(await loadFeatureData(specUrl), expected);
  }
});

test('rejects environment names that could escape the feature data folder', async (context) => {
  const specUrl = await makeFeature({ query: 'recorded query' });
  const directory = new URL('.', specUrl);
  context.after(() => rm(directory, { recursive: true, force: true }));
  process.env.TEST_ENV = '../outside';

  await assert.rejects(loadFeatureData(specUrl), /lowercase kebab-case/);
});
