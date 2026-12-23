# Playwright AI test automation framework

Record a browser flow against `http://localhost:3000/`, ask a configured local AI agent to convert it into Playwright Test TypeScript, and run one feature or all generated specs. Each flow stays in its own `features/<feature-name>/` folder. No example flows or test data are included.

## Setup

Requirements: Node.js 22.18+ and npm. Start the application at `http://localhost:3000/`, then install the project and Chromium:

```powershell
npm install
npx playwright install chromium
```

Environment configuration lives in `config/`: `config.json` selects the default environment, and `dev.json`, `qa.json`, and `prod.json` each define a `baseURL`. The current default is Dev. `APP_BASE_URL` in a root `.env` file (git-ignored) can override the configured URL for local development.

## Record a flow

```powershell
npm run record -- account-settings
```

Use lowercase kebab-case feature names. Playwright codegen opens a browser; perform the flow and close the browser when done. The recording and metadata are saved as:

```text
features/account-settings/
  feature.json
  recording.ts
```

Each feature name can be recorded only once. Choose a new name rather than overwriting an existing flow.

## Configure the AI agent and generate

The framework invokes a local agent process; it does not require or configure a hosted AI API. Configure an installed agent executable and optional JSON-array arguments in `.env`:

```dotenv
AI_AGENT_COMMAND=your-agent-executable
AI_AGENT_ARGS=["--your-stdin-option"]
```

The agent must accept a JSON request on standard input and return only the JSON response described in [AGENTS.md](./AGENTS.md). The request contains the recording, feature details, and captured input values. Configure an agent/adapter that supports this contract; keep any credentials out of the repository. Then run:

```powershell
npm run generate -- account-settings
```

The response is validated and saved to the feature folder:

```text
features/account-settings/
  actions.ts
  spec.spec.ts
  data/
    base.json
```

All recorded entered/selected values must appear unchanged in `base.json`. The generator preserves an existing base data file and refuses to replace it. Edit that file to maintain the default values.

## Environment data

Each feature can have `data/dev.json`, `data/qa.json`, and `data/prod.json` next to `data/base.json`. Keep overlays limited to values changed for that environment. Nested objects merge recursively; arrays and scalar values replace the base value. Missing values fall back to `base.json`. An omitted environment uses `config/config.json`; `TEST_ENV` can also select an environment for direct Playwright runs. Do not create empty overlays or invent environment-specific values.

## Build and run

```powershell
npm run build
npm run test:unit
npm test -- account-settings/spec.spec.ts
npm test -- account-settings
npm run run:feature -- account-settings qa
npm test
npm run pipeline -- regression-pipeline
npm run pipeline -- authentication-pipeline
```

`npm run build` type-checks the framework and all recordings/generated TypeScript files. `npm run test:unit` checks environment/data overlays and report rendering. Run one spec by its feature-relative path, all specs in one feature by its feature name, or every generated spec with `npm test`. `npm run run:feature -- <feature-name> [environment]` runs a feature using the requested environment or the configured default. `npm run pipeline -- <pipeline-name> [environment]` loads the named `<pipeline-name>.json` configuration; a pipeline name is required. A supplied environment overrides that pipeline's configured environment. Both commands set `TEST_ENV` only for that run. Test output, traces, and screenshots are written under that feature's `artifacts/test-results/` folder. Each feature run also writes a self-contained HTML report to `features/<feature-name>/artifacts/report.html`, embedding screenshots and replacing the previous report for that feature. Reports include execution status, environment, date/time, duration, test and step details, and any failure diagnostics. If there are no generated specs, the runner prints the recording command and exits without creating a sample flow.

### Run a configured pipeline

Each named pipeline configuration lists its matching pipeline name, feature folder names, and the environment whose data overlays should be used. There is no default pipeline configuration; choose a named pipeline file:

```json
{
  "name": "regression-pipeline",
  "environment": "dev",
  "features": ["add-to-cart-flow", "manage-address-flow", "checkout-flow"]
}
```

Run all listed feature specs serially in the order listed, with one worker and isolated contexts:

```powershell
npm run pipeline -- regression-pipeline
npm run pipeline -- authentication-pipeline
```

The pipeline command validates the named config and its feature specs, runs every configured feature serially with one worker, applies the same environment to every feature, and writes only that pipeline's consolidated report (for example, `reports/regression-pipeline-report.html` or `reports/authentication-pipeline-report.html`). When `add-to-cart-flow` is listed before `checkout-flow`, the pipeline saves the browser storage state after the add-to-cart test and loads it for checkout, so checkout processes the existing cart instead of adding a separate product. Tests still use isolated browser contexts; this handoff carries browser storage state, not a live page. Feature-specific credentials and data are loaded from each feature's data files for that environment; configure the same account details in each feature that needs the account. Each feature remains independently runnable. Consolidated reports include the overall result, environment, duration, each configured feature's test results, failure diagnostics, and screenshots. Each feature also retains its own report at `features/<feature-name>/artifacts/report.html`; that report contains only that feature's results. A pipeline run replaces its named consolidated report and the included feature reports.

Tests run headless by default. To show the browser on Windows PowerShell, set `PW_HEADLESS` to `false` for the test command:

```powershell
$env:PW_HEADLESS = "false"
npm test -- account-settings
Remove-Item Env:PW_HEADLESS
```

### Mail.tm OTP support

Authentication-based flows can use the reusable Mail.tm client in `src/mail-tm.ts` to create a unique temporary mailbox, reuse it for sign-up and login in the same Node.js process, and poll for OTP messages. Mail.tm uses a public API and requires attribution; see [Mail.tm](https://mail.tm/).

```typescript
import { getSharedMailTmMailbox } from '../../src/mail-tm.ts';

const mailbox = await getSharedMailTmMailbox();
await page.getByRole('textbox', { name: 'Email address' }).fill(mailbox.address);
// Submit the action that sends the OTP before waiting.
const otp = await mailbox.waitForOtp({ timeoutMs: 90_000, pollIntervalMs: 2_000 });
await page.getByRole('textbox', { name: 'Verification code' }).fill(otp);
```

`getSharedMailTmMailbox()` returns the same mailbox instance on subsequent calls in that process. The mailbox exposes its account address and inbox methods (`getMessages`, `getMessage`, and `waitForOtp`); `MailTmMailbox.authenticate(address, password)` can authenticate an existing Mail.tm account. OTP emails already consumed by `waitForOtp` are ignored on later waits. The optional `after` timestamp filters earlier messages, while `excludeMessageIds` can exclude an inbox snapshot without relying on clock synchronization. The authentication feature snapshots message IDs before a resend so only newly arriving messages are considered. API failures throw `MailTmApiError`, and an exhausted wait throws `MailTmOtpTimeoutError`.

Optional environment settings are `MAIL_TM_API_URL` (defaults to `https://api.mail.tm`), `MAIL_TM_TIMEOUT_MS` (defaults to 60000), `MAIL_TM_POLL_INTERVAL_MS` (defaults to 2000), and `MAIL_TM_REQUEST_TIMEOUT_MS` (defaults to 15000). Per-call timeout and polling settings can override the wait and poll defaults. Configure them in the ignored root `.env` file if needed; no Mail.tm API key is required.

Run the Mail.tm utility's mocked unit tests as part of `npm run test:unit`.
