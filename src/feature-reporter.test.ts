import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderFeatureReport, type FeatureReport } from './feature-reporter.ts';

function createReport(overrides: Partial<FeatureReport> = {}): FeatureReport {
  return {
    featureName: 'add-to-cart-flow',
    status: 'Passed',
    environment: 'staging',
    baseURL: 'http://localhost:3000',
    startedAt: '2026-12-10T10:00:00.000Z',
    generatedAt: '2026-12-10T10:00:05.000Z',
    durationMs: 5000,
    tests: [],
    runErrors: [],
    ...overrides,
  };
}

test('renders a standalone passed report with environment and screenshot', () => {
  const html = renderFeatureReport(createReport({
    tests: [{
      title: 'adds the tote to the bag',
      status: 'Passed',
      durationMs: 4200,
      retryCount: 0,
      failureDetails: [],
      steps: [],
      screenshots: [{ name: 'screenshot', dataUrl: 'data:image/png;base64,dGVzdA==' }],
    }],
  }));

  assert.match(html, /add-to-cart-flow/);
  assert.match(html, /staging/);
  assert.match(html, /Passed/);
  assert.match(html, /data:image\/png;base64,dGVzdA==/);
  assert.match(html, /replaced automatically after the next run/);
});

test('renders failed-step diagnostics and escapes test-provided HTML', () => {
  const html = renderFeatureReport(createReport({
    status: 'Failed',
    tests: [{
      title: 'adds <script>alert(1)</script>',
      status: 'Failed',
      durationMs: 1200,
      retryCount: 0,
      failureDetails: ['Expected <bag> to be visible'],
      steps: [{
        title: 'click add to bag',
        durationMs: 250,
        status: 'Failed',
        error: 'button not found',
      }],
      screenshots: [{ name: 'screenshot', dataUrl: 'data:image/png;base64,dGVzdA==' }],
    }],
  }));

  assert.match(html, /class="status-pill failed">Failed/);
  assert.match(html, /Failure details/);
  assert.match(html, /click add to bag/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
});
