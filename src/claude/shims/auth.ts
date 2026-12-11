// Claude edition stand-in for 'firebase/auth'. Inside Claude the page already belongs to
// the signed-in Claude user, so there is no Google sign-in: the HQ owner is always present.

export interface User {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  isAnonymous: boolean;
  tenantId: string | null;
  providerData: Array<{ providerId: string; email: string | null }>;
}

export const OWNER: User = {
  uid: 'owner',
  email: null,
  displayName: 'HQ Owner',
  emailVerified: true,
  isAnonymous: false,
  tenantId: null,
  providerData: [{ providerId: 'claude', email: null }],
};

export interface Auth {
  currentUser: User | null;
}

export const claudeAuth: Auth = { currentUser: OWNER };

export function getAuth(): Auth {
  return claudeAuth;
}

export function onAuthStateChanged(_auth: Auth, cb: (user: User | null) => void): () => void {
  let live = true;
  queueMicrotask(() => {
    if (live) cb(OWNER);
  });
  return () => {
    live = false;
  };
}

export class GoogleAuthProvider {}
export async function signInWithPopup(): Promise<{ user: User }> {
  return { user: OWNER };
}
export async function signOut(): Promise<void> {
  // Nothing to sign out of: the page uses the viewer's Claude account.
}
