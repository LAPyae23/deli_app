'use client';

import { useEffect, useState } from 'react';

/**
 * Counts chat messages from `otherId` on an order that this user has not
 * opened yet (remembered per order in localStorage). Polls every 12 s.
 */
export function useUnreadMessages(meId: string, otherId: string | undefined, orderId: string, open: boolean) {
  const [total, setTotal] = useState(0);
  const key = `fooddash_seen_${orderId}_${otherId || ''}`;

  useEffect(() => {
    if (!meId || !otherId || !orderId) return;
    let cancelled = false;
    const load = async () => {
      try {
        const q = new URLSearchParams({ senderId: meId, receiverId: otherId, orderId });
        const res = await fetch(`/api/messages?${q}`, { cache: 'no-store' });
        const data = await res.json();
        if (cancelled || !data?.success) return;
        setTotal((data.messages as Array<{ senderId: string }>).filter((m) => m.senderId === otherId).length);
      } catch {
        /* try later */
      }
    };
    void load();
    const id = setInterval(load, 12_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [meId, otherId, orderId]);

  // Opening the chat marks everything as read.
  useEffect(() => {
    if (open && otherId) localStorage.setItem(key, String(total));
  }, [open, total, key, otherId]);

  const seen = typeof window === 'undefined' ? 0 : Number(localStorage.getItem(key) || 0);
  return open ? 0 : Math.max(0, total - seen);
}
