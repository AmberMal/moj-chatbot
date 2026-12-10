"use server";

import { refresh } from "next/cache";
import { getCurrentUser, isAdminEmail } from "../../../lib/auth";
import { logSecurityEvent, setUserBlocked } from "../../../lib/supabase";

// Lekcja 11, Warsztat 2: blokada / odblokowanie konta. Akcję serwera można wywołać zwykłym zapytaniem POST,
// więc KAŻDE wywołanie od nowa sprawdza zalogowaną osobę i ADMIN_EMAILS na serwerze; identyfikator konta
// z przeglądarki sprawdza setUserBlocked (UUID, istniejące konto, nie siebie, nie administratora).
export async function changeUserBlock(targetId: unknown, block: unknown): Promise<{ ok: boolean; message: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Sesja wygasła. Zaloguj się ponownie." };
  if (!isAdminEmail(user.email)) {
    await logSecurityEvent(user, "brak dostępu", "akcja blokady konta bez uprawnień administratora");
    return { ok: false, message: "Brak dostępu." };
  }
  if (typeof block !== "boolean") return { ok: false, message: "Nieprawidłowe dane." };
  try {
    const result = await setUserBlocked({ id: user.id, email: user.email }, targetId, block);
    if (result.ok) refresh();
    return result;
  } catch (error) {
    console.error(`[Amber] /admin/users – błąd: ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}`);
    return { ok: false, message: "Nie udało się zmienić stanu konta. Spróbuj ponownie." };
  }
}
