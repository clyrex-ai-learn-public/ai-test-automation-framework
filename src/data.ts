import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSelectedEnvironment } from './environment.ts';

export type TestDataValue =
  | string
  | number
  | boolean
  | null
  | TestDataValue[]
  | { [key: string]: TestDataValue };

export type TestData = Record<string, TestDataValue>;

function isDataValue(value: unknown): value is TestDataValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isDataValue);
  if (typeof value === 'object') return Object.values(value).every(isDataValue);
  return false;
}

function isTestData(value: unknown): value is TestData {
  return typeof value === 'object' && value !== null && !Array.isArray(value) &&
    Object.values(value).every(isDataValue);
}

async function readDataFile(path: string): Promise<TestData | undefined> {
  try {
    const contents = await readFile(path, 'utf8');
    const value: unknown = JSON.parse(contents);
    if (!isTestData(value)) {
      throw new Error(`Expected a JSON object in ${path}`);
    }
    return value;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

function mergeData(base: TestData, overrides: TestData): TestData {
  const merged: TestData = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    const current = merged[key];
    merged[key] = isDataObject(current) && isDataObject(value)
      ? mergeData(current, value)
      : value;
  }
  return merged;
}

function isDataObject(value: TestDataValue | undefined): value is TestData {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function loadFeatureData(specUrl: string): Promise<TestData> {
  const dataDirectory = join(dirname(fileURLToPath(specUrl)), 'data');
  const base = await readDataFile(join(dataDirectory, 'base.json'));
  if (!base) {
    throw new Error(`Missing base test data: ${join(dataDirectory, 'base.json')}`);
  }

  const environment = getSelectedEnvironment();
  if (environment === 'base') {
    return base;
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(environment)) {
    throw new Error('TEST_ENV must be a lowercase kebab-case environment name.');
  }

  const environmentData = await readDataFile(join(dataDirectory, `${environment}.json`));
  return environmentData ? mergeData(base, environmentData) : base;
}
