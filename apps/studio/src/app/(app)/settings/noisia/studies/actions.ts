"use server";
import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";
import { requireAppUser } from "@/lib/auth/app-guards";
import { canConfigure } from "@/lib/business-features";
import { pool } from "@/lib/db";
import { act } from "@/lib/study-style/settings";

async function scope() {
  const { appUser } = await requireAppUser("/settings/noisia/studies");
  if (!canConfigure(appUser)) notFound();
  return { actorId: appUser.id };
}
export async function editStyle(input: unknown) {
  return act(pool, await scope(), await getLocale(), input);
}
