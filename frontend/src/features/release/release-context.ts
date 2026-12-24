import {createContext, useContext} from 'react';
import type {Update} from '@/lib/api/release';

export interface ReleaseValue {
  /** The version this installation runs. Undefined for members, and until it is known. */
  current?: string;
  update?: Update | null;
  /** True once this browser closed the notice for this update. The account menu still offers it. */
  dismissed: boolean;
  dismiss: () => void;
  /** Opens the drawer with the release notes and the update command. */
  open: () => void;
}

export const ReleaseContext = createContext<ReleaseValue>({dismissed: false, dismiss: () => {}, open: () => {}});

export const useRelease = () => useContext(ReleaseContext);
