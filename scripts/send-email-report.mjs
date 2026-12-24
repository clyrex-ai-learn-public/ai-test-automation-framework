import { existsSync, readFileSync } from 'node:fs';

const apiKey = process.env.SENDGRID_API_KEY;
const emailFrom = process.env.EMAIL_FROM;
const emailTo = process.env.EMAIL_TO;

const regressionStatus = process.env.REGRESSION_STATUS || 'unknown';
const authenticationStatus = process.env.AUTHENTICATION_STATUS || 'unknown';
const runUrl = process.env.RUN_URL || 'Not available';

const reportPath = 'publish/automation-report.zip';

if (!apiKey || !emailFrom || !emailTo) {
  throw new Error('Missing required SendGrid environment variables.');
}

const allPassed =
  regressionStatus === 'success' &&
  authenticationStatus === 'success';

const overallStatus = allPassed ? 'PASSED' : 'FAILED';

const reportExists = existsSync(reportPath);

const html = `
  <h2>Playwright Automation Report</h2>

  <p>Hello Team,</p>
  <p>The scheduled Playwright automation execution has completed.</p>

  <h3>Execution Summary</h3>

  <table border="1" cellpadding="8" cellspacing="0">
    <tr>
      <th>Pipeline</th>
      <th>Status</th>
    </tr>
    <tr>
      <td>Regression Pipeline</td>
      <td>${regressionStatus.toUpperCase()}</td>
    </tr>
    <tr>
      <td>Authentication Pipeline</td>
      <td>${authenticationStatus.toUpperCase()}</td>
    </tr>
  </table>

  <p><strong>Overall Status:</strong> ${overallStatus}</p>
  <p><strong>Environment:</strong> Production</p>

  <p>
    <a href="${runUrl}">View GitHub Actions Run</a>
  </p>

  <p>
    ${reportExists
      ? 'The automation report ZIP is attached.'
      : 'No report ZIP was available.'}
  </p>

  <p>Regards,<br>Automation Framework</p>
`;

const message = {
  personalizations: [
    {
      to: [{ email: emailTo }]
    }
  ],
  from: {
    email: emailFrom
  },
  subject: `Playwright Automation Report - ${overallStatus}`,
  content: [
    {
      type: 'text/plain',
      value: `Regression: ${regressionStatus}
Authentication: ${authenticationStatus}
Overall: ${overallStatus}
Environment: Production
GitHub Run: ${runUrl}`
    },
    {
      type: 'text/html',
      value: html
    }
  ]
};

if (reportExists) {
  message.attachments = [
    {
      content: readFileSync(reportPath).toString('base64'),
      type: 'application/zip',
      filename: 'automation-report.zip',
      disposition: 'attachment'
    }
  ];
}

const response = await fetch(
  'https://api.sendgrid.com/v3/mail/send',
  {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(message)
  }
);

if (!response.ok) {
  const error = await response.text();
  throw new Error(`SendGrid error (${response.status}): ${error}`);
}

console.log('Automation report email sent successfully.');
console.log(`Overall Status: ${overallStatus}`);
console.log(`Regression: ${regressionStatus}`);
console.log(`Authentication: ${authenticationStatus}`);
console.log(`Report Attached: ${reportExists}`);
