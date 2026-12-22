# Recording-to-test conversion standards

When converting a feature recording into Playwright Test files:

- Keep every flow self-contained under `features/<feature-name>/`. Preserve its `recording.ts`, `feature.json`, `spec.spec.ts`, `actions.ts`, `data/`, and `artifacts/` in that folder.
- Generate a standalone Playwright Test spec in `spec.spec.ts` and reusable, typed Playwright actions in `actions.ts`. Use `@playwright/test`; do not add a second test framework or a sample flow.
- Move every value entered or selected during recording into `data/base.json`. Reference those values from the actions; do not leave recorded values embedded in the generated actions. Preserve values exactly, including strings that look numeric.
- For `add-to-cart-flow`, keep the cart product's `productTitle`, `unitPrice`, and `quantity` in `data/base.json`; use them as the product and expected cart details rather than duplicating those values as literals in the flow actions.
- Load test data with `loadFeatureData(import.meta.url)` from `../../src/data.ts`. Use the base data plus the selected environment's partial overrides; do not hard-code environment-specific values in a spec or action.
- Keep environment settings in the root `config/` folder: `config.json` defines `defaultEnvironment`, and `dev.json`, `qa.json`, and `prod.json` define each environment's `baseURL`. Resolve application URLs through the shared environment helper; `APP_BASE_URL` remains an explicit override.
- Support feature overlays beside each `data/base.json` as `dev.json`, `qa.json`, or `prod.json`. Include only actual overrides; recursively merge objects, replace arrays/scalars, and use base values for omitted keys. Do not create empty overlays or invent values. Ask the user for missing environment-specific data when needed.
- `npm run run:feature -- <feature-name> [environment]` and `npm run pipeline -- <pipeline-name> [environment]` accept an environment override. An omitted feature environment uses `TEST_ENV` when set, otherwise `config/config.json`; a named pipeline uses its CLI override, then its own configuration, then the configured default.
- Use relative navigation with Playwright's configured `baseURL` (default `http://localhost:3000`). Prefer role, label, placeholder, and test-id locators; retain recorded selectors only when a user-facing locator is not reliable.
- Assert meaningful user-visible outcomes with `expect`. Avoid fixed sleeps, brittle CSS/XPath selectors, unnecessary fixtures, and unrelated setup.
- Keep each environment data file beside `base.json` in the flow's `data/` directory (for example `data/staging.json`) and include only values changed for that environment.
- Do not overwrite an existing base data file during regeneration; preserve user edits. Do not create example flows or unrecorded test data.
- Validate generated changes with `npm run build` and run the affected flow with `npm test -- <feature-name>`.
- Provide `npm run run:feature -- <feature-name> <environment>` to run every spec in one feature for an explicit environment. Add the npm script and CLI handling, validate the feature and environment names, set `TEST_ENV` only for that run, preserve the shared feature reporter, and leave `npm test` and `npm run pipeline` behavior unchanged.
- Use the framework's shared HTML reporter; do not add per-flow report-generation code or change existing test flows to enable reporting.
- After every feature run, generate one standalone, visually structured `features/<feature-name>/artifacts/report.html` with clear sections/cards and readable details. Include feature name, Passed/Failed execution status, test environment, execution date and time, duration, test/step details, and failure diagnostics when present.
- Capture screenshots for each test attempt and embed relevant screenshots directly in the feature report. Make failed tests and failed steps visually distinct, show their diagnostics, and include their screenshots where available. Report missing or unsupported screenshot attachments rather than silently omitting them.
- Always overwrite the same `artifacts/report.html` for that feature with the latest run; do not create timestamped or additional feature report files. Preserve screenshots/traces and other existing artifacts in that feature's `artifacts/` folder.
- Each named pipeline file `<pipeline-name>.json` contains a matching `name`, an environment, and an ordered list of feature folder names. `npm run pipeline -- <pipeline-name> [environment]` must execute every listed feature spec serially in that order using one worker and the same environment, without bypassing shared data loading and reporting. When `add-to-cart-flow` precedes `checkout-flow`, save browser storage after the cart flow and load it for checkout so the checkout flow processes the existing cart. Keep test contexts isolated; pass state through Playwright storage state rather than a shared live page. Each feature remains independently runnable, and common account details must be configured in each feature's environment data.
- A pipeline run must still generate each feature-level report in that feature's `artifacts/report.html`, containing only that feature's results. It must also replace only its named consolidated report, `reports/<pipeline-name>-report.html`, with a standalone report covering all configured features, overall status/summary, environment, date/time, duration, test and step results, failure diagnostics, and embedded screenshots. Distinguish failed features/tests/steps visually and show available failure screenshots; explicitly report missing or unsupported screenshot attachments.

## AI agent output contract

The configured local agent receives one JSON object on standard input containing `prompt`, `feature`, `recording`, and `recordedValues`. It must write only a JSON object to standard output with this shape:

```json
{"spec":"TypeScript Playwright Test source","actions":"TypeScript action source","baseData":{}}
```

`actions` must export `performRecordedActions(page, data)` with Playwright `Page` and `TestData` types imported from `../../src/data.ts` or `@playwright/test`. `spec` must call `loadFeatureData(import.meta.url)` and invoke those actions. Include every captured value from `recordedValues` in `baseData` without alteration. Do not include Markdown fences or other output around the JSON.
