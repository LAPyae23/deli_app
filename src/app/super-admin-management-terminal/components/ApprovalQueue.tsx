'use client';

import React, { useEffect, useState } from 'react';
import {
  Check,
  X,
  Store,
  Bike,
  Clock,
  TriangleAlert,
  Loader2,
  BarChart3,
} from 'lucide-react';
import { toast } from 'sonner';
import RestaurantPerformancePanel, {
  type PerformanceRestaurant,
} from './RestaurantPerformancePanel';

type ApprovalType = 'VENDOR' | 'RIDER';
type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

interface ApprovalItem {
  _id?: string;
  id?: string;
  type: ApprovalType;
  name: string;
  submittedBy: string;
  email: string;
  submittedAt?: string;
  createdAt?: string;
  documents: number;
  status: ApprovalStatus;
  commissionRate?: number;
  vehicleType?: string;
  flagged?: boolean;
  township?: string;
  address?: string;
  storeStatus?: string;
}

const STATUS_STYLES: Record<ApprovalStatus, string> = {
  PENDING: 'bg-warning/10 text-warning',
  APPROVED: 'bg-success/10 text-success',
  REJECTED: 'bg-danger/10 text-danger',
};

function itemKey(item: ApprovalItem) {
  return String(item._id || item.id || '');
}

function formatSubmittedAt(item: ApprovalItem) {
  if (item.submittedAt) return item.submittedAt;
  if (!item.createdAt) return '—';
  try {
    return new Date(item.createdAt).toLocaleString(undefined, {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export default function ApprovalQueue({
  initialFilter = 'ALL',
}: {
  initialFilter?: 'ALL' | ApprovalType;
}) {
  const [items, setItems] = useState<ApprovalItem[]>([]);
  const [filter, setFilter] = useState<'ALL' | ApprovalType>(initialFilter);
  const [isLoading, setIsLoading] = useState(true);
  const [statsRestaurant, setStatsRestaurant] =
    useState<PerformanceRestaurant | null>(null);

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);

  useEffect(() => {
    let cancelled = false;

    async function loadApprovals() {
      setIsLoading(true);
      try {
        const res = await fetch('/api/admin/approvals');
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || 'Failed to load');
        if (!cancelled) {
          setItems(Array.isArray(data.approvals) ? data.approvals : []);
        }
      } catch (error) {
        console.warn(error);
        if (!cancelled) toast.error('Failed to load approval queue');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    loadApprovals();
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = filter === 'ALL' ? items : items.filter((i) => i.type === filter);
  const pendingCount = items.filter((i) => i.status === 'PENDING').length;

  const approve = async (id: string, name: string, type: ApprovalType) => {
    try {
      const res = await fetch(`/api/admin/approvals/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'APPROVED', type }),
      });
      if (res.ok) {
        setItems((prev) =>
          prev.map((i) =>
            i._id === id || i.id === id ? { ...i, status: 'APPROVED' } : i
          )
        );
        toast.success(`${name} approved successfully`);
      } else {
        const data = await res.json();
        throw new Error(data.message || 'Failed to approve');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to approve');
    }
  };

  const reject = async (id: string, name: string, type: ApprovalType) => {
    if (!window.confirm(`Reject ${name}? They will be told their application was not approved.`)) return;
    try {
      const res = await fetch(`/api/admin/approvals/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'REJECTED', type }),
      });
      if (res.ok) {
        setItems((prev) =>
          prev.map((i) =>
            i._id === id || i.id === id ? { ...i, status: 'REJECTED' } : i
          )
        );
        toast.error(`${name} application rejected`);
      } else {
        const data = await res.json();
        throw new Error(data.message || 'Failed to reject');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to reject');
    }
  };

  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-border flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <h2 className="font-bold text-base text-foreground">
            {initialFilter === 'VENDOR'
              ? 'Vendors'
              : initialFilter === 'RIDER'
                ? 'Riders'
                : 'Approval Queue'}
          </h2>
          {pendingCount > 0 && (
            <span className="flex items-center gap-1 px-2 py-0.5 bg-warning/10 text-warning text-xs font-bold rounded-full">
              <Clock className="w-3 h-3" />
              {pendingCount} pending
            </span>
          )}
        </div>
        <div className="flex bg-muted rounded-lg p-1 gap-1">
          {(['ALL', 'VENDOR', 'RIDER'] as const).map((f) => (
            <button
              key={`filter-${f}`}
              type="button"
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all duration-150 ${
                filter === f ? 'bg-admin text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {f === 'ALL' ? 'All' : f === 'VENDOR' ? 'Vendors' : 'Riders'}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin text-admin" />
          <p className="text-sm font-medium">Loading approvals…</p>
        </div>
      ) : (
        <>
        {/* Phones: one card per application, with the actions in reach. */}
        <ul className="divide-y divide-border md:hidden">
          {filtered.length === 0 ? (
            <li className="px-4 py-12 text-center text-sm text-muted-foreground">No applications in this filter.</li>
          ) : (
            filtered.map((item) => {
              const id = itemKey(item);
              return (
                <li key={`m-${id || `${item.type}-${item.name}`}`} className={`px-4 py-3.5 ${item.flagged ? 'bg-danger/5' : ''}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                        {item.flagged && <TriangleAlert className="h-3.5 w-3.5 flex-none text-danger" aria-label="Document irregularity flagged" />}
                        <span className="truncate">{item.name}</span>
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{item.email}</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {[item.township, item.type === 'VENDOR' ? `${item.commissionRate}% commission` : item.vehicleType, formatSubmittedAt(item)]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <span className={`status-badge flex-none ${STATUS_STYLES[item.status]}`}>
                      {item.status.charAt(0) + item.status.slice(1).toLowerCase()}
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {item.status === 'PENDING' && (
                      <>
                        <button
                          type="button"
                          onClick={() => approve(id, item.name, item.type)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-success/15 px-3 py-2 text-xs font-bold text-success"
                        >
                          <Check className="h-3.5 w-3.5" /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => reject(id, item.name, item.type)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-danger/10 px-3 py-2 text-xs font-bold text-danger"
                        >
                          <X className="h-3.5 w-3.5" /> Reject
                        </button>
                      </>
                    )}
                    {item.type === 'VENDOR' && (
                      <button
                        type="button"
                        onClick={() =>
                          setStatsRestaurant({ id, name: item.name, township: item.township, address: item.address, storeStatus: item.storeStatus })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-admin/25 bg-admin/10 px-3 py-2 text-xs font-semibold text-admin"
                      >
                        <BarChart3 className="h-3.5 w-3.5" /> View Stats
                      </button>
                    )}
                  </div>
                </li>
              );
            })
          )}
        </ul>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full">
            <thead>
              <tr className="border-b border-border bg-muted/50">
                {['Applicant', 'Type', 'Submitted By', 'Date', 'Details', 'Status', 'Actions'].map(
                  (h) => (
                    <th
                      key={`ah-${h}`}
                      className="px-4 py-3 text-left text-xs font-bold tracking-widest uppercase text-muted-foreground whitespace-nowrap"
                    >
                      {h}
                    </th>
                  )
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-12 text-center text-sm text-muted-foreground"
                  >
                    No applications in this filter. Re-seed to generate pending Myanmar vendors/riders.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                const id = itemKey(item);
                return (
                  <tr
                    key={id || `${item.type}-${item.name}`}
                    className={`hover:bg-muted/50 transition-colors group ${
                      item.flagged ? 'bg-danger/5' : ''
                    }`}
                  >
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        {item.flagged && (
                          <span title="Document irregularity flagged" className="flex-shrink-0">
                            <TriangleAlert
                              className="w-3.5 h-3.5 text-danger"
                              aria-label="Document irregularity flagged"
                            />
                          </span>
                        )}
                        <span className="text-sm font-semibold text-foreground">{item.name}</span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">{item.email}</p>
                      {item.township ? (
                        <p className="text-[10px] text-muted-foreground mt-0.5">{item.township}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span
                        className={`status-badge ${
                          item.type === 'VENDOR'
                            ? 'bg-teal-500/10 text-restaurant'
                            : 'bg-rider/10 text-rider'
                        }`}
                      >
                        {item.type === 'VENDOR' ? (
                          <Store className="w-3 h-3" />
                        ) : (
                          <Bike className="w-3 h-3" />
                        )}
                        {item.type}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-sm text-muted-foreground whitespace-nowrap">
                      {item.submittedBy}
                    </td>
                    <td className="px-4 py-3.5 text-sm text-muted-foreground whitespace-nowrap font-tabular">
                      {formatSubmittedAt(item)}
                    </td>
                    <td className="px-4 py-3.5 text-sm text-muted-foreground whitespace-nowrap">
                      {item.type === 'VENDOR' ? (
                        <span className="font-tabular">{item.commissionRate}% commission</span>
                      ) : (
                        <span>{item.vehicleType}</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span className={`status-badge ${STATUS_STYLES[item.status]}`}>
                        {item.status.charAt(0) + item.status.slice(1).toLowerCase()}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        {item.type === 'VENDOR' && (
                          <button
                            type="button"
                            onClick={() =>
                              setStatsRestaurant({
                                id,
                                name: item.name,
                                township: item.township,
                                address: item.address,
                                storeStatus: item.storeStatus,
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-admin/25 bg-admin/10 px-2.5 py-1.5 text-xs font-semibold text-admin transition-colors hover:bg-admin/20"
                            title="View restaurant performance"
                          >
                            <BarChart3 className="w-3.5 h-3.5" />
                            View Stats
                          </button>
                        )}
                        {item.status === 'PENDING' && (
                          <>
                            <button
                              type="button"
                              onClick={() => approve(id, item.name, item.type)}
                              className="p-1.5 rounded-lg hover:bg-success/10 text-muted-foreground hover:text-success transition-colors"
                              title="Approve application"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => reject(id, item.name, item.type)}
                              className="p-1.5 rounded-lg hover:bg-danger/10 text-muted-foreground hover:text-danger transition-colors"
                              title="Reject application — applicant will be notified"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
              )}
            </tbody>
          </table>
        </div>
        </>
      )}

      {statsRestaurant ? (
        <RestaurantPerformancePanel
          restaurant={statsRestaurant}
          onClose={() => setStatsRestaurant(null)}
        />
      ) : null}
    </div>
  );
}
