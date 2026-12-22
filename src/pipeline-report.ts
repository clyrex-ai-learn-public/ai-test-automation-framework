import type { FeatureReport, ReportStatus } from './feature-reporter.ts';

export type PipelineReport = {
  pipelineName?: string;
  status: 'Passed' | 'Failed';
  environment: string;
  baseURL: string;
  startedAt: string;
  generatedAt: string;
  durationMs: number;
  features: FeatureReport[];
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

function durationText(durationMs: number): string {
  if (durationMs < 1000) return `${Math.round(durationMs)} ms`;
  const seconds = Math.floor(durationMs / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}.${Math.floor((durationMs % 1000) / 100)}s`;
}

function dateText(value: string): string {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'long' }).format(new Date(value));
}

function statusPill(status: ReportStatus | 'Failed'): string {
  return `<span class="status ${status.toLowerCase()}">${status}</span>`;
}

function renderTest(test: FeatureReport['tests'][number]): string {
  const errors = test.failureDetails.length
    ? `<section class="failure"><h4>Failure details</h4>${test.failureDetails.map((detail) => `<pre>${escapeHtml(detail)}</pre>`).join('')}</section>`
    : '';
  const steps = test.steps.length
    ? `<section><h4>Execution steps</h4><ol class="steps">${test.steps.map((step) => `<li class="${step.status.toLowerCase()}"><span>${escapeHtml(step.title)}</span><time>${durationText(step.durationMs)}</time>${step.error ? `<pre>${escapeHtml(step.error)}</pre>` : ''}</li>`).join('')}</ol></section>`
    : '';
  const screenshots = test.screenshots.length
    ? `<section><h4>Screenshots</h4><div class="screenshots">${test.screenshots.map((screenshot) => screenshot.dataUrl
      ? `<figure><img src="${screenshot.dataUrl}" alt="${escapeHtml(screenshot.name)}"><figcaption>${escapeHtml(screenshot.name)}</figcaption></figure>`
      : `<p class="warning">${escapeHtml(screenshot.name)}: ${escapeHtml(screenshot.error ?? 'Screenshot unavailable.')}</p>`).join('')}</div></section>`
    : '<p class="muted">No screenshots were attached to this test.</p>';

  return `<article class="test ${test.status.toLowerCase()}"><details ${test.status === 'Failed' ? 'open' : ''}><summary>${statusPill(test.status)}<strong>${escapeHtml(test.title)}</strong><span>${durationText(test.durationMs)}</span></summary><div class="test-content">${errors}${steps}${screenshots}</div></details></article>`;
}

export function renderPipelineReport(report: PipelineReport): string {
  const tests = report.features.flatMap((feature) => feature.tests);
  const passed = tests.filter((test) => test.status === 'Passed').length;
  const failed = tests.filter((test) => test.status === 'Failed').length;
  const skipped = tests.filter((test) => test.status === 'Skipped').length;
  const failedFeatures = report.features.filter((feature) => feature.status === 'Failed').length;
  const runErrors = report.runErrors.length
    ? `<section class="failure run-errors"><h2>Pipeline failures</h2>${report.runErrors.map((error) => `<pre>${escapeHtml(error)}</pre>`).join('')}</section>`
    : '';
  const featureCards = report.features.map((feature) => {
    const featurePassed = feature.tests.filter((test) => test.status === 'Passed').length;
    const featureFailed = feature.tests.filter((test) => test.status === 'Failed').length;
    const featureSkipped = feature.tests.filter((test) => test.status === 'Skipped').length;
    const featureErrors = feature.runErrors.length
      ? `<div class="failure">${feature.runErrors.map((error) => `<pre>${escapeHtml(error)}</pre>`).join('')}</div>`
      : '';
    return `<article class="feature ${feature.status.toLowerCase()}"><header><div><p class="eyebrow">Feature</p><h3>${escapeHtml(feature.featureName)}</h3><p class="muted">${featurePassed} passed · ${featureFailed} failed · ${featureSkipped} skipped · ${durationText(feature.durationMs)}</p></div>${statusPill(feature.status)}</header>${featureErrors}<div class="test-list">${feature.tests.length ? feature.tests.map(renderTest).join('') : '<p class="muted">No tests were executed.</p>'}</div></article>`;
  }).join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${escapeHtml(report.pipelineName ?? 'Pipeline')} execution report</title>
  <style>
    :root{font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;color:#17212b;background:#f3f6f8;font-synthesis:none;text-rendering:optimizeLegibility}*{box-sizing:border-box}body{margin:0;line-height:1.5}.page{max-width:1120px;margin:0 auto;padding:42px 24px 60px}.hero{display:flex;justify-content:space-between;gap:24px;padding:32px;background:linear-gradient(135deg,#122638,#24445b);color:#fff;border-radius:20px}.hero h1{margin:0;font-size:clamp(1.8rem,4vw,2.6rem)}.hero p{margin:8px 0 0;color:#d8e5ec}.eyebrow{margin:0 0 5px;color:#b9d8e9;font-size:.74rem;font-weight:750;letter-spacing:.14em;text-transform:uppercase}.status{display:inline-flex;flex:none;align-items:center;padding:6px 12px;border-radius:999px;font-size:.77rem;font-weight:800}.status.passed{background:#e5f7ed;color:#137044}.status.failed{background:#fff0ef;color:#b42318}.status.skipped{background:#eef2f6;color:#596a78}.hero>.status{margin-top:4px;padding:9px 15px}.summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin:18px 0}.card,.feature{background:#fff;border:1px solid #e2e8ed;border-radius:15px;box-shadow:0 5px 18px #17212b08}.card{padding:17px 19px}.card span{display:block;color:#667783;font-size:.76rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em}.card strong{display:block;margin-top:5px;font-size:1.15rem;overflow-wrap:anywhere}.passed-text{color:#137044}.failed-text{color:#b42318}.feature-list{display:grid;gap:16px;margin-top:22px}.feature{padding:20px;border-left:4px solid #238550}.feature.failed{border-left-color:#c5362f}.feature header{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}.feature h3{margin:0;font-size:1.2rem;overflow-wrap:anywhere}.feature header .eyebrow{color:#71818c}.muted{color:#667783}.feature header .muted{margin:5px 0 0;font-size:.85rem}.test-list{display:grid;gap:9px}.test{border:1px solid #e1e7ec;border-radius:11px;overflow:hidden}.test.passed{border-left:3px solid #238550}.test.failed{border-left:3px solid #c5362f}.test.skipped{border-left:3px solid #81909b}.test summary{display:flex;align-items:center;gap:11px;padding:12px;cursor:pointer;list-style:none}.test summary::-webkit-details-marker{display:none}.test summary strong{flex:1;overflow-wrap:anywhere}.test summary>span:last-child{color:#667783;font-size:.85rem;white-space:nowrap}.test-content{padding:0 15px 15px;border-top:1px solid #edf0f2}.test-content h4{margin:15px 0 7px;font-size:.9rem}.failure pre,.run-errors pre,.steps pre{max-height:240px;overflow:auto;margin:7px 0;padding:12px;border:1px solid #f3c9c5;border-radius:8px;background:#fff8f7;color:#702820;font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}.steps{display:grid;gap:6px;margin:0;padding:0;list-style:none}.steps li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 12px;padding:8px 10px;border-radius:7px;background:#f6f8f9;font-size:.86rem}.steps li.failed{background:#fff2f0;color:#9e2b22}.steps time{white-space:nowrap;color:#667783}.steps pre{grid-column:1/-1}.screenshots{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px}.screenshots figure{margin:0;padding:8px;border:1px solid #e0e6eb;border-radius:9px;background:#f8fafb}.screenshots img{display:block;width:100%;max-height:400px;object-fit:contain;background:#e9eef1}.screenshots figcaption{padding:6px 3px;color:#52626e;font-size:.8rem}.warning{padding:10px;background:#fff8e8;color:#79530c}.run-errors{margin-top:18px;padding:18px;border:1px solid #f1c0bc;border-radius:12px;background:#fff4f2}.run-errors h2{margin:0 0 8px;font-size:1.05rem}.footer{margin-top:20px;color:#778691;font-size:.8rem;text-align:center}@media(max-width:720px){.page{padding:20px 14px 40px}.hero{padding:23px 18px}.summary{grid-template-columns:repeat(2,minmax(0,1fr))}.feature{padding:15px}.test summary{flex-wrap:wrap}.test summary strong{flex-basis:calc(100% - 110px);order:2}}
  </style>
</head>
<body><main class="page">
  <header class="hero"><div><p class="eyebrow">Playwright · Pipeline execution report</p><h1>${escapeHtml(report.pipelineName ?? 'Pipeline')} results</h1><p>Run started <time datetime="${escapeHtml(report.startedAt)}">${escapeHtml(dateText(report.startedAt))}</time></p></div>${statusPill(report.status)}</header>
  <section class="summary" aria-label="Pipeline summary"><article class="card"><span>Overall status</span><strong class="${report.status.toLowerCase()}-text">${report.status}</strong></article><article class="card"><span>Environment</span><strong>${escapeHtml(report.environment)}</strong></article><article class="card"><span>Duration</span><strong>${durationText(report.durationMs)}</strong></article><article class="card"><span>Features / tests</span><strong>${report.features.length} features · ${passed} passed · ${failed} failed${skipped ? ` · ${skipped} skipped` : ''}</strong></article></section>
  <section class="card" aria-label="Pipeline details"><span>Application URL</span><strong>${escapeHtml(report.baseURL)}</strong><span style="margin-top:10px">Report generated</span><strong><time datetime="${escapeHtml(report.generatedAt)}">${escapeHtml(dateText(report.generatedAt))}</time></strong><span style="margin-top:10px">Failed features</span><strong class="${failedFeatures ? 'failed-text' : 'passed-text'}">${failedFeatures}</strong></section>
  ${runErrors}<section class="feature-list" aria-label="Feature execution results">${featureCards || '<article class="feature failed"><h3>No feature results</h3><p class="muted">No configured feature produced a report.</p></article>'}</section>
  <footer class="footer">Consolidated results for ${escapeHtml(report.pipelineName ?? 'the configured')} pipeline.</footer>
</main></body></html>
`;
}
