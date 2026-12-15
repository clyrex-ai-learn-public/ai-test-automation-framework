import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const environmentNamePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const configuredEnvironments = new Set(['dev', 'qa', 'prod']);

export type EnvironmentConfig = Record<string, unknown> & { baseURL: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateEnvironmentName(environment: string): string {
  if (environment !== 'base' && !environmentNamePattern.test(environment)) {
    throw new Error('Environment must be "base" or a lowercase kebab-case name.');
  }
  return environment;
}

function readJsonObject(path: string, description: string): Record<string, unknown> {
  let contents: string;
  try {
    contents = readFileSync(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw new Error(`Missing ${description}: ${path}`);
    }
    throw error;
  }

  let value: unknown;
  try {
    value = JSON.parse(contents);
  } catch {
    throw new Error(`${description} must contain valid JSON: ${path}`);
  }
  if (!isObject(value)) {
    throw new Error(`${description} must contain a JSON object: ${path}`);
  }
  return value;
}

function configuredDefaultEnvironment(): string {
  const path = resolve(process.cwd(), 'config', 'config.json');
  const config = readJsonObject(path, 'environment defaults file');
  const environment = config.defaultEnvironment;
  if (typeof environment !== 'string' || !environmentNamePattern.test(environment)) {
    throw new Error(`config/config.json must define a lowercase kebab-case defaultEnvironment.`);
  }
  return environment;
}

export function getDefaultEnvironment(): string {
  return configuredDefaultEnvironment();
}

export function getSelectedEnvironment(): string {
  return validateEnvironmentName(process.env.TEST_ENV || configuredDefaultEnvironment());
}

function validateBaseURL(value: unknown, source: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${source} must define baseURL as a string.`);
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${source} must define a valid HTTP or HTTPS baseURL.`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${source} must define a valid HTTP or HTTPS baseURL.`);
  }
  return value;
}

function readEnvironmentConfig(environment: string): EnvironmentConfig {
  const path = resolve(process.cwd(), 'config', `${environment}.json`);
  const values = readJsonObject(path, `environment configuration for '${environment}'`);
  return { ...values, baseURL: validateBaseURL(values.baseURL, `config/${environment}.json`) };
}

export function getEnvironmentConfig(environment = getSelectedEnvironment()): EnvironmentConfig {
  const selected = validateEnvironmentName(environment);
  const defaultEnvironment = configuredDefaultEnvironment();
  const configuredEnvironment = selected === 'base' ? defaultEnvironment : selected;
  const configPath = resolve(process.cwd(), 'config', `${configuredEnvironment}.json`);

  if (!existsSync(configPath) && !configuredEnvironments.has(configuredEnvironment)) {
    return readEnvironmentConfig(defaultEnvironment);
  }
  return readEnvironmentConfig(configuredEnvironment);
}

export function getAppBaseURL(environment?: string): string {
  const override = process.env.APP_BASE_URL;
  if (override !== undefined) {
    return validateBaseURL(override, 'APP_BASE_URL');
  }
  return getEnvironmentConfig(environment).baseURL;
}
