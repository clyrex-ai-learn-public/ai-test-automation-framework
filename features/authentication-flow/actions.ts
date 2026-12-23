import { expect, test, type Locator, type Page } from '@playwright/test';
import type { TestData } from '../../src/data.ts';
import { getSharedMailTmMailbox, MailTmOtpTimeoutError, type MailTmMailbox } from '../../src/mail-tm.ts';

const OTP_LABEL = /verification|one.time|otp|code/i;
const OTP_SUBMIT_LABEL = /^(verify|confirm|continue|sign in|complete|submit|next)\b/i;
const AUTH_ERROR_TEXT = /error|failed|invalid|unable|could not|couldn't|cannot|try again|expired|not found|incorrect|please wait/i;
const DEFAULT_OTP_WAIT_TIMEOUT_MS = 120_000;
const LOGIN_OTP_COOLDOWN_MS = 60_000;
const REGISTRATION_RESEND_DELAY_MS = 30_000;

async function navigateToSignIn(page: Page): Promise<void> {
  await page.goto('/');
  const signInLink = page.getByRole('banner').getByRole('link', { name: /sign in/i });
  if (await signInLink.count() > 0) {
    await signInLink.click();
  } else {
    await page.goto('/login');
  }
  await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible();
}

async function visibleAuthError(page: Page, phase: string): Promise<void> {
  const alert = page.getByRole('alert').filter({ hasText: AUTH_ERROR_TEXT }).first();
  if (await alert.isVisible()) {
    throw new Error(`${phase} failed: ${(await alert.innerText()).trim()}`);
  }
}

async function requestOtp(page: Page, address: string, phase: string): Promise<void> {
  await page.getByRole('button', { name: /login via otp/i }).click();
  await page.getByRole('textbox', { name: 'Email address' }).fill(address);
  await page.getByRole('button', { name: /^next\b/i }).click();

  const labeledOtp = page.getByRole('textbox', { name: OTP_LABEL });
  const oneTimeCode = page.locator('input[autocomplete="one-time-code"]:visible');
  const numericInputs = page.locator('input[inputmode="numeric"]:visible');
  const errorAlert = page.getByRole('alert').filter({ hasText: AUTH_ERROR_TEXT });
  const prompt = labeledOtp.or(oneTimeCode).or(numericInputs).or(errorAlert).first();
  await expect(prompt).toBeVisible({ timeout: 30_000 });
  await visibleAuthError(page, phase);
}

async function resendOtpAndWait(
  page: Page,
  mailbox: MailTmMailbox,
  phase: string,
  timeoutMs: number,
): Promise<string> {
  const existingMessageIds = new Set((await mailbox.getMessages()).map((message) => message.id));
  await page.getByRole('button', { name: /resend otp/i }).click();
  await visibleAuthError(page, phase);
  return mailbox.waitForOtp({ timeoutMs, excludeMessageIds: existingMessageIds });
}

async function fillOtp(page: Page, otp: string): Promise<void> {
  const labeledFields = page.getByRole('textbox', { name: OTP_LABEL });
  const oneTimeCodeFields = page.locator('input[autocomplete="one-time-code"]:visible');
  const numericFields = page.locator('input[inputmode="numeric"]:visible');
  const inputGroups: Locator[] = [labeledFields, oneTimeCodeFields, numericFields];

  for (const fields of inputGroups) {
    const count = await fields.count();
    if (count === 1) {
      await fields.fill(otp);
      return;
    }
    if (count === otp.length) {
      for (let index = 0; index < otp.length; index += 1) {
        await fields.nth(index).fill(otp[index]!);
      }
      return;
    }
  }

  throw new Error('The OTP verification form did not expose one code field or one field per OTP digit.');
}

async function waitForOtpWithResend(
  page: Page,
  mailbox: MailTmMailbox,
  phase: string,
  timeoutMs: number,
  resendReady: Promise<boolean>,
): Promise<string> {
  const attemptTimeoutMs = Math.max(1, Math.ceil(timeoutMs / 2));
  try {
    return await mailbox.waitForOtp({ timeoutMs: attemptTimeoutMs });
  } catch (error) {
    if (!(error instanceof MailTmOtpTimeoutError)) throw error;

    if (!(await resendReady)) throw error;
    return resendOtpAndWait(page, mailbox, `${phase} resend`, attemptTimeoutMs);
  }
}

async function waitForOtpThenResend(
  page: Page,
  mailbox: MailTmMailbox,
  phase: string,
  timeoutMs: number,
  delayMs: number,
): Promise<string> {
  try {
    await mailbox.waitForOtp({ timeoutMs });
  } catch (error) {
    if (!(error instanceof MailTmOtpTimeoutError)) throw error;

    await expect(page.getByRole('button', { name: /resend otp/i })).toBeEnabled({ timeout: timeoutMs });
    await resendOtpAndWait(page, mailbox, `${phase} initial resend`, timeoutMs);
  }

  await page.waitForTimeout(delayMs);
  await expect(page.getByRole('button', { name: /resend otp/i })).toBeEnabled({ timeout: timeoutMs });
  return resendOtpAndWait(page, mailbox, `${phase} resend`, timeoutMs);
}

async function completeOtp(
  page: Page,
  mailbox: MailTmMailbox,
  phase: string,
  timeoutMs: number,
  options: { resendAfterInitialOtpDelayMs?: number } = {},
): Promise<void> {
  const resendDelayMs = options.resendAfterInitialOtpDelayMs;
  const otp = resendDelayMs === undefined
    ? await waitForOtpWithResend(
      page,
      mailbox,
      phase,
      timeoutMs,
      expect(page.getByRole('button', { name: /resend otp/i }))
        .toBeEnabled({ timeout: timeoutMs })
        .then(() => true, () => false),
    )
    : await test.step('Wait for the first OTP, pause 30 seconds, and resend it', () =>
      waitForOtpThenResend(page, mailbox, phase, timeoutMs, resendDelayMs));
  await fillOtp(page, otp);

  const submit = page.getByRole('button', { name: OTP_SUBMIT_LABEL }).last();
  if (await submit.count() > 0) {
    await submit.click();
  }

  const ordersHeading = page.getByRole('heading', { name: 'Your orders.' });
  const authError = page.getByRole('alert').filter({ hasText: AUTH_ERROR_TEXT });
  await expect(ordersHeading.or(authError).first()).toBeVisible({ timeout: 30_000 });
  await visibleAuthError(page, phase);
  await expect(page).toHaveURL(/\/orders\/?(?:[?#].*)?$/, { timeout: 5_000 });
  await expect(ordersHeading).toBeVisible();
}

async function completePasswordLogin(page: Page, data: TestData): Promise<void> {
  await page.getByRole('textbox', { name: 'Email address' }).fill(stringValue(data, 'accountEmail'));
  await page.getByRole('textbox', { name: 'Password' }).fill(stringValue(data, 'accountPassword'));
  await page.getByRole('button', { name: 'Sign in →' }).click();

  const ordersHeading = page.getByRole('heading', { name: 'Your orders.' });
  const authError = page.getByRole('alert').filter({ hasText: AUTH_ERROR_TEXT });
  await expect(ordersHeading.or(authError).first()).toBeVisible({ timeout: 30_000 });
  await visibleAuthError(page, 'Password sign-in');
  await expect(page).toHaveURL(/\/orders\/?(?:[?#].*)?$/, { timeout: 5_000 });
  await expect(ordersHeading).toBeVisible();
}

function stringValue(data: TestData, key: string): string {
  const value = data[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Expected '${key}' to be a non-empty string in feature test data.`);
  }
  return value;
}

export async function performRecordedActions(page: Page, data: TestData): Promise<void> {
  await navigateToSignIn(page);
  if (await page.getByRole('button', { name: /login via otp/i }).count() === 0) {
    await test.step('Sign in with the production account credentials', () => completePasswordLogin(page, data));
    return;
  }

  const otpTimeoutMs = process.env.MAIL_TM_TIMEOUT_MS === undefined
    ? DEFAULT_OTP_WAIT_TIMEOUT_MS
    : Number(process.env.MAIL_TM_TIMEOUT_MS);
  const mailbox = await getSharedMailTmMailbox({ timeoutMs: otpTimeoutMs });

  await test.step('Register with a fresh OTP resent after the first code arrives', async () => {
    await requestOtp(page, mailbox.address, 'Registration');
    await completeOtp(page, mailbox, 'Registration verification', otpTimeoutMs, {
      resendAfterInitialOtpDelayMs: REGISTRATION_RESEND_DELAY_MS,
    });
  });

  await test.step('Sign out before testing the returning-user login', async () => {
    await page.context().clearCookies();
    await navigateToSignIn(page);
  });

  await test.step('Log in with the same address and a fresh OTP', async () => {
    await page.waitForTimeout(LOGIN_OTP_COOLDOWN_MS);
    await requestOtp(page, mailbox.address, 'Login');
    await completeOtp(page, mailbox, 'Login verification', otpTimeoutMs);
  });
}
