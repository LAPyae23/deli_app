'use client';

import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';

type Role = 'CUSTOMER' | 'RESTAURANT' | 'RIDER' | 'ADMIN';

const HOME: Record<Role, string> = {
  CUSTOMER: '/customer-dashboard',
  RESTAURANT: '/restaurant-vendor-portal',
  RIDER: '/rider-fleet-dashboard',
  ADMIN: '/super-admin-management-terminal',
};
const NAME: Record<Role, string> = { CUSTOMER: 'customer', RESTAURANT: 'restaurant', RIDER: 'rider', ADMIN: 'admin' };

/**
 * A browser has one sign-in cookie for every tab. If someone signs in with
 * another account in a second tab, this tab would silently act as that other
 * account ("You do not have access", wrong profile, chat sent as the wrong
 * role). This guard notices and stops the tab until the user picks one.
 */
export default function SessionGuard({ role }: { role: Role }) {
  const [problem, setProblem] = useState<null | { signedIn: boolean; role?: Role }>(null);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const res = await fetch('/api/auth/me', { cache: 'no-store' });
        const me = await res.json();
        if (cancelled) return;
        const localId = localStorage.getItem('fooddash_session_id') || '';
        if (!me.signedIn) setProblem({ signedIn: false });
        else if (me.role !== role || (localId && me.userId !== localId)) setProblem({ signedIn: true, role: me.role });
        else setProblem(null);
      } catch {
        /* offline: try again later */
      }
    };
    void check();
    const onFocus = () => void check();
    window.addEventListener('focus', onFocus);
    window.addEventListener('storage', onFocus);
    const id = setInterval(check, 20_000);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', onFocus);
      clearInterval(id);
    };
  }, [role]);

  if (!problem) return null;
  const other = problem.role;
  return (
    <div className="fixed inset-0 z-[3000] flex items-center justify-center bg-black/60 p-4" role="alertdialog" aria-modal="true">
      <div className="w-full max-w-sm rounded-2xl bg-card p-6 text-center shadow-2xl">
        <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-amber-500" />
        <h2 className="text-lg font-bold text-foreground">
          {problem.signedIn ? 'You switched accounts in another tab' : 'You were signed out'}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {problem.signedIn && other
            ? `This browser is now signed in as a ${NAME[other]}. This tab was for a ${NAME[role]} account, so it is paused to avoid acting as the wrong person. Use one account per browser (or a private window for a second account).`
            : 'Please sign in again to continue.'}
        </p>
        <div className="mt-5 grid gap-2">
          {problem.signedIn && other && (
            <a href={HOME[other]} className="rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white">
              Go to my {NAME[other]} dashboard
            </a>
          )}
          <a href="/api/auth/logout" className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-foreground">
            Sign in as {NAME[role]} again
          </a>
        </div>
      </div>
    </div>
  );
}
