import {createContext, useContext} from 'react';
import type {User} from '@/lib/api';

export interface AuthState {
  user: User;
  /** Signs out of this browser and returns to the sign-in screen. */
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthState | null>(null);

export function useAuth() {
  const state = useContext(AuthContext);
  if (!state) throw new Error('useAuth needs an AuthGate.');
  return state;
}
