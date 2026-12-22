import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  extractOtp,
  getSharedMailTmMailbox,
  MailTmApiError,
  MailTmMailbox,
  MailTmOtpTimeoutError,
} from './mail-tm.ts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test('creates one shared account, authenticates, polls its inbox, and extracts an OTP', async () => {
  let messagePolls = 0;
  const calls: Array<{ url: URL; init: RequestInit }> = [];
  const fetcher: typeof fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    calls.push({ url, init });
    if (url.pathname === '/domains') {
      return jsonResponse([{ domain: 'mail.example.test', isActive: true }]);
    }
    if (url.pathname === '/accounts') {
      const body = JSON.parse(String(init.body)) as { address: string };
      return jsonResponse({ id: 'account-1', address: body.address });
    }
    if (url.pathname === '/token') return jsonResponse({ id: 'account-1', token: 'test-token' });
    if (url.pathname === '/messages') {
      messagePolls += 1;
      if (messagePolls === 1) {
        return jsonResponse([{ id: 'old-message', createdAt: '2024-12-31T23:59:59Z' }]);
      }
      return jsonResponse(messagePolls < 3 ? [] : [{
        id: 'message-1',
        subject: 'Your verification code',
        createdAt: '2025-01-01T00:00:01Z',
      }]);
    }
    if (url.pathname === '/messages/message-1') {
      return jsonResponse({ id: 'message-1', text: 'Use verification code 741205 to continue.' });
    }
    return jsonResponse({ detail: 'Not found' }, 404);
  };

  const [mailbox, sameMailbox] = await Promise.all([
    getSharedMailTmMailbox({ apiUrl: 'https://mail.example.test', fetcher, timeoutMs: 500, pollIntervalMs: 1 }),
    getSharedMailTmMailbox(),
  ]);

  assert.strictEqual(sameMailbox, mailbox);
  assert.match(mailbox.address, /^pw-[0-9a-f]{32}@mail\.example\.test$/);
  assert.deepEqual(mailbox.account, { id: 'account-1', address: mailbox.address });
  assert.equal(await mailbox.waitForOtp({ after: new Date('2025-01-01T00:00:00Z') }), '741205');
  assert.ok(calls.filter(({ url }) => url.pathname.startsWith('/messages')).every(({ init }) =>
    new Headers(init.headers).get('authorization') === 'Bearer test-token'));
  assert.ok(messagePolls >= 3);
});

test('authenticates to an existing Mail.tm account', async () => {
  const fetcher: typeof fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname === '/token') return jsonResponse({ id: 'account-2', token: 'existing-token' });
    return jsonResponse({ 'hydra:member': [] });
  };
  const mailbox = await MailTmMailbox.authenticate('existing@mail.example.test', 'secret', {
    apiUrl: 'https://mail.example.test',
    fetcher,
  });

  assert.equal(mailbox.address, 'existing@mail.example.test');
  assert.equal((await mailbox.getMessages()).length, 0);
});

test('reports API errors and OTP timeout explicitly', async () => {
  const failingFetcher: typeof fetch = async () => jsonResponse({ detail: 'rate limited' }, 429);
  await assert.rejects(
    MailTmMailbox.create({ apiUrl: 'https://mail.example.test', fetcher: failingFetcher }),
    (error: unknown) => error instanceof MailTmApiError && /HTTP 429/.test(error.message),
  );

  const fetcher: typeof fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname === '/domains') {
      return jsonResponse({ 'hydra:member': [{ domain: 'mail.example.test', isActive: true }] });
    }
    if (url.pathname === '/accounts') {
      const address = JSON.parse(String(init.body ?? '{}')) as { address?: string };
      return jsonResponse({ id: 'account-3', address: address.address ?? 'created@mail.example.test' });
    }
    if (url.pathname === '/token') return jsonResponse({ token: 'timeout-token' });
    return jsonResponse({ 'hydra:member': [] });
  };
  const mailbox = await MailTmMailbox.create({
    apiUrl: 'https://mail.example.test',
    fetcher,
    timeoutMs: 10,
    pollIntervalMs: 1,
  });
  await assert.rejects(mailbox.waitForOtp(), (error: unknown) =>
    error instanceof MailTmOtpTimeoutError && error.message.includes(mailbox.address));
});

test('bounds inbox requests by the configured OTP wait timeout', async () => {
  const fetcher: typeof fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname === '/domains') {
      return jsonResponse({ 'hydra:member': [{ domain: 'mail.example.test', isActive: true }] });
    }
    if (url.pathname === '/accounts') {
      const body = JSON.parse(String(init.body)) as { address: string };
      return jsonResponse({ id: 'account-4', address: body.address });
    }
    if (url.pathname === '/token') return jsonResponse({ token: 'slow-inbox-token' });
    return new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    });
  };
  const mailbox = await MailTmMailbox.create({ apiUrl: 'https://mail.example.test', fetcher });
  await assert.rejects(mailbox.waitForOtp({ timeoutMs: 10 }), MailTmOtpTimeoutError);
});

test('finds a post-resend OTP by message ID despite a stale server timestamp', async () => {
  const detailedMessages: string[] = [];
  const fetcher: typeof fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname === '/domains') {
      return jsonResponse({ 'hydra:member': [{ domain: 'mail.example.test', isActive: true }] });
    }
    if (url.pathname === '/accounts') {
      const body = JSON.parse(String(init.body)) as { address: string };
      return jsonResponse({ id: 'account-resend', address: body.address });
    }
    if (url.pathname === '/token') return jsonResponse({ token: 'resend-token' });
    if (url.pathname === '/messages') {
      return jsonResponse({ 'hydra:member': [
        { id: 'old-message', createdAt: '2025-01-01T00:00:00Z' },
        { id: 'resent-message', createdAt: '2025-01-01T00:00:00Z' },
      ] });
    }
    if (url.pathname.startsWith('/messages/')) {
      const id = decodeURIComponent(url.pathname.split('/').pop() ?? '');
      detailedMessages.push(id);
      return jsonResponse({ id, text: 'Your verification code is 741205.' });
    }
    return jsonResponse({ detail: 'Not found' }, 404);
  };

  const mailbox = await MailTmMailbox.create({
    apiUrl: 'https://mail.example.test',
    fetcher,
    timeoutMs: 1_000,
    pollIntervalMs: 1,
  });

  assert.equal(await mailbox.waitForOtp({ excludeMessageIds: new Set(['old-message']) }), '741205');
  assert.deepEqual(detailedMessages, ['resent-message']);
});

test('retries a message whose details do not contain the OTP yet', async () => {
  let detailRequests = 0;
  const fetcher: typeof fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname === '/domains') {
      return jsonResponse({ 'hydra:member': [{ domain: 'mail.example.test', isActive: true }] });
    }
    if (url.pathname === '/accounts') {
      const body = JSON.parse(String(init.body)) as { address: string };
      return jsonResponse({ id: 'account-delayed', address: body.address });
    }
    if (url.pathname === '/token') return jsonResponse({ token: 'delayed-token' });
    if (url.pathname === '/messages') {
      return jsonResponse({ 'hydra:member': [{ id: 'delayed-message', createdAt: '2025-01-01T00:00:01Z' }] });
    }
    if (url.pathname === '/messages/delayed-message') {
      detailRequests += 1;
      return jsonResponse({
        id: 'delayed-message',
        text: detailRequests === 1 ? 'Your verification email is being prepared.' : 'Your code is 741205.',
      });
    }
    return jsonResponse({ detail: 'Not found' }, 404);
  };

  const mailbox = await MailTmMailbox.create({
    apiUrl: 'https://mail.example.test',
    fetcher,
    timeoutMs: 1_000,
    pollIntervalMs: 1,
  });

  assert.equal(await mailbox.waitForOtp(), '741205');
  assert.ok(detailRequests >= 2);
});

test('extracts OTPs with a caller-supplied pattern', () => {
  assert.equal(extractOtp('Temporary passcode: AB-1234', /AB-(\d{4})/), '1234');
  assert.equal(extractOtp('No code in this email'), undefined);
});
