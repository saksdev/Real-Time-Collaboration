import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json({
    service: 'DocSync PRO',
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
}
