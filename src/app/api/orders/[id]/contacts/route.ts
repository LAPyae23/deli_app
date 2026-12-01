import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import dbConnect from '@/lib/mongodb';
import Order from '@/models/Order';
import User from '@/models/User';
import CustomerProfile from '@/models/CustomerProfile';
import RiderProfile from '@/models/RiderProfile';
import { forbidden, getSession, unauthorized } from '@/lib/auth';

const LIVE = ['PENDING', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'];

async function userPhone(id: string) {
  if (!mongoose.Types.ObjectId.isValid(id)) return '';
  const u = await User.findById(id).select('phone').lean<{ phone?: string }>();
  return String(u?.phone || '').trim();
}

/**
 * GET /api/orders/:id/contacts — phone numbers of the other people on a live
 * order, so they can call each other. Only the customer, the restaurant and
 * the assigned rider of that order get them, and only until it is finished.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = getSession(request);
  if (!session) return unauthorized();
  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ success: false, message: 'Order not found' }, { status: 404 });
  }
  await dbConnect();
  const order = await Order.findById(id)
    .select('customerId restaurantId riderId status')
    .lean<{ customerId?: string; restaurantId?: string; riderId?: string; status?: string }>();
  if (!order) return NextResponse.json({ success: false, message: 'Order not found' }, { status: 404 });

  const me = session.userId;
  const customerId = String(order.customerId || '');
  const restaurantId = String(order.restaurantId || '');
  const riderId = String(order.riderId || '');
  const isParty =
    session.role === 'ADMIN' ||
    (session.role === 'CUSTOMER' && me === customerId) ||
    (session.role === 'RESTAURANT' && me === restaurantId) ||
    (session.role === 'RIDER' && riderId !== '' && me === riderId);
  if (!isParty) return forbidden();
  if (!LIVE.includes(String(order.status))) {
    return NextResponse.json({ success: false, message: 'This order is finished' }, { status: 409 });
  }

  const [customer, restaurant, rider] = await Promise.all([
    customerId && session.role !== 'CUSTOMER'
      ? CustomerProfile.findOne({ customerId }).select('phone').lean<{ phone?: string }>()
          .then(async (p) => String(p?.phone || '').trim() || (await userPhone(customerId)))
      : '',
    restaurantId && session.role !== 'RESTAURANT' ? userPhone(restaurantId) : '',
    riderId && session.role !== 'RIDER'
      ? RiderProfile.findOne({ riderId }).select('phone').lean<{ phone?: string }>()
          .then(async (p) => String(p?.phone || '').trim() || (await userPhone(riderId)))
      : '',
  ]);
  return NextResponse.json({ success: true, customer, restaurant, rider });
}
