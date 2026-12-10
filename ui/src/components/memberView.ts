// Pure helpers for Settings → PreLab 계정 and 운영자 (MembersSettings.tsx).
import type { BadgeVariant } from "./ui/Badge";

export type MemberStatus = "pending" | "approved" | "rejected" | "suspended";

/** Millionths of a dollar as "$1.24", rounded up to the cent. */
export function formatUsd(micros: number | undefined): string {
  const cents = Math.ceil(Math.max(0, micros ?? 0) / 10_000);
  return "$" + (cents / 100).toFixed(2);
}

export type SignupFields = { name: string; email: string; password: string; confirm: string };

/** The first field that needs fixing, or null when the form can be sent. */
export function signupProblem(fields: SignupFields): "name" | "email" | "password" | "confirm" | null {
  if (!fields.name.trim()) return "name";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email.trim())) return "email";
  if (fields.password.length < 8) return "password";
  if (fields.password !== fields.confirm) return "confirm";
  return null;
}

export function statusTone(status: string): BadgeVariant {
  if (status === "approved") return "success";
  if (status === "pending") return "warning";
  if (status === "suspended" || status === "rejected") return "error";
  return "default";
}

/** A monthly cap typed in dollars, or null if it is not a plain amount. */
export function capFromInput(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  return Number(trimmed);
}
