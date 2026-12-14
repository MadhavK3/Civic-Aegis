import { apiJson } from './client';

export type UserRole = 'admin' | 'operator' | 'viewer';

export interface AppUser {
  id: string;
  cognito_sub: string;
  display_name: string;
  role: UserRole;
  phone_e164: string | null;
  call_enabled: boolean;
  disabled: boolean;
  created_at: string;
}

export interface CreateUserInput {
  username: string;
  email: string;
  display_name: string;
  role: UserRole;
  phone_e164?: string;
  call_enabled?: boolean;
}

export const listUsers = (): Promise<{ users: AppUser[] }> =>
  apiJson('/api/users');

export const createUser = (body: CreateUserInput): Promise<AppUser> =>
  apiJson('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

export const setUserDisabled = (userId: string, disabled: boolean): Promise<AppUser> =>
  apiJson(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ disabled }),
  });
