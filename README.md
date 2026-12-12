# Playwright AI test automation framework

Record a browser flow against `http://localhost:3000/`, ask a configured local AI agent to convert it into Playwright Test TypeScript, and run one feature or all generated specs. Each flow stays in its own `features/<feature-name>/` folder. No example flows or test data are included.

## Setup

Requirements: Node.js 22.18+ and npm. Start the application at `http://localhost:3000/`, then install the project and Chromium:

```powershell
npm install
npx playwright install chromium
```

Optional settings can be placed in a root `.env` file (it is git-ignored): `APP_BASE_URL` changes the application URL; `TEST_ENV` chooses an environment-data overlay. The defaults are `http://localhost:3000` and `local`.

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

For another environment, create only the values that differ from `data/base.json`, in a file beside it, such as `features/account-settings/data/staging.json`. Nested objects are merged recursively; arrays and scalar values replace the base value. Select the overlay by setting `TEST_ENV` (for example, `$env:TEST_ENV = "staging"` in PowerShell) or through `.env`. If the selected overlay is absent, base values are used. No environment files or extra test data are generated automatically.

## Build and run

```powershell
npm run build
npm run test:unit
npm test -- account-settings/spec.spec.ts
npm test -- account-settings
npm run run:feature -- account-settings base
npm test
npm run pipeline
```

`npm run build` type-checks the framework and all recordings/generated TypeScript files. `npm run test:unit` checks data overlays and report rendering. Run one spec by its feature-relative path, all specs in one feature by its feature name, or every generated spec with `npm test`. To run all specs in one feature while explicitly selecting its environment, use `npm run run:feature -- <feature-name> <environment>` (for example, `npm run run:feature -- checkout-flow base`). The command validates the feature and environment, sets `TEST_ENV` for that run, and leaves other feature runs unaffected. Test output, traces, and screenshots are written under that feature's `artifacts/test-results/` folder. Each feature run also writes a self-contained HTML report to `features/<feature-name>/artifacts/report.html`, embedding screenshots and replacing the previous report for that feature. Reports include execution status, environment, date/time, duration, test and step details, and any failure diagnostics. If there are no generated specs, the runner prints the recording command and exits without creating a sample flow.

### Run a configured pipeline

Edit the root `pipeline.json` to list feature folder names and the environment whose data overlays should be used:

```json
{
  "environment": "base",
  "features": ["add-to-cart-flow", "checkout-flow"]
}
```

Run all listed feature specs serially in the order listed, in a single Playwright execution:

```powershell
npm run pipeline
```

The pipeline command validates each feature and its generated specs, runs with one worker to preserve the configured order, applies the same environment as `TEST_ENV` to every feature, and writes/replaces `reports/pipeline-report.html`. When `add-to-cart-flow` is listed before `checkout-flow`, the pipeline saves the browser storage state after the add-to-cart test and loads it for checkout, so checkout processes the existing cart instead of adding a separate product. Tests still use isolated browser contexts; this handoff carries browser storage state, not a live page. Feature-specific credentials and data are loaded from each feature's data files for that environment; configure the same account details in each feature that needs the account. Each feature remains independently runnable. The consolidated report includes the overall result, environment, duration, each configured feature's test results, failure diagnostics, and screenshots. Each feature also retains its own report at `features/<feature-name>/artifacts/report.html`; that report contains only that feature's results. Both report paths are overwritten by the next corresponding run.

Tests run headless by default. To show the browser on Windows PowerShell, set `PW_HEADLESS` to `false` for the test command:

```powershell
$env:PW_HEADLESS = "false"
npm test -- account-settings
Remove-Item Env:PW_HEADLESS
```
