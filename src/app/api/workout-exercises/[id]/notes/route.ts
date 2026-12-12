import { db } from "@/server/db";
import { getSessionUser } from "@/server/auth/session";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user?.clientId) return Response.json({ error: "Přihlaste se." }, { status: 401 });
  const { id } = await context.params;
  const item = await db.workoutExercise.findFirst({ where: { id, workout: { clientId: user.clientId } }, select: { notes: { orderBy: { createdAt: "asc" }, select: { id: true, body: true } } } });
  if (!item) return Response.json({ error: "Cvik nebyl nalezen." }, { status: 404 });
  return Response.json(item.notes);
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user?.clientId) return Response.json({ error: "Přihlaste se jako klient." }, { status: 401 });
  const { id } = await context.params;
  const item = await db.workoutExercise.findFirst({
    where: { id, workout: { clientId: user.clientId } },
    include: { exercise: { select: { name: true } }, workout: { select: { client: { select: { trainer: { select: { userId: true } } } } } } },
  });
  if (!item) return Response.json({ error: "Cvik nebyl nalezen." }, { status: 404 });
  const data = await request.json().catch(() => null);
  const body = typeof data?.body === "string" ? data.body.trim() : "";
  if (!body || body.length > 2000) return Response.json({ error: "Napište poznámku do 2000 znaků." }, { status: 400 });
  await db.$transaction([
    db.note.create({ data: { authorId: user.id, scope: "WORKOUT_EXERCISE", workoutExerciseId: id, body } }),
    db.notification.create({ data: { userId: item.workout.client.trainer.userId, type: "NOTE_ADDED", title: `Poznámka ke cviku ${item.exercise.name}`, body: `${user.name}: ${body.slice(0, 120)}`, linkHref: "/klienti" } }),
  ]);
  return Response.json({ ok: true, body });
}
