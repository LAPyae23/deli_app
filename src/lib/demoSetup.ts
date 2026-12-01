/**
 * Demo accounts shown on the login page must always be testable: the demo
 * restaurant is open 24 hours and approved, the demo rider is approved.
 * Skipped when NEXT_PUBLIC_HIDE_DEMO_LOGINS=1 (a real pilot).
 */
import mongoose from 'mongoose';

export const DEMO_RESTAURANT_EMAIL = 'restaurant.hlaing.1@test.com';
export const DEMO_RIDER_EMAIL = 'rider.hlaing.1@test.com';

export async function ensureDemoAccountsReady() {
  if (process.env.NEXT_PUBLIC_HIDE_DEMO_LOGINS === '1') return;
  const db = mongoose.connection.db;
  if (!db) return;
  const users = await db
    .collection('users')
    .find({ email: { $in: [DEMO_RESTAURANT_EMAIL, DEMO_RIDER_EMAIL] } }, { projection: { email: 1 } })
    .toArray();
  for (const u of users) {
    const id = String(u._id);
    if (u.email === DEMO_RESTAURANT_EMAIL) {
      await db
        .collection('restaurantprofiles')
        .updateOne({ restaurantId: id }, { $set: { openingTime: '00:00', closingTime: '23:59', approvalStatus: 'APPROVED' } });
    } else {
      await db.collection('riderprofiles').updateOne({ riderId: id }, { $set: { approvalStatus: 'APPROVED', isBlocked: false } });
    }
  }
}
