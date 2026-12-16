import { expireStalePendingOrders } from '@/lib/staleOrders';
import { NextResponse } from 'next/server';
import dbConnect from '@/lib/mongodb';
import Order from '@/models/Order';
import RiderProfile from '@/models/RiderProfile';
import {
  applyCodWalletDeduction,
  isCodPayment,
  isRiderBlocked,
} from '@/lib/riderWallet';
import { pricingFromOrder } from '@/lib/orderPricing';
import { orderStatusPush, sendPush } from '@/lib/push';
import { notifyNearestRiders } from '@/lib/notify';
import { toLatLng } from '@/lib/geo';
import { awardOrderPoints, refundOrderPoints } from '@/lib/loyaltyServer';
import RestaurantProfile from '@/models/RestaurantProfile';
import { forbidden, getSession, unauthorized, type Session } from '@/lib/auth';
import { canAccessOrder, isUnassigned, type OrderOwnership } from '@/lib/orderAccess';

/** Whether the signed-in user is a party to this order. */
/** Which status changes each role may make: from → allowed next statuses. */
const STATUS_TRANSITIONS: Record<Exclude<Session['role'], 'ADMIN'>, Record<string, string[]>> = {
  // A customer can cancel until a rider is on the way (READY = cooked, no rider yet).
  CUSTOMER: {
    PENDING: ['CANCELLED'],
    PREPARING: ['CANCELLED'],
    READY: ['CANCELLED'],
  },
  RESTAURANT: {
    PENDING: ['PREPARING', 'REJECTED'],
    PREPARING: ['READY', 'CANCELLED'],
  },
  RIDER: {
    PREPARING: ['OUT_FOR_DELIVERY'],
    READY: ['OUT_FOR_DELIVERY'],
    OUT_FOR_DELIVERY: ['DELIVERED'],
  },
};

/** Body fields each role may send; anything else is ignored. */
const ALLOWED_FIELDS: Record<Exclude<Session['role'], 'ADMIN'>, string[]> = {
  CUSTOMER: ['status', 'cancelReason', 'riderRating', 'restaurantRating', 'reviewComment'],
  RESTAURANT: ['status', 'prepTime', 'cancelReason'],
  RIDER: ['status', 'riderId', 'riderName', 'riderCoords', 'travelMins', 'distanceKm', 'durationMins'],
};

const RATING_FIELDS = ['riderRating', 'restaurantRating', 'reviewComment'];

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    await dbConnect();
    await expireStalePendingOrders().catch((e) => console.warn('Stale order check failed', e));
    const { id } = await Promise.resolve(params);

    if (!id) {
      return NextResponse.json(
        { success: false, message: 'Order ID required' },
        { status: 400 }
      );
    }

    const order = await Order.findById(id).lean();
    if (!order) {
      return NextResponse.json(
        { success: false, message: 'Order not found' },
        { status: 404 }
      );
    }

    const session = getSession(request);
    if (!session) return unauthorized();
    if (!(await canAccessOrder(session, order))) {
      return forbidden('You do not have access to this order');
    }

    return NextResponse.json({ success: true, order });
  } catch (error) {
    console.error('Order GET by id error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to fetch order' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    await dbConnect();
    const { id } = await Promise.resolve(params);
    const body = await request.json();

    if (!id) {
      return NextResponse.json(
        { success: false, message: 'Order ID required' },
        { status: 400 }
      );
    }

    const session = getSession(request);
    if (!session) return unauthorized();
    const ownedOrder = await Order.findById(id)
      .select('customerId restaurantId restaurantName riderId unassigned status')
      .lean<OrderOwnership>();
    if (!ownedOrder) {
      return NextResponse.json(
        { success: false, message: 'Order not found' },
        { status: 404 }
      );
    }
    if (
      session.role === 'RIDER' &&
      body.riderId != null &&
      !isUnassigned(ownedOrder) &&
      String(ownedOrder.riderId) !== session.userId
    ) {
      return NextResponse.json(
        { success: false, message: 'Another rider has already taken this order' },
        { status: 409 }
      );
    }
    if (!(await canAccessOrder(session, ownedOrder))) {
      return forbidden('You do not have access to this order');
    }
    if (body.riderId != null && session.role !== 'ADMIN') {
      const requestedRider = String(body.riderId).trim();
      const currentRider = String(ownedOrder.riderId || '');
      // Riders may only claim an order for themselves or release their own order.
      const riderAllowed =
        session.role === 'RIDER' &&
        (requestedRider === session.userId ||
          (requestedRider === '' && currentRider === session.userId));
      if (!riderAllowed) {
        return forbidden('You cannot change the rider on this order');
      }
    }
    if (session.role === 'RIDER' && isUnassigned(ownedOrder) && body.riderId == null) {
      return forbidden('Accept the order before updating it');
    }

    let statusWasNoOp = false;
    if (session.role !== 'ADMIN') {
      // Drop fields this role is not allowed to change.
      const allowed = new Set(ALLOWED_FIELDS[session.role]);
      for (const key of Object.keys(body)) {
        if (!allowed.has(key)) delete body[key];
      }

      const currentStatus = String(ownedOrder.status || 'PENDING').toUpperCase();
      // Accepting a dispatch = claiming the order. It only assigns the rider; the order
      // becomes OUT_FOR_DELIVERY when the rider presses "Mark as picked up".
      // (Older app versions also sent status OUT_FOR_DELIVERY with the claim: ignore it.)
      const isRiderClaim =
        session.role === 'RIDER' && body.riderId != null && String(body.riderId).trim() !== '' && isUnassigned(ownedOrder);
      if (isRiderClaim) {
        if (!['PREPARING', 'READY'].includes(currentStatus)) {
          return NextResponse.json(
            { success: false, message: 'This order is not ready for riders yet' },
            { status: 409 }
          );
        }
        delete body.status;
      }
      if (
        session.role === 'CUSTOMER' &&
        String(body.status || '').toUpperCase() === 'CANCELLED' &&
        !isUnassigned(ownedOrder)
      ) {
        return NextResponse.json(
          { success: false, message: 'A rider is already on the way to collect your order, so it can no longer be cancelled' },
          { status: 409 }
        );
      }
      if (body.status != null) {
        const requested = String(body.status).toUpperCase();
        if (requested === currentStatus) {
          statusWasNoOp = true;
          delete body.status; // no-op
        } else {
          const nextAllowed = STATUS_TRANSITIONS[session.role][currentStatus] || [];
          if (!nextAllowed.includes(requested)) {
            return NextResponse.json(
              {
                success: false,
                message: `Cannot change order from ${currentStatus} to ${requested}`,
              },
              { status: 409 }
            );
          }
        }
      }

      if (
        session.role === 'CUSTOMER' &&
        RATING_FIELDS.some((f) => body[f] != null) &&
        currentStatus !== 'DELIVERED'
      ) {
        return NextResponse.json(
          { success: false, message: 'You can rate an order after it is delivered' },
          { status: 409 }
        );
      }
      for (const f of ['riderRating', 'restaurantRating']) {
        if (body[f] != null) {
          const r = Number(body[f]);
          if (!Number.isFinite(r) || r < 1 || r > 5) {
            return NextResponse.json(
              { success: false, message: 'Rating must be between 1 and 5' },
              { status: 400 }
            );
          }
        }
      }
    }

    const updateData: Record<string, unknown> = {};

    if (body.status != null) {
      updateData.status = String(body.status).toUpperCase();
    }
    if (body.prepTime != null) {
      updateData.prepTime = Number(body.prepTime);
    }
    if (body.travelMins != null) {
      updateData.travelMins = Number(body.travelMins);
    }
    if (body.riderId != null) {
      const nextRiderId = String(body.riderId).trim();
      updateData.riderId = nextRiderId;
      updateData.unassigned = nextRiderId.length === 0;
    }
    if (body.riderName != null) {
      updateData.riderName = String(body.riderName);
    }
    if (body.riderCoords != null) {
      const lat = Number(body.riderCoords.lat);
      const lng = Number(body.riderCoords.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        updateData.riderCoords = { lat, lng };
      }
    }
    if (body.riderRating != null) {
      updateData.riderRating = Number(body.riderRating);
    }
    if (body.restaurantRating != null) {
      updateData.restaurantRating = Number(body.restaurantRating);
    }
    if (body.reviewComment != null) {
      updateData.reviewComment = String(body.reviewComment);
    }
    if (body.baseRiderFee != null) {
      const fee = Number(body.baseRiderFee);
      if (Number.isFinite(fee)) updateData.baseRiderFee = fee;
    }
    if (body.tipAmount != null) {
      const tip = Number(body.tipAmount);
      if (Number.isFinite(tip)) updateData.tipAmount = tip;
    }
    if (body.distanceKm != null) {
      const distance = Number(body.distanceKm);
      if (Number.isFinite(distance)) updateData.distanceKm = distance;
    }
    if (body.durationMins != null) {
      const duration = Number(body.durationMins);
      if (Number.isFinite(duration)) updateData.durationMins = duration;
    }
    if (body.cancelReason != null) {
      updateData.cancelReason = String(body.cancelReason);
    }

    // Blocked riders cannot be assigned any new orders
    const nextStatus = String(body.status || updateData.status || '').toUpperCase();
    if (body.riderId != null) {
      const riderId = String(body.riderId);
      if (await isRiderBlocked(riderId)) {
        return NextResponse.json(
          {
            success: false,
            message: 'Rider is blocked due to outstanding COD wallet debt',
          },
          { status: 403 }
        );
      }
      // Offline riders cannot accept / be assigned to dispatches
      if (riderId !== '') {
        const rider = await RiderProfile.findOne({ riderId }).select('status').lean();
        if (!rider || String(rider.status) !== 'Online') {
          return NextResponse.json(
            {
              success: false,
              message: 'Rider is offline and cannot accept dispatches',
            },
            { status: 403 }
          );
        }
      }
    }

    const existingOrder = await Order.findById(id).lean();
    if (!existingOrder) {
      return NextResponse.json(
        { success: false, message: 'Order not found' },
        { status: 404 }
      );
    }

    const wasDelivered = String(existingOrder.status || '').toUpperCase() === 'DELIVERED';
    const becomingDelivered = nextStatus === 'DELIVERED' && !wasDelivered;
    const pricing = pricingFromOrder(existingOrder as unknown as Parameters<typeof pricingFromOrder>[0]);

    const prevStatus = String(existingOrder.status || '').toUpperCase();
    if (updateData.status === 'PREPARING' && prevStatus !== 'PREPARING') {
      updateData.preparingAt = new Date();
    }
    if (updateData.status === 'OUT_FOR_DELIVERY' && prevStatus !== 'OUT_FOR_DELIVERY') {
      updateData.pickedUpAt = new Date();
    }

    if (becomingDelivered) {
      updateData.completedAt = new Date();
      updateData.baseRiderFee = pricing.riderEarning;
    }

    if (Object.keys(updateData).length === 0) {
      // Asking for the status the order already has (e.g. pressing "picked up"
      // twice) is not an error.
      if (statusWasNoOp) {
        return NextResponse.json({ success: true, order: existingOrder });
      }
      return NextResponse.json(
        { success: false, message: 'No valid fields to update' },
        { status: 400 }
      );
    }

    // Atomic guards: the write only lands if the order is still in the state
    // we checked. Stops two riders claiming the same order, and two people
    // changing the status at the same moment.
    const filter: Record<string, unknown> = { _id: id };
    const isClaim =
      body.riderId != null &&
      String(body.riderId).trim() !== '' &&
      String(body.riderId).trim() !== String(existingOrder.riderId || '');
    if (isClaim && session.role !== 'ADMIN') {
      filter.$or = [{ riderId: { $exists: false } }, { riderId: null }, { riderId: '' }];
    }
    if (updateData.status != null && existingOrder.status != null) {
      filter.status = existingOrder.status;
    } else if (isClaim && session.role === 'RIDER') {
      // A claim must still find the order with the kitchen (not cancelled meanwhile).
      filter.status = { $in: ['PREPARING', 'READY'] };
    }

    const updatedOrder = await Order.findOneAndUpdate(filter, { $set: updateData }, { new: true });

    if (!updatedOrder) {
      return NextResponse.json(
        {
          success: false,
          message: isClaim
            ? 'Another rider has already taken this order'
            : 'This order was just updated by someone else. Please refresh.',
        },
        { status: 409 }
      );
    }

    // Push notifications (best effort, a few seconds at most).
    const newStatus = String(updatedOrder.status || '').toUpperCase();
    if (updateData.status != null && newStatus !== String(existingOrder.status || '').toUpperCase()) {
      const orderNumber = String(updatedOrder.orderNumber || '');
      const pushes: Promise<unknown>[] = [];
      const customerMsg = orderStatusPush(newStatus, orderNumber);
      if (customerMsg) pushes.push(sendPush([String(updatedOrder.customerId || '')], customerMsg));
      if (newStatus === 'CANCELLED' || newStatus === 'REJECTED') {
        // Let the restaurant and any rider know right away, so nobody keeps working on it.
        const others = [String(updatedOrder.restaurantId || ''), String(updatedOrder.riderId || '')].filter(
          (id) => id && id !== session.userId
        );
        if (others.length) {
          pushes.push(
            sendPush(others, {
              title: `Order ${orderNumber} cancelled`,
              body: String(updatedOrder.cancelReason || 'The order was cancelled.'),
              url: '/',
              tag: `cancel-${orderNumber}`,
            })
          );
        }
      }
      if (newStatus === 'PREPARING' && !String(updatedOrder.riderId || '')) {
        pushes.push(
          notifyNearestRiders(toLatLng(updatedOrder.restaurantCoords), {
            title: 'New delivery near you',
            body: `${updatedOrder.restaurantName || 'A restaurant'} · ${orderNumber}`,
            url: '/rider-fleet-dashboard',
            tag: `dispatch-${orderNumber}`,
          })
        );
      }
      await Promise.allSettled(pushes);
    }

    // Loyalty points: earned once on delivery, given back if a paid-with-points order is cancelled.
    if (becomingDelivered) {
      await awardOrderPoints(String(updatedOrder._id)).catch((e) => console.warn('Points award failed', e));
    }
    if (['CANCELLED', 'REJECTED'].includes(newStatus) && Number(updatedOrder.pointsRedeemed) > 0) {
      await refundOrderPoints(String(updatedOrder._id)).catch((e) => console.warn('Points refund failed', e));
    }

    let wallet: Awaited<ReturnType<typeof applyCodWalletDeduction>> = null;
    if (becomingDelivered && isCodPayment(updatedOrder.paymentMethod)) {
      const riderId = String(updatedOrder.riderId || existingOrder.riderId || '');
      // Cash the rider collected is the discounted total, so use the stored amount.
      const storedOwed = Number((existingOrder.totals as Record<string, unknown> | undefined)?.owedAmount);
      const owedAmount = Number.isFinite(storedOwed) ? Math.max(0, storedOwed) : pricing.owedAmount;
      if (riderId && owedAmount > 0) {
        wallet = await applyCodWalletDeduction(riderId, owedAmount);
      }
    }

    return NextResponse.json({
      success: true,
      order: updatedOrder,
      ...(wallet
        ? {
            riderWallet: {
              deducted: wallet.deducted,
              owedAmount: pricing.owedAmount,
              riderEarning: pricing.riderEarning,
              walletBalance: wallet.walletBalance,
              isBlocked: wallet.isBlocked,
            },
          }
        : {}),
    });
  } catch (error) {
    console.error('Order PATCH error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to update order' },
      { status: 500 }
    );
  }
}
