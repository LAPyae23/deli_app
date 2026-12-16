'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, LogOut, User } from 'lucide-react';
import { useT } from '@/lib/i18n';

interface AccountMenuProps {
  /** What the round button shows: initials, an <img>, or an icon. */
  avatar: React.ReactNode;
  name: string;
  roleLabel: string;
  /** Opens the user's profile / settings. Omit to hide the Profile item. */
  onProfile?: () => void;
  /** Tailwind classes for the round avatar (size, colours). */
  avatarClassName?: string;
  /** Show name + role beside the avatar on wide screens. */
  showNameOnDesktop?: boolean;
  /** Always shown beside the avatar (e.g. the rider's name and vehicle). */
  label?: React.ReactNode;
  /** Which edge the menu lines up with; use 'left' when the button sits at the left. */
  align?: 'left' | 'right';
}

/**
 * The account button in every dashboard's top bar. Tapping it opens a small
 * menu with Profile and Log out, so phones (which have no sidebar) always have
 * a clear way to sign out.
 */
export default function AccountMenu({
  avatar,
  name,
  roleLabel,
  onProfile,
  avatarClassName = 'h-8 w-8 rounded-full bg-primary/10 text-primary',
  showNameOnDesktop = false,
  label,
  align = 'right',
}: AccountMenuProps) {
  const { tx } = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative flex-none">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={tx('Account menu')}
        className="flex items-center gap-2 rounded-lg px-1 py-1 transition-colors hover:bg-muted sm:px-1.5"
      >
        <span
          className={`relative flex flex-shrink-0 items-center justify-center overflow-hidden text-xs font-bold ${avatarClassName}`}
        >
          {avatar}
        </span>
        {label}
        {showNameOnDesktop && (
          <span className="hidden text-left md:block">
            <span className="block text-sm font-semibold leading-tight">{name}</span>
            <span className="block text-xs leading-tight text-muted-foreground">{roleLabel}</span>
          </span>
        )}
        <ChevronDown className={`hidden h-3.5 w-3.5 text-muted-foreground transition-transform md:block ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="menu"
          className={`absolute ${align === 'left' ? 'left-0' : 'right-0'} top-[calc(100%+8px)] z-50 w-56 overflow-hidden rounded-xl border border-border bg-card shadow-lg`}
        >
          <div className="border-b border-border px-4 py-3">
            <p className="truncate text-sm font-bold text-foreground">{name}</p>
            <p className="text-xs text-muted-foreground">{roleLabel}</p>
          </div>
          {onProfile && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onProfile();
              }}
              className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted"
            >
              <User className="h-4 w-4 text-muted-foreground" />
              {tx('Profile')}
            </button>
          )}
          <a
            role="menuitem"
            href="/api/auth/logout"
            className="flex w-full items-center gap-3 border-t border-border px-4 py-3 text-sm font-semibold text-danger transition-colors hover:bg-danger/10"
          >
            <LogOut className="h-4 w-4" />
            {tx('Sign Out')}
          </a>
        </div>
      )}
    </div>
  );
}
