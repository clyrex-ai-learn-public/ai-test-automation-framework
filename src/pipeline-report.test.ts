import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderPipelineReport, type PipelineReport } from './pipeline-report.ts';

function createPipelineReport(overrides: Partial<PipelineReport> = {}): PipelineReport {
  return {
    pipelineName: 'regression-pipeline',
    status: 'Passed',
    environment: 'staging',
    baseURL: 'http://localhost:3000',
    startedAt: '2026-12-10T10:00:00.000Z',
    generatedAt: '2026-12-10T10:00:05.000Z',
    durationMs: 5000,
    features: [{
      featureName: 'add-to-cart-flow',
      status: 'Passed',
      environment: 'staging',
      baseURL: 'http://localhost:3000',
      startedAt: '2026-12-10T10:00:00.000Z',
      generatedAt: '2026-12-10T10:00:05.000Z',
      durationMs: 5000,
      tests: [{
        title: 'adds a tote to the bag',
        status: 'Passed',
        durationMs: 4000,
        retryCount: 0,
        failureDetails: [],
        steps: [],
        screenshots: [{ name: 'attempt screenshot', dataUrl: 'data:image/png;base64,dGVzdA==' }],
      }],
      runErrors: [],
    }],
    runErrors: [],
    ...overrides,
  };
}

test('renders results and screenshots for every pipeline feature', () => {
  const html = renderPipelineReport(createPipelineReport());

  assert.match(html, /regression-pipeline results/);
  assert.match(html, /staging/);
  assert.match(html, /add-to-cart-flow/);
  assert.match(html, /adds a tote to the bag/);
  assert.match(html, /data:image\/png;base64,dGVzdA==/);
});

test('renders failed test diagnostics and safely escapes test content', () => {
  const html = renderPipelineReport(createPipelineReport({
    status: 'Failed',
    features: [{
      ...createPipelineReport().features[0],
      status: 'Failed',
      tests: [{
        title: '<script>bad()</script>',
        status: 'Failed',
        durationMs: 4000,
        retryCount: 0,
        failureDetails: ['Expected <bag> to be visible'],
        steps: [{ title: 'Add item', durationMs: 500, status: 'Failed', error: 'button missing' }],
        screenshots: [{ name: 'failure screenshot', error: 'Screenshot unavailable.' }],
      }],
      runErrors: [],
    }],
    runErrors: ['Playwright run failed'],
  }));

  assert.match(html, /class="status failed">Failed/);
  assert.match(html, /Failure details/);
  assert.match(html, /button missing/);
  assert.match(html, /Screenshot unavailable/);
  assert.match(html, /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>bad\(\)<\/script>/);
});
