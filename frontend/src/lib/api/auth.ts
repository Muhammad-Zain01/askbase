import {z} from 'zod';
import type {OrganizationSetup} from './setup';
import {json, request, requestNoContent} from './http';

const UserSchema = z.object({id: z.string(), email: z.string(), name: z.string()});
export type User = z.output<typeof UserSchema>;

const StatusSchema = z.object({setup_required: z.boolean(), user: UserSchema.nullable()}).transform((status) => ({setupRequired: status.setup_required, user: status.user}));
export type AuthStatus = z.output<typeof StatusSchema>;

const SignInSchema = z
  .object({success: z.boolean(), outcome: z.enum(['signed_in', 'bad_password', 'unknown_email', 'too_many_attempts']), address: z.string(), created_at: z.string()})
  .transform((event) => ({success: event.success, outcome: event.outcome, address: event.address, createdAt: event.created_at}));
export type SignIn = z.output<typeof SignInSchema>;

/** Limits from backend/app/core/security.py. */
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;

const base = '/api/v1/auth';

export const getAuthStatus = (signal?: AbortSignal) => request(`${base}/status`, {method: 'GET'}, StatusSchema, signal);

/** Creates the first account of a new installation and signs in as it. */
export const register = (input: {email: string; name: string; password: string; organization: OrganizationSetup}) => request(`${base}/register`, json('POST', input), UserSchema);

export const logIn = (input: {email: string; password: string}) => request(`${base}/login`, json('POST', input), UserSchema);

export const logOut = () => requestNoContent(`${base}/logout`, {method: 'POST'});

export const changePassword = (input: {currentPassword: string; password: string}) =>
  requestNoContent(`${base}/password`, json('PATCH', {current_password: input.currentPassword, password: input.password}));

export const listSignIns = (signal?: AbortSignal) => request(`${base}/activity`, {method: 'GET'}, z.array(SignInSchema), signal);
