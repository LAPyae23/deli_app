import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** GET /api/auth/me — who the session cookie belongs to right now ({ signedIn:false } when none). */
export async function GET(request: Request) {
  const session = getSession(request);
  if (!session) return NextResponse.json({ success: true, signedIn: false });
  return NextResponse.json({ success: true, signedIn: true, userId: session.userId, role: session.role });
}
