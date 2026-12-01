import { NextResponse } from 'next/server';
import dbConnect from '@/lib/mongodb';
import MenuItem from '@/models/MenuItem';

/** GET /api/search?q=noodle — restaurants that sell a dish matching the words (public). */
export async function GET(request: Request) {
  const q = String(new URL(request.url).searchParams.get('q') || '').trim().slice(0, 60);
  if (q.length < 2) return NextResponse.json({ success: true, restaurantIds: [], dishes: [] });
  await dbConnect();
  const pattern = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const items = await MenuItem.find({ isAvailable: { $ne: false }, $or: [{ name: pattern }, { category: pattern }] })
    .select('restaurantId name price')
    .limit(300)
    .lean<Array<{ restaurantId: string; name: string; price: number }>>();
  const dishesByRestaurant: Record<string, string[]> = {};
  for (const it of items) {
    const list = (dishesByRestaurant[it.restaurantId] ||= []);
    if (list.length < 3) list.push(it.name);
  }
  return NextResponse.json({ success: true, restaurantIds: Object.keys(dishesByRestaurant), dishesByRestaurant });
}
