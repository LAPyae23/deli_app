import mongoose from 'mongoose';


const MONGODB_URI = process.env.MONGODB_URI!;

if (!MONGODB_URI) {
  throw new Error('Please define the MONGODB_URI environment variable inside .env.local');
}


let cached = (global as any).mongoose;

if (!cached) {
  cached = (global as any).mongoose = { conn: null, promise: null };
}

/**
 * Build every model's indexes once the connection is open. Models are
 * compiled before we connect (and bufferCommands is off), so Mongoose's own
 * automatic index build fails silently — without this a fresh database has
 * no unique indexes (duplicate emails, promo codes used twice, …).
 */
async function ensureIndexes() {
  try {
    await Promise.all([
      import('@/models/Order'),
      import('@/models/User'),
      import('@/models/CustomerProfile'),
      import('@/models/RestaurantProfile'),
      import('@/models/RiderProfile'),
      import('@/models/MenuItem'),
      import('@/models/Message'),
      import('@/models/Parcel'),
      import('@/models/PromoCode'),
      import('@/models/PromoRedemption'),
      import('@/models/GroupOrder'),
      import('@/models/ErrorLog'),
      import('@/models/StoredImage'),
      import('@/models/Approval'),
      import('@/models/RiderRoute'),
      import('@/models/SystemConfig'),
      import('@/lib/rateLimit'),
      import('@/lib/sharedCache'),
      import('@/lib/push'),
    ]);
    const results = await Promise.allSettled(
      Object.values(mongoose.models).map((model) => model.createIndexes())
    );
    results.forEach((r, i) => {
      if (r.status === 'rejected') {
        console.warn(`Index build failed for ${Object.keys(mongoose.models)[i]}:`, r.reason?.message || r.reason);
      }
    });
  } catch (error) {
    console.warn('Index build skipped:', error);
  }
}

async function dbConnect() {
  const readyState = mongoose.connection.readyState;
  // 0 = disconnected, 3 = disconnecting — drop the stale cache so the next
  // request opens a fresh pool instead of hanging on a closed monitor.
  if (readyState === 0 || readyState === 3) {
    cached.conn = null;
    cached.promise = null;
  }

  if (cached.conn && readyState === 1) {
    return cached.conn;
  }

  if (!cached.promise) {
    const opts = {
      bufferCommands: false,
      // Free Atlas (M0) allows ~500 connections in total and Vercel can run many
      // instances at once, so each instance keeps a small pool and lets idle ones go.
      maxPoolSize: 4,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 8000,
      socketTimeoutMS: 45000,
      maxIdleTimeMS: 10_000,
    };

    cached.promise = mongoose.connect(MONGODB_URI, opts).then(async (conn) => {
      await ensureIndexes();
      // Old seed data: orders flagged unassigned that already have a rider.
      await conn.connection.db
        ?.collection('orders')
        .updateMany({ unassigned: true, riderId: { $nin: [null, ''], $exists: true } }, { $set: { unassigned: false } })
        .catch((error: unknown) => console.warn('Order flag repair skipped:', error));
      try {
        const { ensureDemoAccountsReady } = await import('@/lib/demoSetup');
        await ensureDemoAccountsReady();
      } catch (error) {
        console.warn('Demo account setup skipped:', error);
      }
      return conn;
    });
  }
  
  try {
    cached.conn = await cached.promise;
  } catch (e) {
    cached.promise = null;
    throw e;
  }

  return cached.conn;
}

export default dbConnect;