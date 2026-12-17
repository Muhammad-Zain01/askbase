// How the window talks to the FastAPI backend: every response is checked against its schema, and every failure
// becomes an ApiError whose message can be shown to the person as is.
import type {z} from 'zod';

export class ApiError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

// The signed-in layout rechecks its session if a protected request loses authorization.
export const sessionEvents = new EventTarget();

const UNREACHABLE = 'Cannot reach the API. Check your connection and the service status before trying again.';

const INVALID_RESPONSE = 'The API sent a response this app does not understand. Check the result before retrying.';

export function readableMessage(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const message = value.trim();
  if (message && !/\b(?:undefined|NaN)\b|\[object Object\]/.test(message)) return message;
}

async function readBody(response: Response, signal?: AbortSignal): Promise<unknown> {
  try {
    const body: unknown = await response.json();
    signal?.throwIfAborted();
    return body;
  } catch (error) {
    signal?.throwIfAborted();
    if (isAbort(error)) throw error;
    // Malformed JSON is distinct from a valid nullable result.
    return undefined;
  }
}

/**
 * The message to show for a failed response. FastAPI sends `{detail: "..."}` for handled errors and
 * `{detail: [{msg: "..."}]}` for validation errors; anything else gets a message based on the status.
 */
export function describeFailure(status: number, body: unknown): string {
  const detail = typeof body === 'object' && body !== null && 'detail' in body ? body.detail : undefined;
  const message = readableMessage(detail);
  if (message) return message;
  if (Array.isArray(detail)) {
    const first: unknown = detail[0];
    if (typeof first === 'object' && first !== null && 'msg' in first && typeof first.msg === 'string') {
      const validation = readableMessage(first.msg.replace(/^Value error, /, ''));
      if (validation) return validation;
    }
  }
  // The dev server's proxy answers 5xx with no JSON body when the backend is down.
  if (status >= 500 && body == null) return UNREACHABLE;
  return `The request failed (HTTP ${status}). Try again.`;
}

export async function call(path: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, {...init, signal});
  } catch (error) {
    signal?.throwIfAborted();
    if (isAbort(error)) throw error;
    throw new ApiError(UNREACHABLE);
  }
  signal?.throwIfAborted();
  if (response.status === 401 && (path.startsWith('/api/v1/orgs') || path === '/api/v1/auth/activity' || path === '/api/v1/auth/password')) {
    sessionEvents.dispatchEvent(new Event('unauthorized'));
  }
  if (!response.ok) {
    const body: unknown = await readBody(response, signal);
    throw new ApiError(describeFailure(response.status, body), response.status);
  }
  return response;
}

/** Sends a request and returns its JSON body, checked against `schema`. */
export async function request<T>(path: string, init: RequestInit, schema: z.ZodType<T, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await call(path, init, signal);
  const body: unknown = await readBody(response, signal);
  if (body === undefined) throw new ApiError(INVALID_RESPONSE, response.status);
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiError(INVALID_RESPONSE, response.status);
  return parsed.data;
}

/** Sends a request whose success has no body (204 No Content). */
export async function requestNoContent(path: string, init: RequestInit, signal?: AbortSignal): Promise<void> {
  const response = await call(path, init, signal);
  if (response.status !== 204) throw new ApiError(INVALID_RESPONSE, response.status);
}

/** The URL prefix of one organization's data. Everything an organization owns is reached through it. */
export const orgBase = (orgId: string) => `/api/v1/orgs/${encodeURIComponent(orgId)}`;

/** A JSON request body with its header. */
export function json(method: 'POST' | 'PATCH' | 'PUT', body: unknown): RequestInit {
  return {method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)};
}

/** A message for any error, for places that catch more than ApiError. */
export function errorMessage(error: unknown): string {
  return (error instanceof Error ? readableMessage(error.message) : undefined) ?? 'Something went wrong. Try again.';
}

/** True when a request was cancelled on purpose (a newer one replaced it, or the screen closed). */
export function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}
