import { cookies } from "next/headers";

import { AdminPanel } from "@/components/AdminPanel";
import { ADMIN_COOKIE_NAME, isAuthorizedAdminCookie } from "@/lib/admin";

export default async function AdminPage() {
  const cookieStore = await cookies();
  const authorized = isAuthorizedAdminCookie(cookieStore.get(ADMIN_COOKIE_NAME)?.value);

  return <AdminPanel initialAuthorized={authorized} />;
}
