import type { NextRequest } from 'next/server';
import { kasadaHandler } from './kasada/kasada-server';

export async function proxy(req: NextRequest) {
  if (req.method === 'POST') {
    if (process.env.NODE_ENV === 'development') {
      return;
    }
    return kasadaHandler(req);
  }
}

export const config = { matcher: ['/api/chat'] };
