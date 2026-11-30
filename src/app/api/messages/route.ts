import { NextResponse } from 'next/server';
import dbConnect from '@/lib/mongodb';
import Message from '@/models/Message';
import { SUPPORT_ADMIN_ID, SUPPORT_ADMIN_ROLE } from '@/lib/support';
import { forbidden, getSession, unauthorized, type Session } from '@/lib/auth';
import { sendPush } from '@/lib/push';
import { rateLimit } from '@/lib/rateLimit';

const MAX_MESSAGE_CHARS = 1000;

/** IDs the signed-in user may read or send messages as. */
function ownMessageIds(session: Session) {
  return session.role === 'ADMIN' ? [session.userId, SUPPORT_ADMIN_ID] : [session.userId];
}

const SUPPORT_BOT_TEXT =
  'Hello! FoodDash Support Bot here. We have received your message. A human agent will assist you shortly.';

export async function GET(request: Request) {
  try {
    await dbConnect();
    const { searchParams } = new URL(request.url);
    const senderId = searchParams.get('senderId')?.trim() || '';
    const receiverId = searchParams.get('receiverId')?.trim() || '';
    const orderId = searchParams.get('orderId')?.trim() || '';

    if (!senderId || !receiverId) {
      return NextResponse.json(
        { success: false, message: 'senderId and receiverId are required' },
        { status: 400 }
      );
    }

    const session = getSession(request);
    if (!session) return unauthorized();
    const ownIds = ownMessageIds(session);
    if (!ownIds.includes(senderId) && !ownIds.includes(receiverId)) {
      return forbidden('You can only read your own conversations');
    }

    const query: Record<string, unknown> = {
      $or: [
        { senderId, receiverId },
        { senderId: receiverId, receiverId: senderId },
      ],
    };

    if (orderId) {
      query.orderId = orderId;
    }

    const messages = await Message.find(query)
      .sort({ createdAt: 1 })
      .limit(200)
      .lean();
    return NextResponse.json({ success: true, messages });
  } catch (error) {
    console.error('Messages GET error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to fetch messages' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    await dbConnect();
    const body = await request.json();

    const session = getSession(request);
    if (!session) return unauthorized();
    const requestedSender = String(body.senderId || '').trim();
    const ownIds = ownMessageIds(session);
    // Messages are always sent as the signed-in user (admins may also use the support inbox).
    const senderId = ownIds.includes(requestedSender) ? requestedSender : session.userId;
    const senderRole = session.role;
    const receiverId = String(body.receiverId || '').trim();
    const receiverRole = String(body.receiverRole || '').trim();
    const text = String(body.text || '').trim();
    const orderId = body.orderId ? String(body.orderId) : undefined;

    if (!senderId || !senderRole || !receiverId || !receiverRole || !text) {
      return NextResponse.json(
        { success: false, message: 'Missing required message fields' },
        { status: 400 }
      );
    }
    if (text.length > MAX_MESSAGE_CHARS) {
      return NextResponse.json(
        { success: false, message: `Message is too long (max ${MAX_MESSAGE_CHARS} characters)` },
        { status: 400 }
      );
    }
    // 20 messages a minute per person is plenty for real chat and stops spam.
    const limit = await rateLimit(`msg:${session.userId}`, 20, 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { success: false, message: 'You are sending messages too fast. Please wait a moment.' },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
      );
    }

    const newMessage = await Message.create({
      orderId,
      senderId,
      senderRole,
      receiverId,
      receiverRole,
      text,
      isRead: false,
    });

    // Tell the receiver (best effort): a push notification opens their app.
    if (receiverId !== SUPPORT_ADMIN_ID) {
      const where: Record<string, string> = {
        CUSTOMER: '/customer-dashboard',
        RESTAURANT: '/restaurant-vendor-portal',
        RIDER: '/rider-fleet-dashboard',
      };
      const from: Record<string, string> = { CUSTOMER: 'Customer', RESTAURANT: 'Restaurant', RIDER: 'Rider', ADMIN: 'FoodDash' };
      await sendPush([receiverId], {
        title: `New message from ${from[senderRole] || 'FoodDash'}`,
        body: text.slice(0, 120),
        url: where[receiverRole.toUpperCase()] || '/',
        tag: `chat-${senderId}-${orderId || ''}`,
      }).catch(() => {});
    }

    const messagingSupport =
      receiverId === SUPPORT_ADMIN_ID &&
      senderId !== SUPPORT_ADMIN_ID &&
      senderRole.toUpperCase() !== 'ADMIN';

    if (messagingSupport) {
      await Message.create({
        orderId,
        senderId: SUPPORT_ADMIN_ID,
        senderRole: SUPPORT_ADMIN_ROLE,
        receiverId: senderId,
        receiverRole: senderRole,
        text: SUPPORT_BOT_TEXT,
        isRead: false,
      });
    }

    return NextResponse.json({ success: true, message: newMessage });
  } catch (error) {
    console.error('Messages POST error:', error);
    return NextResponse.json(
      { success: false, message: 'Failed to send message' },
      { status: 500 }
    );
  }
}
