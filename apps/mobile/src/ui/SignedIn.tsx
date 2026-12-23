import type { ReactNode } from 'react';
import { useSession } from '@/data/session';
import { SignIn } from '@/shelf/SignIn';

/** Shows sign-in in place of the screen, so the address stays and the screen appears right after. */
export function SignedIn({ children }: { children: ReactNode }) {
  const phase = useSession((s) => s.phase);
  return phase === 'in' ? children : <SignIn />;
}
