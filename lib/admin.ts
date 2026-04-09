import { createHash } from "node:crypto";

export const ADMIN_COOKIE_NAME = "qr_mcq_admin";
export const ADMIN_COOKIE_MAX_AGE = 60 * 60 * 12;

function hashValue(value: string) {
  return createHash("sha256").update(`qr-mcq:${value}`).digest("hex");
}

export function getAdminPassword() {
  return (process.env.ADMIN_PASSWORD || "change-me").trim();
}

export function getAdminToken() {
  return hashValue(getAdminPassword());
}

export function isValidAdminPassword(password: string) {
  return password === getAdminPassword();
}

export function isAuthorizedAdminCookie(cookieValue?: string | null) {
  return Boolean(cookieValue && cookieValue === getAdminToken());
}
