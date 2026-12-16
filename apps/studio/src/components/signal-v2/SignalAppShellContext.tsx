"use client";

import { UiCommandScope } from "../ui/UiCommandEntries";
import { createContext, type ReactNode } from "react";

import type { AppNavigation } from "@/lib/navigation/app-navigation";

/**
 * Set when the listening workspace is mounted inside the single app. The
 * workspace then draws the app's sidebar and writes the app's addresses.
 * Without it, the workspace behaves as it does under `/signal`.
 */
export type SignalAppShell = {
  brandSlug: string;
  person?: string;
  clientPreview?: boolean;
  navigation: AppNavigation;
};

export const SignalAppShellContext = createContext<SignalAppShell | null>(null);

export function SignalAppShellProvider({
  children,
  value
}: {
  children: ReactNode;
  value: SignalAppShell;
}) {
  return <SignalAppShellContext.Provider value={value}><UiCommandScope key={value.navigation.preference+":"+value.brandSlug}>{children}</UiCommandScope></SignalAppShellContext.Provider>;
}
