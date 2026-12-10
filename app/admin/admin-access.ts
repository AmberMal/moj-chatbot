import { redirect } from "next/navigation";
import { getCurrentUser, isAdminEmail, type CurrentUser } from "../../lib/auth";
import { loginUrl } from "../../lib/amber-auth-redirect";
import { logSecurityEvent } from "../../lib/supabase";

// Lekcja 11, Warsztat 2: jedno sprawdzenie dostępu dla stron panelu – tak jak /admin/security:
// 1) zalogowana osoba (bez niej /login), 2) e-mail z ADMIN_EMAILS na serwerze, ZANIM przeczytamy jakiekolwiek dane.
// Konto spoza listy: „Brak dostępu” + ślad w security_events.
export async function adminForPage(path: string): Promise<{ admin: CurrentUser } | { admin: null }> {
  const user = await getCurrentUser();
  if (!user) redirect(loginUrl(path));
  if (!isAdminEmail(user.email)) {
    await logSecurityEvent(user, "brak dostępu", `panel ${path} bez uprawnień administratora`);
    return { admin: null };
  }
  return { admin: user };
}
