import 'dotenv/config';

import { existsSync, readFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join, relative, dirname, basename } from 'node:path';

// --------------------------------------------------
// Environment variables
// --------------------------------------------------

const {
  SENDGRID_API_KEY,
  EMAIL_FROM,
  EMAIL_TO,
  REGRESSION_STATUS = 'unknown',
  AUTHENTICATION_STATUS = 'unknown',
  RUN_URL = ''
} = process.env;

const REPORTS_DIRECTORY = 'reports';
const ZIP_FILE = 'publish/automation-report.zip';

if (!SENDGRID_API_KEY || !EMAIL_FROM || !EMAIL_TO) {
  throw new Error(
    'Missing SendGrid configuration. Check SENDGRID_API_KEY, EMAIL_FROM and EMAIL_TO.'
  );
}

// --------------------------------------------------
// Utility functions
// --------------------------------------------------

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function formatDuration(milliseconds = 0) {
  const seconds = Math.round(Number(milliseconds || 0) / 1000);

  if (seconds < 60) {
    return `${seconds}s`;
  }

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;

  return `${minutes}m ${remainingSeconds}s`;
}

function statusColor(status) {
  if (status === 'Passed') return '#16803c';
  if (status === 'Failed') return '#dc2626';
  return '#64748b';
}

function normalizeStatus(status) {
  if (status === 'Passed' || status === 'Failed') {
    return status;
  }

  return 'Skipped';
}

// --------------------------------------------------
// Find feature report JSON files
// --------------------------------------------------

async function findFeatureReports(directory) {
  if (!existsSync(directory)) {
    return [];
  }

  const entries = await readdir(directory, { withFileTypes: true });
  const reports = [];

  for (const entry of entries) {
    const fullPath = join(directory, entry.name);

    if (entry.isDirectory()) {
      reports.push(...await findFeatureReports(fullPath));
      continue;
    }

    if (!entry.isFile() || !entry.name.endsWith('.json')) {
      continue;
    }

    try {
      const report = JSON.parse(readFileSync(fullPath, 'utf8'));

      // Accept only feature report JSON files.
      if (
        report.featureName &&
        Array.isArray(report.tests)
      ) {
        reports.push({
          ...report,
          reportPath: fullPath
        });
      }
    } catch (error) {
      console.warn(`Could not read report: ${fullPath}`);
      console.warn(error.message);
    }
  }

  return reports;
}

// --------------------------------------------------
// Group features by their report directory
// --------------------------------------------------

function groupReportsByPipeline(featureReports) {
  const groups = new Map();

  for (const report of featureReports) {
    const directory = dirname(report.reportPath);
    const relativeDirectory = relative(REPORTS_DIRECTORY, directory);

    const pipelineName =
      relativeDirectory === ''
        ? 'Pipeline reports'
        : basename(directory);

    if (!groups.has(pipelineName)) {
      groups.set(pipelineName, []);
    }

    groups.get(pipelineName).push(report);
  }

  return groups;
}

// --------------------------------------------------
// Calculate report summary
// --------------------------------------------------

function calculateSummary(featureReports) {
  const summary = {
    totalFeatures: featureReports.length,
    passedFeatures: 0,
    failedFeatures: 0,
    totalTests: 0,
    passedTests: 0,
    failedTests: 0,
    skippedTests: 0
  };

  for (const feature of featureReports) {
    if (feature.status === 'Passed') {
      summary.passedFeatures++;
    } else {
      summary.failedFeatures++;
    }

    for (const test of feature.tests) {
      summary.totalTests++;

      const status = normalizeStatus(test.status);

      if (status === 'Passed') summary.passedTests++;
      if (status === 'Failed') summary.failedTests++;
      if (status === 'Skipped') summary.skippedTests++;
    }
  }

  return summary;
}

// --------------------------------------------------
// Render individual test details
// --------------------------------------------------

function renderTest(test) {
  const status = normalizeStatus(test.status);
  const color = statusColor(status);

  let html = `
    <div style="
      margin: 12px 0;
      padding: 14px;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
    ">
      <div style="font-weight: bold; color: ${color};">
        ${escapeHtml(status)}:
        ${escapeHtml(test.title || 'Unnamed test')}
      </div>

      <p style="margin: 6px 0; color: #64748b; font-size: 13px;">
        Duration: ${formatDuration(test.durationMs)}
        &nbsp; | &nbsp;
        Retries: ${Number(test.retryCount || 0)}
        &nbsp; | &nbsp;
        Screenshots: ${(test.screenshots || []).length}
      </p>
  `;

  // Show execution steps for failed tests.
  if (status === 'Failed') {
    html += `
      <div style="margin-top: 12px;">
        <strong>Execution steps:</strong>
        <ol style="padding-left: 22px;">
    `;

    for (const step of test.steps || []) {
      const stepStatus = normalizeStatus(step.status);
      const stepColor = statusColor(stepStatus);

      html += `
        <li style="margin: 8px 0;">
          <span style="color: ${stepColor}; font-weight: bold;">
            ${escapeHtml(stepStatus)}
          </span>
          - ${escapeHtml(step.title || 'Unnamed step')}
          <span style="color: #64748b; font-size: 12px;">
            (${formatDuration(step.durationMs)})
          </span>
      `;

      if (step.error) {
        html += `
          <pre style="
            white-space: pre-wrap;
            overflow-wrap: anywhere;
            background: #fef2f2;
            padding: 10px;
            border-radius: 5px;
            color: #991b1b;
            font-size: 12px;
          ">${escapeHtml(step.error)}</pre>
        `;
      }

      html += '</li>';
    }

    html += '</ol></div>';
  }

  if (test.failureDetails?.length) {
    html += `
      <div style="margin-top: 12px;">
        <strong style="color: #dc2626;">Failure details:</strong>
        <ul>
          ${test.failureDetails.map(detail =>
            `<li style="margin: 5px 0;">${escapeHtml(detail)}</li>`
          ).join('')}
        </ul>
      </div>
    `;
  }

  html += '</div>';

  return html;
}

// --------------------------------------------------
// Render individual feature details
// --------------------------------------------------

function renderFeature(feature) {
  const summary = calculateSummary([feature]);
  const color = statusColor(feature.status);

  let html = `
    <div style="
      margin: 16px 0;
      padding: 16px;
      border: 1px solid #dbe2ea;
      border-radius: 8px;
    ">
      <h3 style="margin: 0 0 8px;">
        ${escapeHtml(feature.featureName)}
      </h3>

      <p style="margin: 5px 0;">
        <strong style="color: ${color};">
          ${escapeHtml(feature.status)}
        </strong>
        &nbsp; | &nbsp;
        Duration: ${formatDuration(feature.durationMs)}
      </p>

      <p style="font-size: 13px; color: #475569;">
        Tests: ${summary.totalTests}
        &nbsp; | &nbsp;
        Passed: ${summary.passedTests}
        &nbsp; | &nbsp;
        Failed: ${summary.failedTests}
        &nbsp; | &nbsp;
        Skipped: ${summary.skippedTests}
      </p>
  `;

  if (feature.tests.length > 0) {
    html += '<h4>Test execution details</h4>';

    for (const test of feature.tests) {
      // Show all tests so the feature's complete result is visible.
      html += renderTest(test);
    }
  } else {
    html += '<p>No test execution details were recorded.</p>';
  }

  if (feature.runErrors?.length) {
    html += `
      <h4 style="color: #dc2626;">Feature execution errors</h4>
      <ul>
        ${feature.runErrors.map(error =>
          `<li>${escapeHtml(error)}</li>`
        ).join('')}
      </ul>
    `;
  }

  html += '</div>';

  return html;
}

// --------------------------------------------------
// Render pipeline details
// --------------------------------------------------

function renderPipeline(pipelineName, features) {
  const summary = calculateSummary(features);

  const pipelineFailed = features.some(feature =>
    feature.status === 'Failed' ||
    feature.tests.some(test => test.status === 'Failed')
  );

  const status = pipelineFailed ? 'Failed' : 'Passed';
  const color = statusColor(status);

  let html = `
    <div style="margin-top: 28px;">
      <h2 style="border-bottom: 2px solid #e5e7eb; padding-bottom: 10px;">
        Pipeline: ${escapeHtml(pipelineName)}
      </h2>

      <p>
        Status:
        <strong style="color: ${color};">${status}</strong>
      </p>

      <p style="font-size: 13px; color: #475569;">
        Features: ${summary.totalFeatures}
        &nbsp; | &nbsp;
        Passed: ${summary.passedFeatures}
        &nbsp; | &nbsp;
        Failed: ${summary.failedFeatures}
      </p>

      <p style="font-size: 13px; color: #475569;">
        Total Tests: ${summary.totalTests}
        &nbsp; | &nbsp;
        Passed: ${summary.passedTests}
        &nbsp; | &nbsp;
        Failed: ${summary.failedTests}
        &nbsp; | &nbsp;
        Skipped: ${summary.skippedTests}
      </p>

      <h3>Features in this pipeline</h3>
      <ul>
        ${features.map(feature => `
          <li>
            <strong>${escapeHtml(feature.featureName)}</strong>
            -
            <span style="color: ${statusColor(feature.status)};">
              ${escapeHtml(feature.status)}
            </span>
          </li>
        `).join('')}
      </ul>
  `;

  for (const feature of features) {
    html += renderFeature(feature);
  }

  html += '</div>';

  return html;
}

// --------------------------------------------------
// Read all reports
// --------------------------------------------------

console.log('Searching for feature reports...');

const featureReports = await findFeatureReports(REPORTS_DIRECTORY);

console.log(`Feature reports discovered: ${featureReports.length}`);

const overallSummary = calculateSummary(featureReports);
const pipelineGroups = groupReportsByPipeline(featureReports);

console.log('Feature and test summary:');
console.log(overallSummary);

// --------------------------------------------------
// Determine overall workflow status
// --------------------------------------------------

const regressionFailed = REGRESSION_STATUS !== 'success';
const authenticationFailed = AUTHENTICATION_STATUS !== 'success';

const featureFailed = featureReports.some(feature =>
  feature.status === 'Failed' ||
  feature.tests.some(test => test.status === 'Failed')
);

const overallFailed =
  regressionFailed ||
  authenticationFailed ||
  featureFailed;

const overallStatus = overallFailed ? 'FAILED' : 'PASSED';

const overallColor = overallFailed ? '#dc2626' : '#16803c';

// --------------------------------------------------
// Build HTML email
// --------------------------------------------------

let pipelineHtml = '';

for (const [pipelineName, features] of pipelineGroups) {
  pipelineHtml += renderPipeline(pipelineName, features);
}

if (featureReports.length === 0) {
  pipelineHtml = `
    <p style="color: #dc2626;">
      No feature report JSON files were found inside the reports directory.
      Please check the report output directory in the automation framework.
    </p>
  `;
}

const html = `
<!DOCTYPE html>
<html>
<body style="
  margin: 0;
  padding: 20px;
  background: #f8fafc;
  font-family: Arial, sans-serif;
  color: #1e293b;
">
  <div style="
    max-width: 850px;
    margin: auto;
    background: white;
    padding: 24px;
    border-radius: 10px;
  ">

    <h1 style="margin-top: 0;">Daily Playwright Automation Report</h1>

    <div style="
      padding: 16px;
      background: #f8fafc;
      border-left: 5px solid ${overallColor};
      border-radius: 5px;
    ">
      <h2 style="margin: 0; color: ${overallColor};">
        Overall Status: ${overallStatus}
      </h2>

      <p>Environment: Production</p>

      <p>
        Regression Pipeline:
        <strong>${escapeHtml(REGRESSION_STATUS)}</strong>
      </p>

      <p>
        Authentication Pipeline:
        <strong>${escapeHtml(AUTHENTICATION_STATUS)}</strong>
      </p>
    </div>

    <h2>Execution Summary</h2>

    <table style="
      width: 100%;
      border-collapse: collapse;
      text-align: left;
    ">
      <tr style="background: #f1f5f9;">
        <th style="padding: 10px;">Metric</th>
        <th style="padding: 10px;">Count</th>
      </tr>

      <tr>
        <td style="padding: 10px;">Total Features</td>
        <td style="padding: 10px;">${overallSummary.totalFeatures}</td>
      </tr>

      <tr>
        <td style="padding: 10px;">Passed Features</td>
        <td style="padding: 10px; color: #16803c;">
          ${overallSummary.passedFeatures}
        </td>
      </tr>

      <tr>
        <td style="padding: 10px;">Failed Features</td>
        <td style="padding: 10px; color: #dc2626;">
          ${overallSummary.failedFeatures}
        </td>
      </tr>

      <tr>
        <td style="padding: 10px;">Total Tests</td>
        <td style="padding: 10px;">${overallSummary.totalTests}</td>
      </tr>

      <tr>
        <td style="padding: 10px;">Passed Tests</td>
        <td style="padding: 10px; color: #16803c;">
          ${overallSummary.passedTests}
        </td>
      </tr>

      <tr>
        <td style="padding: 10px;">Failed Tests</td>
        <td style="padding: 10px; color: #dc2626;">
          ${overallSummary.failedTests}
        </td>
      </tr>

      <tr>
        <td style="padding: 10px;">Skipped Tests</td>
        <td style="padding: 10px;">
          ${overallSummary.skippedTests}
        </td>
      </tr>
    </table>

    ${pipelineHtml}

    <div style="
      margin-top: 30px;
      padding-top: 15px;
      border-top: 1px solid #e5e7eb;
    ">
      <p>
        <strong>Environment:</strong> Production
      </p>

      <p>
        <strong>GitHub Actions Run:</strong>
        <a href="${escapeHtml(RUN_URL)}">View workflow execution</a>
      </p>

      <p style="font-size: 12px; color: #64748b;">
        This is an automated email generated by the Playwright Automation Framework.
        The ZIP attachment contains the available automation reports.
      </p>
    </div>

  </div>
</body>
</html>
`;

// --------------------------------------------------
// Build plain-text email
// --------------------------------------------------

const textBody = `
Daily Playwright Automation Report

Overall Status: ${overallStatus}
Environment: Production

Regression Pipeline: ${REGRESSION_STATUS}
Authentication Pipeline: ${AUTHENTICATION_STATUS}

Execution Summary
-----------------
Total Features: ${overallSummary.totalFeatures}
Passed Features: ${overallSummary.passedFeatures}
Failed Features: ${overallSummary.failedFeatures}

Total Tests: ${overallSummary.totalTests}
Passed Tests: ${overallSummary.passedTests}
Failed Tests: ${overallSummary.failedTests}
Skipped Tests: ${overallSummary.skippedTests}

GitHub Actions Run:
${RUN_URL}

See the HTML email and ZIP attachment for detailed feature and test execution information.
`;

// --------------------------------------------------
// Prepare ZIP attachment
// --------------------------------------------------

const attachments = [];

if (existsSync(ZIP_FILE)) {
  const fileBuffer = readFileSync(ZIP_FILE);
  const fileSizeMB = fileBuffer.length / (1024 * 1024);

  // Keep the attachment below 20 MB.
  if (fileSizeMB <= 20) {
    attachments.push({
      content: fileBuffer.toString('base64'),
      filename: 'automation-report.zip',
      type: 'application/zip',
      disposition: 'attachment'
    });

    console.log(`ZIP attachment included: ${fileSizeMB.toFixed(2)} MB`);
  } else {
    console.warn(
      `ZIP file is ${fileSizeMB.toFixed(2)} MB. It will not be attached.`
    );
  }
} else {
  console.warn('ZIP attachment not found.');
}

// --------------------------------------------------
// Send email using SendGrid
// --------------------------------------------------

const emailPayload = {
  personalizations: [
    {
      to: EMAIL_TO.split(',').map(email => ({
        email: email.trim()
      }))
    }
  ],

  from: {
    email: EMAIL_FROM
  },

  subject: `[${overallStatus}] Daily Playwright Automation Report`,

  content: [
    {
      type: 'text/plain',
      value: textBody
    },
    {
      type: 'text/html',
      value: html
    }
  ],

  attachments
};

console.log('Sending automation report email through SendGrid...');

const response = await fetch(
  'https://api.sendgrid.com/v3/mail/send',
  {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${SENDGRID_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(emailPayload)
  }
);

if (!response.ok) {
  const errorDetails = await response.text();

  throw new Error(
    `SendGrid email failed. HTTP ${response.status}: ${errorDetails}`
  );
}

console.log('Automation report email sent successfully.');
