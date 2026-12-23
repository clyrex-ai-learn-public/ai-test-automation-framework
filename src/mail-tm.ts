import { randomBytes, randomUUID } from 'node:crypto';

const DEFAULT_API_URL = 'https://api.mail.tm';
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_POLL_INTERVAL_MS = 2_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_OTP_PATTERN = /\b(\d{4,8})\b/;

export interface MailTmClientOptions {
  apiUrl?: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
  requestTimeoutMs?: number;
  fetcher?: typeof fetch;
}

export interface WaitForOtpOptions {
  timeoutMs?: number;
  pollIntervalMs?: number;
  pattern?: RegExp;
  after?: Date;
  excludeMessageIds?: ReadonlySet<string>;
}

export interface MailTmAccountDetails {
  id?: string;
  address: string;
}

interface MailTmDomain {
  domain: string;
  isActive: boolean;
}

export interface MailTmMessageSummary {
  id: string;
  subject?: string;
  intro?: string;
  createdAt?: string;
}

export interface MailTmMessage extends MailTmMessageSummary {
  text?: string;
  html?: string | string[];
}

interface MailTmTokenResponse {
  id?: string;
  token: string;
}

export class MailTmApiError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'MailTmApiError';
  }
}

export class MailTmOtpTimeoutError extends Error {
  constructor(address: string, timeoutMs: number) {
    super(`No OTP email arrived in ${timeoutMs} ms for ${address}.`);
    this.name = 'MailTmOtpTimeoutError';
  }
}

function positiveInteger(value: number | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isSafeInteger(value) || value <= 0 || value > 2_147_483_647) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return value;
}

function configuredPositiveInteger(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > 2_147_483_647) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return parsed;
}

function asObject(value: unknown, description: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new MailTmApiError(`Mail.tm returned an invalid ${description}.`);
  }
  return value as Record<string, unknown>;
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new MailTmApiError(`Mail.tm response is missing a valid '${field}'.`);
  }
  return value;
}

function parsePage<T>(value: unknown, description: string, parseItem: (item: unknown) => T): T[] {
  const members = Array.isArray(value) ? value : asObject(value, description)['hydra:member'];
  if (!Array.isArray(members)) {
    throw new MailTmApiError(`Mail.tm returned an invalid ${description} list.`);
  }
  return members.map(parseItem);
}

function parseDomain(value: unknown): MailTmDomain {
  const domain = asObject(value, 'domain');
  return {
    domain: requiredString(domain.domain, 'domain'),
    isActive: domain.isActive === true,
  };
}

function parseAccount(value: unknown): MailTmAccountDetails {
  const account = asObject(value, 'account');
  return {
    id: requiredString(account.id, 'id'),
    address: requiredString(account.address, 'address'),
  };
}

function parseToken(value: unknown): MailTmTokenResponse {
  const response = asObject(value, 'token response');
  return {
    ...(typeof response.id === 'string' ? { id: response.id } : {}),
    token: requiredString(response.token, 'token'),
  };
}

function parseMessageSummary(value: unknown): MailTmMessageSummary {
  const message = asObject(value, 'message');
  const summary: MailTmMessageSummary = { id: requiredString(message.id, 'message id') };
  if (typeof message.subject === 'string') summary.subject = message.subject;
  if (typeof message.intro === 'string') summary.intro = message.intro;
  if (typeof message.createdAt === 'string') summary.createdAt = message.createdAt;
  return summary;
}

function parseMessage(value: unknown): MailTmMessage {
  const message = asObject(value, 'message');
  const summary = parseMessageSummary(message);
  const detail: MailTmMessage = { ...summary };
  if (typeof message.text === 'string') detail.text = message.text;
  if (typeof message.html === 'string' ||
    (Array.isArray(message.html) && message.html.every((item) => typeof item === 'string'))) {
    detail.html = message.html as string | string[];
  }
  return detail;
}

function extractMessageContent(message: MailTmMessage): string {
  const html = Array.isArray(message.html) ? message.html.join('\n') : message.html ?? '';
  return [message.subject, message.intro, message.text, html].filter(Boolean).join('\n');
}

export function extractOtp(content: string, pattern: RegExp = DEFAULT_OTP_PATTERN): string | undefined {
  const flags = pattern.flags.replace(/[gy]/g, '');
  const match = new RegExp(pattern.source, flags).exec(content);
  return match?.[1] ?? match?.[0];
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function requestJson(
  apiUrl: URL,
  fetcher: typeof fetch,
  path: string,
  init: RequestInit,
  token?: string,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
): Promise<unknown> {
  const url = new URL(path.replace(/^\//, ''), apiUrl);
  const headers = new Headers(init.headers);
  headers.set('accept', 'application/json');
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (init.body !== undefined) headers.set('content-type', 'application/json');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(url, { ...init, headers, signal: init.signal ?? controller.signal });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new MailTmApiError(
        `Mail.tm request ${init.method ?? 'GET'} ${url.pathname} failed with HTTP ${response.status}` +
          (detail ? `: ${detail}` : '.'),
      );
    }
    try {
      return await response.json() as unknown;
    } catch (error) {
      throw new MailTmApiError(`Mail.tm returned invalid JSON for ${url.pathname}.`, { cause: error });
    }
  } catch (error) {
    if (error instanceof MailTmApiError) throw error;
    throw new MailTmApiError(
      `Mail.tm request ${init.method ?? 'GET'} ${url.pathname} failed: ${error instanceof Error ? error.message : String(error)}.`,
      { cause: error },
    );
  } finally {
    clearTimeout(timer);
  }
}

export class MailTmMailbox {
  readonly account: MailTmAccountDetails;
  readonly address: string;

  private readonly token: string;
  private readonly apiUrl: URL;
  private readonly timeoutMs: number;
  private readonly pollIntervalMs: number;
  private readonly requestTimeoutMs: number;
  private readonly fetcher: typeof fetch;
  private readonly consumedMessages = new Set<string>();

  private constructor(
    account: MailTmAccountDetails,
    token: string,
    apiUrl: URL,
    timeoutMs: number,
    pollIntervalMs: number,
    requestTimeoutMs: number,
    fetcher: typeof fetch,
  ) {
    this.account = Object.freeze(account);
    this.address = account.address;
    this.token = token;
    this.apiUrl = apiUrl;
    this.timeoutMs = timeoutMs;
    this.pollIntervalMs = pollIntervalMs;
    this.requestTimeoutMs = requestTimeoutMs;
    this.fetcher = fetcher;
  }

  static async create(options: MailTmClientOptions = {}): Promise<MailTmMailbox> {
    const client = MailTmMailbox.createClient(options);
    const domains = await client.request('/domains?page=1', { method: 'GET' });
    const availableDomains = parsePage(domains, 'domain', parseDomain).filter((domain) => domain.isActive);
    if (availableDomains.length === 0) {
      throw new MailTmApiError('Mail.tm returned no active email domains.');
    }

    const selectedDomain = availableDomains[Math.floor(Math.random() * availableDomains.length)];
    const address = `pw-${randomUUID().replace(/-/g, '')}@${selectedDomain.domain}`;
    const password = randomBytes(24).toString('base64url');
    const accountResponse = await client.request('/accounts', {
      method: 'POST',
      body: JSON.stringify({ address, password }),
    });
    const account = parseAccount(accountResponse);
    const tokenResponse = await client.request('/token', {
      method: 'POST',
      body: JSON.stringify({ address: account.address, password }),
    });
    const { token } = parseToken(tokenResponse);

    return new MailTmMailbox(
      account,
      token,
      client.apiUrl,
      client.timeoutMs,
      client.pollIntervalMs,
      client.requestTimeoutMs,
      client.fetcher,
    );
  }

  static async authenticate(
    address: string,
    password: string,
    options: MailTmClientOptions = {},
  ): Promise<MailTmMailbox> {
    if (!address.trim() || !password) {
      throw new Error('A Mail.tm address and password are required for authentication.');
    }
    const client = MailTmMailbox.createClient(options);
    const tokenResponse = await client.request('/token', {
      method: 'POST',
      body: JSON.stringify({ address, password }),
    });
    const tokenDetails = parseToken(tokenResponse);
    return new MailTmMailbox(
      { id: tokenDetails.id, address },
      tokenDetails.token,
      client.apiUrl,
      client.timeoutMs,
      client.pollIntervalMs,
      client.requestTimeoutMs,
      client.fetcher,
    );
  }

  async getMessages(timeoutMs?: number): Promise<MailTmMessageSummary[]> {
    const response = await this.request('/messages?page=1', {}, timeoutMs);
    return parsePage(response, 'message', parseMessageSummary);
  }

  async getMessage(id: string, timeoutMs?: number): Promise<MailTmMessage> {
    if (!id.trim()) throw new Error('A Mail.tm message id is required.');
    const response = await this.request(`/messages/${encodeURIComponent(id)}`, {}, timeoutMs);
    return parseMessage(response);
  }

  async waitForOtp(options: WaitForOtpOptions = {}): Promise<string> {
    const timeoutMs = positiveInteger(options.timeoutMs, 'timeoutMs') ?? this.timeoutMs;
    const pollIntervalMs = positiveInteger(options.pollIntervalMs, 'pollIntervalMs') ?? this.pollIntervalMs;
    const pattern = options.pattern ?? DEFAULT_OTP_PATTERN;
    const deadline = Date.now() + timeoutMs;

    do {
      try {
        const messages = await this.getMessages(Math.max(1, deadline - Date.now()));
        for (const summary of messages) {
          if (this.consumedMessages.has(summary.id) || options.excludeMessageIds?.has(summary.id)) continue;
          if (options.after) {
            const createdAt = summary.createdAt ? Date.parse(summary.createdAt) : Number.NaN;
            if (!Number.isFinite(createdAt) || createdAt < options.after.getTime()) continue;
          }
          const remainingMs = deadline - Date.now();
          if (remainingMs <= 0) break;
          const message = await this.getMessage(summary.id, remainingMs);
          const otp = extractOtp(extractMessageContent(message), pattern);
          if (otp) {
            this.consumedMessages.add(summary.id);
            return otp;
          }
        }
      } catch (error) {
        if (Date.now() >= deadline) throw new MailTmOtpTimeoutError(this.address, timeoutMs);
        throw error;
      }

      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) break;
      await sleep(Math.min(pollIntervalMs, remainingMs));
    } while (Date.now() < deadline);

    throw new MailTmOtpTimeoutError(this.address, timeoutMs);
  }

  private static createClient(options: MailTmClientOptions): {
    apiUrl: URL;
    timeoutMs: number;
    pollIntervalMs: number;
    requestTimeoutMs: number;
    fetcher: typeof fetch;
    request: (path: string, init: RequestInit) => Promise<unknown>;
  } {
    const apiUrlValue = options.apiUrl ?? process.env.MAIL_TM_API_URL ?? DEFAULT_API_URL;
    let apiUrl: URL;
    try {
      apiUrl = new URL(apiUrlValue);
    } catch (error) {
      throw new Error('MAIL_TM_API_URL must be a valid HTTP or HTTPS URL.', { cause: error });
    }
    if ((apiUrl.protocol !== 'http:' && apiUrl.protocol !== 'https:') || apiUrl.search || apiUrl.hash ||
      apiUrl.username || apiUrl.password) {
      throw new Error('MAIL_TM_API_URL must be a valid HTTP or HTTPS URL without query or fragment.');
    }
    apiUrl.pathname = `${apiUrl.pathname.replace(/\/$/, '')}/`;

    const timeoutMs = positiveInteger(options.timeoutMs, 'timeoutMs') ??
      configuredPositiveInteger(process.env.MAIL_TM_TIMEOUT_MS, DEFAULT_TIMEOUT_MS, 'MAIL_TM_TIMEOUT_MS');
    const pollIntervalMs = positiveInteger(options.pollIntervalMs, 'pollIntervalMs') ??
      configuredPositiveInteger(process.env.MAIL_TM_POLL_INTERVAL_MS, DEFAULT_POLL_INTERVAL_MS, 'MAIL_TM_POLL_INTERVAL_MS');
    const requestTimeoutMs = positiveInteger(options.requestTimeoutMs, 'requestTimeoutMs') ??
      configuredPositiveInteger(process.env.MAIL_TM_REQUEST_TIMEOUT_MS, DEFAULT_REQUEST_TIMEOUT_MS, 'MAIL_TM_REQUEST_TIMEOUT_MS');
    const fetcher = options.fetcher ?? fetch;

    return {
      apiUrl,
      timeoutMs,
      pollIntervalMs,
      requestTimeoutMs,
      fetcher,
      request: (path, init) => requestJson(apiUrl, fetcher, path, init, undefined, requestTimeoutMs),
    };
  }

  private async request(path: string, init: RequestInit = {}, timeoutMs = this.requestTimeoutMs): Promise<unknown> {
    return requestJson(this.apiUrl, this.fetcher, path, init, this.token, timeoutMs);
  }
}

let sharedMailboxPromise: Promise<MailTmMailbox> | undefined;

export function getSharedMailTmMailbox(options: MailTmClientOptions = {}): Promise<MailTmMailbox> {
  if (!sharedMailboxPromise) {
    sharedMailboxPromise = MailTmMailbox.create(options).catch((error: unknown) => {
      sharedMailboxPromise = undefined;
      throw error;
    });
  }
  return sharedMailboxPromise;
}
