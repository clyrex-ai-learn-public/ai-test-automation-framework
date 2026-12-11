import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestError, TestResult, TestStep } from '@playwright/test/reporter';
import { renderPipelineReport } from './pipeline-report.ts';

export type ReportStatus = 'Passed' | 'Failed' | 'Skipped';

export type FeatureReport = {
  featureName: string;
  status: Exclude<ReportStatus, 'Skipped'>;
  environment: string;
  baseURL: string;
  startedAt: string;
  generatedAt: string;
  durationMs: number;
  tests: Array<{
    title: string;
    status: ReportStatus;
    durationMs: number;
    retryCount: number;
    failureDetails: string[];
    steps: Array<{ title: string; durationMs: number; status: 'Passed' | 'Failed'; error?: string }>;
    screenshots: Array<{ name: string; dataUrl?: string; error?: string }>;
  }>;
  runErrors: string[];
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      default: return '&#39;';
    }
  });
}

function formatDuration(durationMs: number): string {
  if (durationMs < 1000) return `${Math.round(durationMs)} ms`;
  const totalSeconds = Math.floor(durationMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes ? `${minutes}m ${seconds}s` : `${seconds}.${Math.floor((durationMs % 1000) / 100)}s`;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'long',
  }).format(new Date(value));
}

function renderTest(test: FeatureReport['tests'][number]): string {
  const statusClass = test.status.toLowerCase();
  const errors = test.failureDetails.length
    ? `<section class="failure-detail"><h4>Failure details</h4>${test.failureDetails.map((detail) => `<pre>${escapeHtml(detail)}</pre>`).join('')}</section>`
    : '';
  const steps = test.steps.length
    ? `<section class="steps"><h4>Execution steps</h4><ol>${test.steps.map((step) => `<li class="step ${step.status.toLowerCase()}"><span>${escapeHtml(step.title)}</span><time>${formatDuration(step.durationMs)}</time>${step.error ? `<pre>${escapeHtml(step.error)}</pre>` : ''}</li>`).join('')}</ol></section>`
    : '';
  const screenshots = test.screenshots.length
    ? `<section class="screenshots"><h4>Screenshots</h4><div class="screenshot-grid">${test.screenshots.map((screenshot) => screenshot.dataUrl
      ? `<figure><img src="${screenshot.dataUrl}" alt="${escapeHtml(screenshot.name)}"><figcaption>${escapeHtml(screenshot.name)}</figcaption></figure>`
      : `<p class="attachment-warning">${escapeHtml(screenshot.name)}: ${escapeHtml(screenshot.error ?? 'Screenshot unavailable.')}</p>`).join('')}</div></section>`
    : '<p class="muted">No screenshots were attached to this test.</p>';

  return `<article class="test-card ${statusClass}">
    <details ${test.status === 'Failed' ? 'open' : ''}>
      <summary><span class="status-pill ${statusClass}">${test.status}</span><span class="test-title">${escapeHtml(test.title)}</span><span class="test-duration">${formatDuration(test.durationMs)}</span>${test.retryCount ? `<span class="retry-count">${test.retryCount} retr${test.retryCount === 1 ? 'y' : 'ies'}</span>` : ''}</summary>
      <div class="test-content">${errors}${steps}${screenshots}</div>
    </details>
  </article>`;
}

export function renderFeatureReport(report: FeatureReport): string {
  const passed = report.tests.filter((test) => test.status === 'Passed').length;
  const failed = report.tests.filter((test) => test.status === 'Failed').length;
  const skipped = report.tests.filter((test) => test.status === 'Skipped').length;
  const statusClass = report.status.toLowerCase();
  const runErrors = report.runErrors.length
    ? `<section class="run-errors" role="alert"><h2>Run errors</h2>${report.runErrors.map((error) => `<pre>${escapeHtml(error)}</pre>`).join('')}</section>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${escapeHtml(report.featureName)} · Playwright execution report</title>
  <style>
    :root{font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;color:#17212b;background:#f3f6f8;font-synthesis:none;text-rendering:optimizeLegibility}
    *{box-sizing:border-box}body{margin:0;line-height:1.5}.page{max-width:1120px;margin:0 auto;padding:44px 24px 60px}
    .hero{display:flex;align-items:flex-start;justify-content:space-between;gap:24px;padding:32px;background:linear-gradient(135deg,#122638,#24445b);color:#fff;border-radius:20px;box-shadow:0 16px 38px #17212b1a}
    .eyebrow{margin:0 0 8px;color:#b9d8e9;font-size:.76rem;font-weight:750;letter-spacing:.15em;text-transform:uppercase}.hero h1{margin:0;font-size:clamp(1.8rem,4vw,2.7rem);line-height:1.12;overflow-wrap:anywhere}.hero p{margin:12px 0 0;color:#d8e5ec}.hero .status-pill{flex:none;margin-top:4px;padding:9px 15px;border:1px solid #ffffff30;font-size:.9rem}
    .status-pill{display:inline-flex;align-items:center;gap:7px;padding:4px 10px;border-radius:999px;font-size:.75rem;font-weight:800;letter-spacing:.035em}.status-pill:before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}.passed.status-pill{background:#e5f7ed;color:#137044}.failed.status-pill{background:#fff0ef;color:#b42318}.skipped.status-pill{background:#eef2f6;color:#596a78}
    .summary-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin:20px 0}.summary-card,.panel{background:#fff;border:1px solid #e2e8ed;border-radius:16px;box-shadow:0 5px 18px #17212b08}.summary-card{padding:18px 20px}.summary-card span{display:block;color:#667783;font-size:.78rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em}.summary-card strong{display:block;margin-top:6px;font-size:1.13rem;overflow-wrap:anywhere}.summary-card .passed-text{color:#137044}.summary-card .failed-text{color:#b42318}
    .panel{padding:24px}.section-heading{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;margin-bottom:16px}.section-heading h2{margin:3px 0 0;font-size:1.35rem}.section-heading p,.muted{margin:0;color:#667783}.section-kicker{color:#71818c;font-size:.74rem;font-weight:750;letter-spacing:.12em;text-transform:uppercase}.test-list{display:grid;gap:12px}.test-card{border:1px solid #e1e7ec;border-radius:12px;overflow:hidden}.test-card.passed{border-left:4px solid #238550}.test-card.failed{border-left:4px solid #c5362f}.test-card.skipped{border-left:4px solid #81909b}.test-card summary{display:flex;align-items:center;gap:12px;min-height:64px;padding:13px 16px;cursor:pointer;list-style:none}.test-card summary::-webkit-details-marker{display:none}.test-title{flex:1;font-weight:700;overflow-wrap:anywhere}.test-duration,.retry-count{color:#667783;font-size:.85rem;white-space:nowrap}.retry-count{color:#9a5c00}.test-content{padding:0 18px 20px;border-top:1px solid #edf0f2}.test-content h4{margin:18px 0 8px;font-size:.91rem}.failure-detail pre,.run-errors pre,.step pre{max-height:260px;overflow:auto;margin:8px 0;padding:13px;border:1px solid #f3c9c5;border-radius:9px;background:#fff8f7;color:#702820;font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}.steps ol{display:grid;gap:7px;margin:0;padding:0;list-style:none}.step{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 14px;padding:9px 11px;border-radius:8px;background:#f6f8f9;font-size:.87rem}.step.failed{background:#fff2f0;color:#9e2b22}.step time{color:#667783;white-space:nowrap}.step pre{grid-column:1/-1;margin:0}.screenshot-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:14px}.screenshot-grid figure{margin:0;padding:8px;border:1px solid #e0e6eb;border-radius:10px;background:#f8fafb}.screenshot-grid img{display:block;width:100%;height:auto;max-height:460px;object-fit:contain;border-radius:6px;background:#e9eef1}.screenshot-grid figcaption{padding:7px 3px 2px;color:#52626e;font-size:.8rem;overflow-wrap:anywhere}.attachment-warning{padding:12px;border-radius:8px;background:#fff8e8;color:#79530c}.run-errors{margin:18px 0;padding:20px;border:1px solid #f1c0bc;border-radius:14px;background:#fff4f2}.run-errors h2{margin:0 0 10px;color:#a52c23;font-size:1.1rem}.footer{margin:18px 2px 0;color:#778691;font-size:.8rem;text-align:center}
    @media(max-width:760px){.page{padding:20px 14px 40px}.hero{padding:24px 20px}.summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.panel{padding:17px}.section-heading{align-items:flex-start;flex-direction:column}.test-card summary{flex-wrap:wrap}.test-title{flex-basis:calc(100% - 130px);order:2}.test-duration,.retry-count{order:3}.test-card summary .status-pill{order:1}}
  </style>
</head>
<body>
  <main class="page">
    <header class="hero">
      <div><p class="eyebrow">Playwright · Feature execution report</p><h1>${escapeHtml(report.featureName)}</h1><p>Run started <time datetime="${escapeHtml(report.startedAt)}">${escapeHtml(formatDate(report.startedAt))}</time></p></div>
      <span class="status-pill ${statusClass}">${report.status}</span>
    </header>
    <section class="summary-grid" aria-label="Run summary">
      <article class="summary-card"><span>Execution status</span><strong class="${statusClass}-text">${report.status}</strong></article>
      <article class="summary-card"><span>Environment</span><strong>${escapeHtml(report.environment)}</strong></article>
      <article class="summary-card"><span>Duration</span><strong>${formatDuration(report.durationMs)}</strong></article>
      <article class="summary-card"><span>Tests</span><strong><span class="passed-text">${passed} passed</span>${failed ? ` · <span class="failed-text">${failed} failed</span>` : ''}${skipped ? ` · ${skipped} skipped` : ''}</strong></article>
    </section>
    <section class="summary-card" aria-label="Execution details"><span>Application URL</span><strong>${escapeHtml(report.baseURL)}</strong><span style="margin-top:12px">Report generated</span><strong><time datetime="${escapeHtml(report.generatedAt)}">${escapeHtml(formatDate(report.generatedAt))}</time></strong></section>
    ${runErrors}
    <section class="panel" style="margin-top:20px" aria-label="Test results">
      <header class="section-heading"><div><span class="section-kicker">Execution details</span><h2>Test results</h2></div><p>${passed} passed · ${failed} failed · ${skipped} skipped</p></header>
      <div class="test-list">${report.tests.length ? report.tests.map(renderTest).join('') : '<p class="muted">No tests were executed.</p>'}</div>
    </section>
    <footer class="footer">This report is replaced automatically after the next run of this feature.</footer>
  </main>
</body>
</html>
`;
}

function featureNameForTest(test: TestCase): string | undefined {
  const featuresDirectory = resolve(process.cwd(), 'features');
  const testPath = relative(featuresDirectory, resolve(test.location.file));
  const featureName = testPath.split(sep)[0];
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(featureName) ? featureName : undefined;
}

function errorText(error: TestError): string {
  return [error.message ?? error.value, error.location && `${error.location.file}:${error.location.line}:${error.location.column}`, error.stack]
    .filter((part): part is string => Boolean(part))
    .join('\n');
}

function collectSteps(steps: TestStep[]): FeatureReport['tests'][number]['steps'] {
  const collected: FeatureReport['tests'][number]['steps'] = [];
  for (const step of steps) {
    if (step.category === 'test.step' || step.category === 'pw:api' || step.category === 'expect') {
      collected.push({
        title: step.title,
        durationMs: step.duration,
        status: step.error ? 'Failed' : 'Passed',
        error: step.error ? errorText(step.error) : undefined,
      });
    }
    collected.push(...collectSteps(step.steps));
  }
  return collected;
}

async function readScreenshots(results: TestResult[]): Promise<FeatureReport['tests'][number]['screenshots']> {
  const screenshots: FeatureReport['tests'][number]['screenshots'] = [];
  const supportedImageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
  for (const [index, attachment] of results.flatMap((result) => result.attachments).entries()) {
    if (!attachment.contentType.startsWith('image/')) continue;
    const name = attachment.name || `Screenshot ${index + 1}`;
    if (!supportedImageTypes.has(attachment.contentType)) {
      screenshots.push({ name, error: `Unsupported screenshot type: ${attachment.contentType}` });
      continue;
    }
    try {
      const image = attachment.body ?? (attachment.path ? await readFile(attachment.path) : undefined);
      if (!image) {
        screenshots.push({ name, error: 'No screenshot data was available.' });
        continue;
      }
      screenshots.push({ name, dataUrl: `data:${attachment.contentType};base64,${image.toString('base64')}` });
    } catch (error) {
      screenshots.push({ name, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return screenshots;
}

function getFeatureDuration(tests: TestCase[], fallback: number): number {
  const results = tests.flatMap((test) => test.results);
  if (results.length === 0) return fallback;
  const earliest = Math.min(...results.map((result) => result.startTime.getTime()));
  const latest = Math.max(...results.map((result) => result.startTime.getTime() + result.duration));
  return Math.max(0, latest - earliest);
}

export default class FeatureReporter implements Reporter {
  private readonly testsByFeature = new Map<string, Map<string, TestCase>>();
  private readonly runErrors: string[] = [];

  onBegin(_config: FullConfig, suite: Suite): void {
    for (const test of suite.allTests()) {
      const featureName = featureNameForTest(test);
      if (!featureName) continue;
      const featureTests = this.testsByFeature.get(featureName) ?? new Map<string, TestCase>();
      featureTests.set(test.id, test);
      this.testsByFeature.set(featureName, featureTests);
    }
  }

  onError(error: TestError): void {
    this.runErrors.push(errorText(error));
  }

  printsToStdio(): boolean {
    return false;
  }

  async onEnd(result: FullResult): Promise<{ status?: FullResult['status'] } | undefined> {
    const reportErrors: string[] = [];
    const pipelineFeatures = process.env.PW_PIPELINE_FEATURES?.split(',').filter(Boolean) ?? [];
    const featureNames = new Set([...pipelineFeatures, ...this.testsByFeature.keys()]);
    const featureReports: FeatureReport[] = [];
    for (const featureName of featureNames) {
      const featureTests = this.testsByFeature.get(featureName) ?? new Map<string, TestCase>();
      const tests = [...featureTests.values()];
      const testReports = await Promise.all(tests.map(async (test) => {
        const attempts = test.results;
        const lastAttempt = attempts[attempts.length - 1];
        const outcome = test.outcome();
        const status: ReportStatus = outcome === 'skipped'
          ? 'Skipped'
          : outcome === 'unexpected' ? 'Failed' : 'Passed';
        return {
          title: test.title,
          status,
          durationMs: attempts.reduce((duration, attempt) => duration + attempt.duration, 0),
          retryCount: Math.max(0, attempts.length - 1),
          failureDetails: attempts.flatMap((attempt) => attempt.errors.map(errorText)).filter(Boolean),
          steps: attempts.flatMap((attempt) => collectSteps(attempt.steps)),
          screenshots: await readScreenshots(attempts),
          lastAttempt,
        };
      }));
      const featureRunErrors = pipelineFeatures.length > 0
        ? testReports.length === 0 ? [`No Playwright tests were discovered for '${featureName}'.`] : []
        : this.runErrors;
      const testStatus = testReports.some((test) => test.status === 'Failed') || featureRunErrors.length > 0
        ? 'Failed'
        : 'Passed';
      const startedAt = result.startTime.toISOString();
      const report: FeatureReport = {
        featureName,
        status: testStatus,
        environment: process.env.TEST_ENV || 'base',
        baseURL: process.env.APP_BASE_URL ?? 'http://localhost:3000',
        startedAt,
        generatedAt: new Date().toISOString(),
        durationMs: getFeatureDuration(tests, result.duration),
        tests: testReports.map(({ lastAttempt: _lastAttempt, ...test }) => test),
        runErrors: featureRunErrors,
      };
      featureReports.push(report);

      try {
        const reportDirectory = resolve(process.cwd(), 'features', featureName, 'artifacts');
        const reportPath = resolve(reportDirectory, 'report.html');
        await mkdir(reportDirectory, { recursive: true });
        await writeFile(reportPath, renderFeatureReport(report), 'utf8');
        console.log(`Feature HTML report saved to ${reportPath}`);
      } catch (error) {
        reportErrors.push(`Could not write report for '${featureName}': ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    if (pipelineFeatures.length > 0) {
      try {
        const reportPath = resolve(process.cwd(), 'reports', 'pipeline-report.html');
        await mkdir(resolve(process.cwd(), 'reports'), { recursive: true });
        await writeFile(reportPath, renderPipelineReport({
          status: result.status === 'passed' && featureReports.every((report) => report.status === 'Passed') && reportErrors.length === 0
            ? 'Passed'
            : 'Failed',
          environment: process.env.TEST_ENV || 'base',
          baseURL: process.env.APP_BASE_URL ?? 'http://localhost:3000',
          startedAt: result.startTime.toISOString(),
          generatedAt: new Date().toISOString(),
          durationMs: result.duration,
          features: featureReports,
          runErrors: [...this.runErrors, ...reportErrors],
        }), 'utf8');
        console.log(`Pipeline HTML report saved to ${reportPath}`);
      } catch (error) {
        reportErrors.push(`Could not write consolidated pipeline report: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    if (reportErrors.length) {
      for (const error of reportErrors) console.error(error);
      return { status: 'failed' };
    }
    return undefined;
  }
}
