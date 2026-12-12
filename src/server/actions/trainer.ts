"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { requireTrainer } from "@/server/auth/guards";
import { hashPassword } from "@/server/auth/session";
import { EXERCISE_CATEGORIES } from "@/lib/enums";
import { saveTrainingPass } from "@/server/training-pass";

export type FormState = {
  error?: string;
  fieldErrors?: Record<string, string | undefined>;
};

export async function updateTrainingPassAction(formData: FormData) {
  const trainer = await requireTrainer();
  const clientId = String(formData.get("clientId") ?? "");
  const totalSessions = Number(formData.get("totalSessions") ?? 0);
  const purchasedAtInput = String(formData.get("purchasedAt") ?? "").trim();
  if (!Number.isInteger(totalSessions) || totalSessions < 0 || totalSessions > 50) return;
  const purchasedAt = parseLocalDate(purchasedAtInput);
  if (purchasedAtInput && !purchasedAt) return;
  const saved = await db.$transaction((tx) => saveTrainingPass(tx, { clientId, trainerId: trainer.trainerId, totalSessions, purchasedAt }));
  if (!saved) return;
  revalidatePath(`/klienti/${clientId}`);
  revalidatePath("/profil");
  revalidatePath("/karta");
  revalidatePath("/karty");
  revalidatePath(`/karty/${clientId}`);
}

function parseLocalDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T12:00:00+02:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export async function setTrainingPassUsageAction(clientId: string, slot: number) {
  const trainer = await requireTrainer();
  const pass = await db.trainingPass.findFirst({ where: { clientId, client: { trainerId: trainer.trainerId } } });
  if (!pass || !Number.isInteger(slot) || slot < 0 || slot >= pass.totalSessions) return;
  const usedSessions = slot < pass.usedSessions ? slot : slot + 1;
  await db.$transaction(async (tx) => {
    if (slot < pass.usedSessions) {
      // Zrušení kolečka ruší i následující vstupy, stejně jako dřívější
      // chování karty, a odstraní jejich uložená data.
      await tx.trainingPassUsage.deleteMany({
        where: { trainingPassId: pass.id, slot: { gte: slot } },
      });
    } else {
      // Běžné použití je postupné. Pokud trenér přeskočí více koleček,
      // doplníme dnešní datum i chybějícím vstupům, protože byly označeny
      // stejnou akcí.
      await tx.trainingPassUsage.createMany({
        data: Array.from({ length: slot - pass.usedSessions + 1 }, (_, offset) => ({
          trainingPassId: pass.id,
          slot: pass.usedSessions + offset,
          usedAt: new Date(),
        })),
      });
    }
    await tx.trainingPass.update({ where: { id: pass.id }, data: { usedSessions } });
  });
  revalidatePath(`/karty/${clientId}`);
  revalidatePath("/karty");
  revalidatePath("/karta");
}

const ClientSchema = z.object({
  name: z.string().trim().min(2, "Zadejte jméno klienta."),
  email: z
    .string()
    .trim()
    .min(1, "Zadejte e-mail.")
    .email("E-mail nemá správný tvar."),
  password: z
    .string()
    .min(8, "Heslo musí mít alespoň 8 znaků.")
    .max(200, "Heslo je příliš dlouhé."),
});

export async function createClientAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const trainer = await requireTrainer();

  const parsed = ClientSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    const f = parsed.error.flatten().fieldErrors;
    return {
      fieldErrors: {
        name: f.name?.[0],
        email: f.email?.[0],
        password: f.password?.[0],
      },
    };
  }

  const email = parsed.data.email.toLowerCase();

  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    return {
      fieldErrors: { email: "Uživatel s tímto e-mailem už existuje." },
    };
  }

  try {
    const user = await db.user.create({
      data: {
        email,
        name: parsed.data.name,
        passwordHash: await hashPassword(parsed.data.password),
        role: "CLIENT",
      },
    });
    await db.client.create({
      data: { userId: user.id, trainerId: trainer.trainerId },
    });
  } catch (error) {
    console.error("createClientAction", error);
    return { error: "Nepodařilo se vytvořit klienta. Zkuste to prosím znovu." };
  }

  revalidatePath("/klienti");
  revalidatePath("/treninky");
  revalidatePath("/treninky/novy");
  redirect("/klienti");
}

export async function setClientArchivedAction(
  clientId: string,
  archived: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const trainer = await requireTrainer();
  const client = await db.client.findFirst({
    where: { id: clientId, trainerId: trainer.trainerId },
    select: { id: true },
  });

  if (!client) return { ok: false, error: "Klient nebyl nalezen." };

  try {
    const ownedClient = await db.client.findUnique({
      where: { id: client.id },
      select: { userId: true },
    });
    if (!ownedClient) return { ok: false, error: "Klient nebyl nalezen." };

    await db.$transaction([
      db.client.update({
        where: { id: client.id },
        data: { status: archived ? "ARCHIVED" : "ACTIVE" },
      }),
      // Při archivaci klienta okamžitě odhlásíme na všech zařízeních.
      // Při obnovení žádnou relaci nevytváříme; klient se přihlásí znovu sám.
      ...(archived
        ? [db.session.deleteMany({ where: { userId: ownedClient.userId } })]
        : []),
    ]);
  } catch (error) {
    console.error("setClientArchivedAction", error);
    return { ok: false, error: "Stav klienta se nepodařilo změnit." };
  }

  revalidatePath("/klienti");
  revalidatePath(`/klienti/${client.id}`);
  revalidatePath("/prehled");
  return { ok: true };
}

export async function renameClientAction(
  clientId: string,
  name: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const trainer = await requireTrainer();
  const parsedName = z.string().trim().min(2).max(100).safeParse(name);
  if (!parsedName.success) {
    return { ok: false, error: "Jméno musí mít 2 až 100 znaků." };
  }

  const client = await db.client.findFirst({
    where: { id: clientId, trainerId: trainer.trainerId },
    select: { id: true, userId: true },
  });
  if (!client) return { ok: false, error: "Klient nebyl nalezen." };

  try {
    await db.user.update({
      where: { id: client.userId },
      data: { name: parsedName.data },
    });
  } catch (error) {
    console.error("renameClientAction", error);
    return { ok: false, error: "Klienta se nepodařilo přejmenovat." };
  }

  revalidatePath("/klienti");
  revalidatePath(`/klienti/${client.id}`);
  revalidatePath("/prehled");
  revalidatePath("/analytika");
  return { ok: true };
}

export async function deleteClientPermanentlyAction(
  clientId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const trainer = await requireTrainer();
  const client = await db.client.findFirst({
    where: { id: clientId, trainerId: trainer.trainerId },
    select: { id: true, userId: true, user: { select: { role: true } } },
  });

  if (!client) return { ok: false, error: "Klient nebyl nalezen." };

  try {
    if (client.user.role === "CLIENT") {
      // Smazání uživatele kaskádově odstraní klientský profil, relace i relace účtu.
      await db.user.delete({ where: { id: client.userId } });
    } else {
      // Admin může mít klientský profil pod stejným účtem. Jeho admin účet zachováme.
      await db.client.delete({ where: { id: client.id } });
    }
  } catch (error) {
    console.error("deleteClientPermanentlyAction", error);
    return { ok: false, error: "Klienta se nepodařilo trvale smazat." };
  }

  revalidatePath("/klienti");
  revalidatePath("/treninky");
  revalidatePath("/karty");
  revalidatePath("/prehled");
  return { ok: true };
}

const ExerciseSchema = z.object({
  name: z.string().trim().min(2, "Zadejte název cviku."),
  category: z.enum(EXERCISE_CATEGORIES, {
    message: "Vyberte kategorii.",
  }),
  muscleGroup: z.string().trim().min(2, "Zadejte svalovou skupinu."),
  equipment: z.string().trim().optional(),
  instructions: z.string().trim().optional(),
  trackingType: z.enum(["WEIGHT_REPS", "TIME"]),
  mediaKind: z.enum(["IMAGE", "VIDEO"]).optional(),
  mediaUrl: z.union([z.literal(""), z.url("Zadejte platný odkaz na médium.")]).optional(),
});

export async function createExerciseAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const trainer = await requireTrainer();

  const parsed = ExerciseSchema.safeParse({
    name: formData.get("name"),
    category: formData.get("category"),
    muscleGroup: formData.get("muscleGroup"),
    equipment: formData.get("equipment") || undefined,
    instructions: formData.get("instructions") || undefined,
    trackingType: formData.get("trackingType"),
    mediaKind: String(formData.get("mediaKind") || "IMAGE"),
    mediaUrl: String(formData.get("mediaUrl") || ""),
  });

  if (!parsed.success) {
    const f = parsed.error.flatten().fieldErrors;
    return {
      fieldErrors: {
        name: f.name?.[0],
        category: f.category?.[0],
        muscleGroup: f.muscleGroup?.[0],
      },
    };
  }

  try {
    await db.exercise.create({
      data: {
        trainerId: trainer.trainerId,
        name: parsed.data.name,
        category: parsed.data.category,
        muscleGroup: parsed.data.muscleGroup,
        equipment: parsed.data.equipment || null,
        instructions: parsed.data.instructions || null,
        trackingType: parsed.data.trackingType,
        description: parsed.data.instructions?.slice(0, 120) ?? null,
        media: parsed.data.mediaUrl
          ? { create: { kind: parsed.data.mediaKind ?? "IMAGE", storageKey: parsed.data.mediaUrl } }
          : undefined,
      },
    });
  } catch (error) {
    // Unikátní index (trainerId, name) — stejný cvik už existuje.
    console.error("createExerciseAction", error);
    return { fieldErrors: { name: "Cvik s tímto názvem už máte založený." } };
  }

  revalidatePath("/cviky");
  revalidatePath("/treninky");
  const navrat = formData.get("navrat");
  redirect(
    typeof navrat === "string" && navrat.startsWith("/treninky/")
      ? navrat
      : "/cviky",
  );
}

export async function updateExerciseAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const trainer = await requireTrainer();
  const id = String(formData.get("id") ?? "");

  const parsed = ExerciseSchema.safeParse({
    name: formData.get("name"),
    category: formData.get("category"),
    muscleGroup: formData.get("muscleGroup"),
    equipment: formData.get("equipment") || undefined,
    instructions: formData.get("instructions") || undefined,
    trackingType: formData.get("trackingType"),
    mediaKind: String(formData.get("mediaKind") || "IMAGE"),
    mediaUrl: String(formData.get("mediaUrl") || ""),
  });

  if (!parsed.success) {
    const f = parsed.error.flatten().fieldErrors;
    return {
      fieldErrors: {
        name: f.name?.[0],
        category: f.category?.[0],
        muscleGroup: f.muscleGroup?.[0],
      },
    };
  }

  // Cvik musí patřit přihlášenému trenérovi.
  const existing = await db.exercise.findFirst({
    where: { id, trainerId: trainer.trainerId },
    select: { id: true },
  });
  if (!existing) return { error: "Cvik nebyl nalezen." };

  try {
    await db.exercise.update({
      where: { id: existing.id },
      data: {
        name: parsed.data.name,
        category: parsed.data.category,
        muscleGroup: parsed.data.muscleGroup,
        equipment: parsed.data.equipment || null,
        instructions: parsed.data.instructions || null,
        trackingType: parsed.data.trackingType,
        description: parsed.data.instructions?.slice(0, 120) ?? null,
        media: {
          // Neuklidit fotografie pořízené pro jednotlivé klienty při úpravě
          // obecné položky knihovny cviků.
          deleteMany: {
            clientId: null,
            NOT: { storageKey: { startsWith: "/uploads/" } },
          },
          ...(parsed.data.mediaUrl
            ? { create: { kind: parsed.data.mediaKind ?? "IMAGE", storageKey: parsed.data.mediaUrl } }
            : {}),
        },
      },
    });
  } catch (error) {
    console.error("updateExerciseAction", error);
    return { fieldErrors: { name: "Cvik s tímto názvem už máte založený." } };
  }

  revalidatePath("/cviky");
  redirect("/cviky");
}

/**
 * Smaže cvik. Cvik použitý v šabloně nebo v odcvičeném tréninku smazat nelze —
 * historii klientů nesmíme rozbít.
 */
export async function deleteExerciseAction(
  exerciseId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const trainer = await requireTrainer();

  const exercise = await db.exercise.findFirst({
    where: { id: exerciseId, trainerId: trainer.trainerId },
    select: {
      id: true,
      name: true,
      _count: { select: { templateExercises: true, workoutExercises: true } },
    },
  });
  if (!exercise) return { ok: false, error: "Cvik nebyl nalezen." };

  if (exercise._count.templateExercises > 0) {
    return {
      ok: false,
      error: "Cvik je použitý v tréninku. Nejdřív ho z tréninků odeberte.",
    };
  }
  if (exercise._count.workoutExercises > 0) {
    return {
      ok: false,
      error:
        "Cvik už klienti odcvičili, proto ho nelze smazat — smazáním by zmizela jejich historie.",
    };
  }

  await db.exercise.delete({ where: { id: exercise.id } });
  revalidatePath("/cviky");
  return { ok: true };
}
