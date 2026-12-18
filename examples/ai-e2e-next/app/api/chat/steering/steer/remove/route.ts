import { getSteering } from '../../steering-store';

export async function POST(req: Request) {
  const body = await req.json();

  if (typeof body.id !== 'string' || typeof body.messageId !== 'string') {
    return Response.json(
      { error: 'Missing chat id or message id' },
      { status: 400 },
    );
  }

  const removed = getSteering(body.id)?.remove(body.messageId) ?? false;

  return Response.json({ removed });
}
