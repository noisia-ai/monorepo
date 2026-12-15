import { db } from "@/lib/db";
import { canManageTeam } from "@/lib/auth/roles";
import { getAuthenticatedAppUser } from "@/lib/auth/session";
import { applyTeamUserAccessChange } from "@/lib/auth/team-access";
import { forbidden, unauthorized, validationError } from "@/lib/api/responses";
import { updateUserSchema } from "@/lib/validation/team";

// Cambiar rol / organización / estado (activo|suspendido) de un usuario.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAuthenticatedAppUser();
  if (!session) return unauthorized();
  // Un admin suspendido no administra: sin esto podía reactivarse a sí mismo.
  if (session.appUser.status !== "active") return forbidden();
  if (!canManageTeam(session.appUser.primaryRole)) return forbidden();

  const id = (await params).id.toLowerCase();
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(id)) return forbidden();
  const parsed = updateUserSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return validationError(parsed.error);

  // No te puedes bloquear a ti mismo (suspender o quitarte el rol de admin).
  const isSelf = id === session.appUser.id;
  if (isSelf && (parsed.data.status === "suspended" || (parsed.data.primary_role && parsed.data.primary_role !== "noisia_admin"))) {
    return Response.json(
      { error: "self_lockout", message: "No puedes suspenderte ni quitarte tu propio rol de admin." },
      { status: 422 }
    );
  }

  const result = await db.transaction((tx) => applyTeamUserAccessChange(tx, session.appUser.id, id, parsed.data));
  if ("data" in result) return Response.json(result);
  if (result.error === "forbidden") return forbidden();
  if (result.error === "not_found") {
    return Response.json({ error: result.error, message: "Usuario no encontrado." }, { status: 404 });
  }
  return Response.json({
    error: result.error,
    message: result.error === "organization_required"
      ? "Los roles de cliente requieren una organización." : "Organización no encontrada."
  }, { status: 422 });
}
