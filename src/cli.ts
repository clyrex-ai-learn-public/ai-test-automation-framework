
import 'dotenv/config';
import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import type { TestData, TestDataValue } from './data.ts';
import { getAppBaseURL, getSelectedEnvironment, validateEnvironmentName } from './environment.ts';
import type { FeatureReport } from './feature-reporter.ts';
import { renderPipelineReport } from './pipeline-report.ts';

const root = process.cwd();
const featuresDirectory = resolve(root, 'features');
const require = createRequire(import.meta.url);
const playwrightCli = resolve(dirname(require.resolve('playwright')), 'cli.js');
const featurePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const pipelineNamePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*-pipeline$/;

type CapturedValue = { method: string; value: string };
type GeneratedFiles = { spec: string; actions: string; baseData: TestData };

function usage(): never {
  throw new Error(
    'Usage: npm run record -- <feature-name> | npm run generate -- <feature-name> | npm test [-- <feature-name>[/<spec-name>.spec.ts]] | npm run run:feature -- <feature-name> [environment] | npm run pipeline -- <pipeline-name> [environment]',
  );
}

type PipelineConfig = { name: string; environment?: string; features: string[] };

function parsePipelineConfig(value: unknown, source: string): PipelineConfig {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${source} must contain a JSON object.`);
  }
  const config = value as Record<string, unknown>;
  const name = config.name;
  if (typeof name !== 'string' || !pipelineNamePattern.test(name)) {
    throw new Error(`${source} must declare a name using lowercase kebab-case and ending with '-pipeline'.`);
  }
  if (config.environment !== undefined && typeof config.environment !== 'string') {
    throw new Error(`${source} environment must be a string when provided.`);
  }
  const environment = config.environment === undefined ? undefined : validateEnvironmentName(config.environment);
  if (!Array.isArray(config.features) || config.features.length === 0 || config.features.some((feature) => typeof feature !== 'string')) {
    throw new Error(`${source} features must be a non-empty array of feature names.`);
  }
  const features = config.features as string[];
  if (features.some((feature) => !featurePattern.test(feature))) {
    throw new Error(`Every feature in ${source} must use a lowercase kebab-case feature name.`);
  }
  if (new Set(features).size !== features.length) {
    throw new Error(`${source} must not list a feature more than once.`);
  }
  return { name, environment, features };
}

function validateFeatureName(name: string | undefined): string {
  if (!name || !featurePattern.test(name)) {
    throw new Error('Feature name must be lowercase kebab-case (for example, account-settings).');
  }
  return name;
}

function runProcess(
  command: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv; stdio?: 'inherit' | 'pipe' },
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? root,
      env: options.env ?? process.env,
      shell: false,
      stdio: options.stdio === 'inherit' ? 'inherit' : ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => { stdout += chunk; });
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code) => resolvePromise({ code: code ?? 1, stdout, stderr }));
    if (options.stdio !== 'inherit') {
      child.stdin?.end();
    }
  });
}

async function recordFeature(name: string): Promise<void> {
  const featureDirectory = resolve(featuresDirectory, validateFeatureName(name));
  try {
    await access(featureDirectory, constants.F_OK);
    throw new Error(`Feature folder already exists: ${featureDirectory}. Choose a new feature name.`);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      throw error;
    }
  }

  const recordingPath = resolve(featureDirectory, 'recording.ts');
  const baseURL = getAppBaseURL();
  await mkdir(featureDirectory, { recursive: true });
  await writeFile(resolve(featureDirectory, 'feature.json'), `${JSON.stringify({ name, baseURL, recording: 'recording.ts' }, null, 2)}\n`);
  console.log(`Recording '${name}' at ${baseURL}. Close the Playwright codegen browser to finish.`);
  const result = await runProcess(process.execPath, [playwrightCli, 'codegen', '--target=playwright-test', `--output=${recordingPath}`, baseURL], { stdio: 'inherit' });
  if (result.code !== 0) {
    throw new Error(`Playwright codegen exited with status ${result.code}.`);
  }
  console.log(`Recording saved to ${recordingPath}`);
}

function getCapturedValues(recording: string): CapturedValue[] {
  const source = ts.createSourceFile('recording.ts', recording, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const diagnostics = ts.transpileModule(recording, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.Latest },
  }).diagnostics ?? [];
  if (diagnostics.some((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)) {
    throw new Error('The recording is not valid TypeScript; fix it before generating a test.');
  }
  const captured: CapturedValue[] = [];
  const inputMethods = new Set(['fill', 'type', 'pressSequentially', 'selectOption']);

  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      if (inputMethods.has(method)) {
        const argument = node.arguments[0];
        if (argument && ts.isStringLiteralLike(argument)) {
          captured.push({ method, value: argument.text });
        } else if (method === 'selectOption' && argument && ts.isArrayLiteralExpression(argument)) {
          for (const element of argument.elements) {
            if (ts.isStringLiteralLike(element)) {
              captured.push({ method, value: element.text });
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return captured;
}

function containsValue(data: TestDataValue, expected: string): boolean {
  if (data === expected) return true;
  if (Array.isArray(data)) return data.some((value) => containsValue(value, expected));
  if (typeof data === 'object' && data !== null) {
    return Object.values(data).some((value) => containsValue(value, expected));
  }
  return false;
}

function isTestData(value: unknown): value is TestData {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((entry) => {
    if (entry === null || typeof entry === 'string' || typeof entry === 'boolean') return true;
    if (typeof entry === 'number') return Number.isFinite(entry);
    if (Array.isArray(entry)) return entry.every(isTestDataValue);
    if (typeof entry === 'object') return isTestData(entry);
    return false;
  });
}

function isTestDataValue(value: unknown): value is TestDataValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isTestDataValue);
  if (typeof value === 'object') return isTestData(value);
  return false;
}

function isGeneratedFiles(value: unknown): value is GeneratedFiles {
  return typeof value === 'object' && value !== null &&
    typeof (value as Record<string, unknown>).spec === 'string' &&
    typeof (value as Record<string, unknown>).actions === 'string' &&
    isTestData((value as Record<string, unknown>).baseData);
}

async function generateFeature(name: string): Promise<void> {
  const featureDirectory = resolve(featuresDirectory, validateFeatureName(name));
  const recordingPath = resolve(featureDirectory, 'recording.ts');
  const recording = await readFile(recordingPath, 'utf8');
  const capturedValues = getCapturedValues(recording);
  const agentCommand = process.env.AI_AGENT_COMMAND;
  if (!agentCommand) {
    throw new Error('Set AI_AGENT_COMMAND to your local agent executable before generating a flow.');
  }

  let agentArgs: string[] = [];
  if (process.env.AI_AGENT_ARGS) {
    const parsedArgs: unknown = JSON.parse(process.env.AI_AGENT_ARGS);
    if (!Array.isArray(parsedArgs) || parsedArgs.some((arg) => typeof arg !== 'string')) {
      throw new Error('AI_AGENT_ARGS must be a JSON array of strings.');
    }
    agentArgs = parsedArgs;
  }

  const request = {
    prompt: [
      `Convert the recording into a Playwright Test for feature '${name}'.`,
      'Return only JSON with string fields spec and actions and object field baseData.',
      'spec must be a standalone @playwright/test spec named spec.spec.ts, import loadFeatureData from ../../src/data.ts, load data with loadFeatureData(import.meta.url), import performRecordedActions from ./actions.ts, and call it with page and data. Use meaningful expect assertions and relative URLs.',
      'actions must be TypeScript in actions.ts, export async function performRecordedActions(page, data), use Playwright Page and TestData types, and refer to entered values through data rather than literals.',
      'baseData must be a JSON object with semantic keys for every recorded input value. Preserve every value exactly, including empty strings and strings that look numeric.',
      'Prefer accessible locators, avoid fixed sleeps, and do not include Markdown fences or prose.',
    ].join('\n'),
    feature: { name, baseURL: getAppBaseURL() },
    recording,
    recordedValues: capturedValues,
  };

  console.log(`Generating '${name}' with the configured local agent...`);
  const usesWindowsCommandShim = process.platform === 'win32' && /\.(cmd|bat)$/i.test(agentCommand);
  const child = spawn(usesWindowsCommandShim ? `"${agentCommand}"` : agentCommand,
    usesWindowsCommandShim ? agentArgs.map((arg) => `"${arg.replace(/"/g, '""')}"`) : agentArgs, {
    cwd: root,
    env: process.env,
    shell: usesWindowsCommandShim,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  let output = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    output += chunk;
    if (output.length > 10_000_000) child.kill();
  });
  const timer = setTimeout(() => child.kill(), 5 * 60 * 1000);
  const exitCode = await new Promise<number>((resolvePromise, reject) => {
    child.once('error', reject);
    child.once('close', (code) => resolvePromise(code ?? 1));
    child.stdin.end(JSON.stringify(request));
  }).finally(() => clearTimeout(timer));
  if (exitCode !== 0) {
    throw new Error(`AI agent exited with status ${exitCode}; see its standard error for details.`);
  }

  let generated: unknown;
  try {
    generated = JSON.parse(output);
  } catch {
    throw new Error('AI agent must write only a JSON object to standard output; see AGENTS.md for the output contract.');
  }
  if (!isGeneratedFiles(generated)) {
    throw new Error('AI agent output must contain string fields spec and actions and an object field baseData.');
  }
  const result = generated;
  if (!result.spec.trim() || !result.actions.trim()) {
    throw new Error('AI agent output must not contain empty spec or actions files.');
  }
  for (const { value } of capturedValues) {
    if (!containsValue(result.baseData, value)) {
      throw new Error(`Generated baseData omitted a recorded value (${JSON.stringify(value)}). Regenerate with a compliant agent.`);
    }
  }

  const dataDirectory = resolve(featureDirectory, 'data');
  const baseDataPath = resolve(dataDirectory, 'base.json');
  await mkdir(dataDirectory, { recursive: true });
  try {
    const existing: unknown = JSON.parse(await readFile(baseDataPath, 'utf8'));
    if (!isTestData(existing)) {
      throw new Error(`Existing base test data must be a JSON object: ${baseDataPath}`);
    }
    for (const { value } of capturedValues) {
      if (!containsValue(existing, value)) {
        throw new Error(`Existing ${baseDataPath} does not contain a recorded value (${JSON.stringify(value)}); it was preserved. Update it manually before regenerating.`);
      }
    }
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      await writeFile(baseDataPath, `${JSON.stringify(result.baseData, null, 2)}\n`);
    } else {
      throw error;
    }
  }

  await writeFile(resolve(featureDirectory, 'spec.spec.ts'), result.spec.endsWith('\n') ? result.spec : `${result.spec}\n`);
  await writeFile(resolve(featureDirectory, 'actions.ts'), result.actions.endsWith('\n') ? result.actions : `${result.actions}\n`);
  console.log(`Generated ${resolve(featureDirectory, 'spec.spec.ts')} and actions.ts; base data is ${baseDataPath}`);
}

async function runTests(target?: string, environment?: string): Promise<void> {
  const [requestedFeature, requestedSpec, ...extra] = target?.replace(/\\/g, '/').split('/') ?? [];
  if (extra.length > 0 || (requestedSpec && !/^[a-z0-9][a-z0-9._-]*\.spec\.ts$/.test(requestedSpec))) {
    throw new Error('Test target must be <feature-name> or <feature-name>/<spec-name>.spec.ts.');
  }
  const selectedFeature = requestedFeature ? validateFeatureName(requestedFeature) : undefined;
  const names = selectedFeature
    ? [selectedFeature]
    : (await readdir(featuresDirectory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    }))
      .filter((entry) => entry.isDirectory() && featurePattern.test(entry.name))
      .map((entry) => entry.name);

  if (names.length === 0) {
    console.log('No generated Playwright specs found. Record a flow with: npm run record -- <feature-name>');
    return;
  }

  let foundSpecs = false;
  let failed = false;
  for (const feature of names) {
    const featureDirectory = resolve(featuresDirectory, feature);
    const files = await readdir(featureDirectory).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const specFiles = requestedSpec
      ? files.filter((file) => file === requestedSpec)
      : files.filter((file) => file.endsWith('.spec.ts'));
    if (specFiles.length === 0) {
      if (selectedFeature) console.log(`No generated Playwright spec found for '${feature}'. Generate it with: npm run generate -- ${feature}`);
      continue;
    }
    foundSpecs = true;
    const specPath = (requestedSpec ? relative(root, resolve(featureDirectory, requestedSpec)) : relative(root, featureDirectory))
      .split(/[/\\]/)
      .join('/');
    const result = await runProcess(process.execPath, [playwrightCli, 'test', specPath, '--config=playwright.config.ts'], {
      env: {
        ...process.env,
        ...(environment ? { TEST_ENV: environment } : {}),
        PW_FEATURE_NAME: feature,
      },
      stdio: 'inherit',
    });
    if (result.code !== 0) failed = true;
  }

  if (!foundSpecs) {
    if (!selectedFeature) console.log('No generated Playwright specs found. Record a flow with: npm run record -- <feature-name>');
    return;
  }
  if (failed) process.exitCode = 1;
}

async function runFeature(feature: string | undefined, environment: string | undefined): Promise<void> {
  const selectedFeature = validateFeatureName(feature);
  const selectedEnvironment = environment === undefined ? getSelectedEnvironment() : validateEnvironmentName(environment);
  const featureDirectory = resolve(featuresDirectory, selectedFeature);
  let files: string[];
  try {
    files = await readdir(featureDirectory);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw new Error(`Feature folder does not exist: features/${selectedFeature}`);
    }
    throw error;
  }
  if (!files.some((file) => file.endsWith('.spec.ts'))) {
    throw new Error(`No Playwright specs found for feature '${selectedFeature}'. Generate a spec before running it.`);
  }

  console.log(`Running feature '${selectedFeature}' in the '${selectedEnvironment}' environment...`);
  await runTests(selectedFeature, selectedEnvironment);
}

async function runPipeline(pipelineArgument?: string, environmentArgument?: string): Promise<void> {
  if (!pipelineArgument || !pipelineNamePattern.test(pipelineArgument)) {
    throw new Error('Pipeline name is required and must use lowercase kebab-case ending with "-pipeline".');
  }
  const selectedPipelineName = pipelineArgument;
  const configPath = resolve(root, `${selectedPipelineName}.json`);
  const configSource = `${selectedPipelineName}.json`;
  let contents: string;
  try {
    contents = await readFile(configPath, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw new Error(`Missing pipeline configuration file '${configSource}' in the project root.`);
    }
    throw error;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(contents);
  } catch {
    throw new Error(`${configSource} contains invalid JSON.`);
  }
  const config = parsePipelineConfig(parsed, configSource);
  if (config.name !== selectedPipelineName) {
    throw new Error(`${configSource} must declare name '${selectedPipelineName}'.`);
  }

  // Priority: CLI argument > pipeline config > TEST_ENV > configured default.
  const selectedEnvironment = environmentArgument !== undefined
    ? validateEnvironmentName(environmentArgument)
    : config.environment ?? getSelectedEnvironment();

  const featureSpecs: Array<{ feature: string; paths: string[] }> = [];
  for (const feature of config.features) {
    const featureDirectory = resolve(featuresDirectory, feature);
    let files: string[];
    try {
      files = await readdir(featureDirectory);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        throw new Error(`Pipeline feature folder does not exist: features/${feature}`);
      }
      throw error;
    }
    const specs = files.filter((file) => file.endsWith('.spec.ts')).sort();
    if (specs.length === 0) {
      throw new Error(`No Playwright specs found for pipeline feature '${feature}'. Generate a spec before running the pipeline.`);
    }
    featureSpecs.push({ feature, paths: specs.map((spec) => `features/${feature}/${spec}`) });
  }

  console.log(`Running pipeline '${config.name ?? 'default'}' with ${config.features.length} feature(s) serially in the '${selectedEnvironment}' environment...`);

  const addToCartIndex = config.features.indexOf('add-to-cart-flow');
  const checkoutIndex = config.features.indexOf('checkout-flow');
  const shareCart = addToCartIndex !== -1 && checkoutIndex > addToCartIndex;

  const pipelineDirectory = await mkdtemp(join(tmpdir(), 'playwright-pipeline-'));

  // NEW: Store feature JSON reports permanently inside reports/<pipeline-name>/.
  const pipelineReportDirectory = resolve(root, 'reports', config.name);

  // Clear only this pipeline's previous feature reports before starting.
  await rm(pipelineReportDirectory, { recursive: true, force: true });
  await mkdir(pipelineReportDirectory, { recursive: true });

  try {
    const storageStatePath = shareCart
      ? join(pipelineDirectory, 'storage-state.json')
      : undefined;

    if (storageStatePath) {
      await writeFile(storageStatePath, JSON.stringify({ cookies: [], origins: [] }), 'utf8');
    }

    const startedAt = new Date();
    const runErrors: string[] = [];
    let pipelineFailed = false;

    for (const { feature, paths } of featureSpecs) {
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        TEST_ENV: selectedEnvironment,
        PW_FEATURE_NAME: feature,
        PW_PIPELINE_FEATURES: config.features.join(','),
        PW_PIPELINE_ACTIVE_FEATURE: feature,

        // NEW: Feature reporter writes JSON files here.
        PW_PIPELINE_REPORT_DIRECTORY: pipelineReportDirectory,
      };

      delete env.PW_PIPELINE_STORAGE_STATE;
      if (storageStatePath) env.PW_PIPELINE_STORAGE_STATE = storageStatePath;

      try {
        const result = await runProcess(process.execPath, [playwrightCli, 'test', ...paths, '--config=playwright.config.ts', '--workers=1', '--retries=1'], {
          env,
          stdio: 'inherit',
        });
        if (result.code !== 0) pipelineFailed = true;
      } catch (error) {
        pipelineFailed = true;
        runErrors.push(`Could not run feature '${feature}': ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    const features: FeatureReport[] = [];

    for (const { feature } of featureSpecs) {
      const reportPath = join(pipelineReportDirectory, `${feature}.json`);

      try {
        features.push(JSON.parse(await readFile(reportPath, 'utf8')) as FeatureReport);
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;

        pipelineFailed = true;
        runErrors.push(`Feature '${feature}' did not produce a report.`);

        features.push({
          featureName: feature,
          status: 'Failed',
          environment: selectedEnvironment,
          baseURL: getAppBaseURL(selectedEnvironment),
          startedAt: startedAt.toISOString(),
          generatedAt: new Date().toISOString(),
          durationMs: 0,
          tests: [],
          runErrors: [`Feature '${feature}' did not produce a report.`],
        });
      }
    }

    const generatedAt = new Date();
    const reportName = config.name;
    const reportPath = resolve(root, 'reports', `${reportName}-report.html`);

    await mkdir(dirname(reportPath), { recursive: true });

    const report = renderPipelineReport({
      pipelineName: reportName,
      status: pipelineFailed || features.some((feature) => feature.status === 'Failed') || runErrors.length > 0
        ? 'Failed'
        : 'Passed',
      environment: selectedEnvironment,
      baseURL: getAppBaseURL(selectedEnvironment),
      startedAt: startedAt.toISOString(),
      generatedAt: generatedAt.toISOString(),
      durationMs: generatedAt.getTime() - startedAt.getTime(),
      features,
      runErrors,
    });

    await writeFile(reportPath, report, 'utf8');

    console.log(`Pipeline HTML report saved to ${reportPath}`);
    console.log(`Feature JSON reports saved to ${pipelineReportDirectory}`);

    if (pipelineFailed || features.some((feature) => feature.status === 'Failed') || runErrors.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    // Keep temporary storage-state cleanup unchanged.
    await rm(pipelineDirectory, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const [command, name, ...extra] = process.argv.slice(2);
  switch (command) {
    case 'record':
      if (extra.length > 0) usage();
      await recordFeature(validateFeatureName(name));
      break;
    case 'generate':
      if (extra.length > 0) usage();
      await generateFeature(validateFeatureName(name));
      break;
    case 'test':
      if (extra.length > 0) usage();
      await runTests(name);
      break;
    case 'run:feature':
      if (extra.length > 1) usage();
      await runFeature(name, extra[0]);
      break;
    case 'pipeline':
      if (extra.length > 1) usage();
      await runPipeline(name, extra[0]);
      break;
    default:
      usage();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
