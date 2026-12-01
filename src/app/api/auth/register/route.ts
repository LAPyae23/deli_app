import { NextResponse } from 'next/server';
import dbConnect from '@/lib/mongodb';
import User from '@/models/User';
import RestaurantProfile from '@/models/RestaurantProfile';
import RiderProfile from '@/models/RiderProfile';
import bcrypt from 'bcryptjs';
import { clientIp, rateLimit } from '@/lib/rateLimit';
import { SESSION_COOKIE, createSessionToken, sessionCookieOptions, type Role } from '@/lib/auth';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { firstName, lastName, phone, password, role } = body;
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

    if (!firstName || !lastName || !email || !phone || !password || !role) {
      return NextResponse.json(
        { success: false, message: 'All fields are required' },
        { status: 400 }
      );
    }

    if (role === 'ADMIN') {
      return NextResponse.json(
        { success: false, message: 'Admin accounts must be created from the admin terminal' },
        { status: 403 }
      );
    }

    const allowedRoles = new Set(['CUSTOMER', 'RESTAURANT', 'RIDER']);
    if (!allowedRoles.has(role)) {
      return NextResponse.json(
        { success: false, message: 'Invalid role' },
        { status: 400 }
      );
    }

    // Myanmar mobile numbers: 09xxxxxxx(x) or +959xxxxxxx(x).
    const phoneDigits = String(phone).replace(/[\s-]/g, '');
    if (!/^(\+?959|09)\d{7,9}$/.test(phoneDigits)) {
      return NextResponse.json(
        { success: false, message: 'Enter a valid Myanmar phone number (e.g. 09 7xx xxx xxx)' },
        { status: 400 }
      );
    }

    const passwordRegex =
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#])[A-Za-z\d@$!%*?&#]{8,}$/;
    if (!passwordRegex.test(password)) {
      return NextResponse.json(
        { success: false, message: 'Password does not meet complexity requirements' },
        { status: 400 }
      );
    }

    await dbConnect();

    const limit = await rateLimit(`register-ip:${clientIp(request)}`, 30, 60 * 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { success: false, message: 'Too many sign-ups from this network. Try again later.' },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
      );
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return NextResponse.json(
        { success: false, message: 'Email already exists' },
        { status: 400 }
      );
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    let displayId = undefined;
    if (role === 'CUSTOMER') {
      const lastCustomer = await User.findOne({
        role: 'CUSTOMER',
        displayId: { $exists: true },
      }).sort({ createdAt: -1 });
      let nextNum = 1;
      if (lastCustomer && lastCustomer.displayId) {
        const match = lastCustomer.displayId.match(/\d+$/);
        if (match) nextNum = parseInt(match[0], 10) + 1;
      }
      displayId = `CUST-${nextNum.toString().padStart(4, '0')}`;
    }

    const newUser = await User.create({
      firstName,
      lastName,
      email,
      phone: phoneDigits,
      password: hashedPassword,
      role,
      displayId,
    });

    // Restaurants and riders need admin approval: create their profile as PENDING
    // so it shows in the admin approval list (and not to customers yet).
    const fullName = `${firstName} ${lastName}`.trim();
    if (role === 'RESTAURANT') {
      await RestaurantProfile.create({
        restaurantId: String(newUser._id),
        restaurantName: String(body.restaurantName || fullName).slice(0, 80),
        approvalStatus: 'PENDING',
        storeStatus: 'CLOSED',
      });
    } else if (role === 'RIDER') {
      await RiderProfile.create({
        riderId: String(newUser._id),
        name: fullName,
        phone: phoneDigits,
        approvalStatus: 'PENDING',
        status: 'Offline',
      });
    }

    const response = NextResponse.json({
      success: true,
      approvalStatus: role === 'CUSTOMER' ? 'APPROVED' : 'PENDING',
      userId: newUser._id,
      user: {
        firstName,
        lastName,
        email,
        role,
        name: `${firstName} ${lastName}`.trim(),
      },
    });
    const token = await createSessionToken({
      userId: String(newUser._id),
      role: role as Role,
    });
    response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
    return response;
  } catch (error) {
    console.error('Registration error:', error);
    return NextResponse.json(
      { success: false, message: 'Unable to register account' },
      { status: 500 }
    );
  }
}
