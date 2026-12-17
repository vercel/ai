import { convertToModelMessages, safeValidateUIMessages } from 'ai';
import { getSteering } from '../steering-store';

export async function POST(req: Request) {
  const body = await req.json();

  if (typeof body.id !== 'string') {
    return Response.json({ error: 'Missing chat id' }, { status: 400 });
  }

  const validation = await safeValidateUIMessages({
    messages: [body.message],
  });

  if (!validation.success) {
    return Response.json({ error: 'Invalid message' }, { status: 400 });
  }

  const [message] = validation.data;
  const [modelMessage] = await convertToModelMessages([message]);

  if (message.role !== 'user' || modelMessage?.role !== 'user') {
    return Response.json(
      { error: 'Steering messages must be user messages' },
      { status: 400 },
    );
  }

  const steering = getSteering(body.id);

  if (steering == null) {
    return Response.json({ type: 'not-delivered' });
  }

  const outcome = steering.steer(modelMessage, { id: message.id });

  if (body.interrupt === true) {
    steering.interrupt(message.id);
  }

  return Response.json(await outcome);
}
