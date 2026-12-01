'use client';

import { useEffect, useState } from 'react';
import { Hourglass } from 'lucide-react';

/** Shows restaurants and riders that their account still needs admin approval (or was rejected). */
export default function ApprovalBanner({ role }: { role: 'RESTAURANT' | 'RIDER' }) {
  const [status, setStatus] = useState<string>('APPROVED');

  useEffect(() => {
    const id = localStorage.getItem('fooddash_session_id') || '';
    if (!id) return;
    const url =
      role === 'RESTAURANT'
        ? `/api/restaurant/profile?restaurantId=${encodeURIComponent(id)}`
        : `/api/rider/profile?riderId=${encodeURIComponent(id)}`;
    fetch(url)
      .then((r) => r.json())
      .then((d) => setStatus(String(d?.profile?.approvalStatus || 'APPROVED')))
      .catch(() => {});
  }, [role]);

  if (status === 'APPROVED') return null;
  const rejected = status === 'REJECTED';
  return (
    <div
      className={`flex items-start gap-3 border-b px-4 py-3 text-sm ${
        rejected ? 'border-danger/30 bg-danger/10 text-danger' : 'border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100'
      }`}
    >
      <Hourglass className="mt-0.5 h-4 w-4 shrink-0" />
      <p>
        {rejected
          ? 'Your account was not approved by FoodDash. Please contact support.'
          : role === 'RESTAURANT'
            ? 'Waiting for admin approval. Customers cannot see your shop yet — set up your profile, opening hours and menu now, and you can open as soon as an admin approves you.'
            : 'Waiting for admin approval. Complete your profile now; you can go online once an admin approves you.'}
      </p>
    </div>
  );
}
