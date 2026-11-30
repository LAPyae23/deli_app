/**
 * Orders the restaurant never answered: after 20 minutes in PENDING (or 20
 * minutes past a scheduled time) they are cancelled automatically, so the
 * customer is not left waiting forever. Runs lazily whenever orders are read.
 */
import Order from '@/models/Order';
import { refundOrderPoints } from '@/lib/loyaltyServer';
import { sendPush } from '@/lib/push';

export const PENDING_TIMEOUT_MS = 20 * 60_000;
const REASON = 'The restaurant did not respond in time';
let lastRun = 0;

export async function expireStalePendingOrders(force = false) {
  // At most once every 30 s per server instance.
  if (!force && Date.now() - lastRun < 30_000) return 0;
  lastRun = Date.now();
  const cutoff = new Date(Date.now() - PENDING_TIMEOUT_MS);
  const stale = await Order.find({
    status: 'PENDING',
    $or: [
      { scheduledFor: null, createdAt: { $lt: cutoff } },
      { scheduledFor: { $exists: false }, createdAt: { $lt: cutoff } },
      { scheduledFor: { $lt: cutoff } },
    ],
  })
    .select('_id customerId orderNumber pointsRedeemed')
    .limit(100)
    .lean<Array<{ _id: unknown; customerId?: string; orderNumber?: string; pointsRedeemed?: number }>>();
  let count = 0;
  for (const o of stale) {
    const res = await Order.updateOne(
      { _id: o._id, status: 'PENDING' },
      { $set: { status: 'CANCELLED', cancelReason: REASON } }
    );
    if (res.modifiedCount !== 1) continue;
    count++;
    if (Number(o.pointsRedeemed) > 0) await refundOrderPoints(String(o._id)).catch(() => {});
    if (o.customerId) {
      await sendPush([o.customerId], {
        title: `Order ${o.orderNumber || ''} cancelled`,
        body: `${REASON}. You were not charged — please try another restaurant.`,
        url: '/customer-dashboard',
        tag: `expired-${o.orderNumber}`,
      }).catch(() => {});
    }
  }
  return count;
}
