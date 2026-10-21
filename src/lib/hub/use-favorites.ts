"use client";
import { useMemo, useState } from "react";
import { useAuth } from "@/lib/core/auth-store";
import { toggleFavorite } from "./entity-model";

/**
 * Favorites (keys like `dev:<id>` / `ha:<entity_id>`): stored in the signed-in user's account
 * preferences on the hub (so they follow the user across devices); a paired session without an
 * account keeps them for this tab only.
 */
export function useFavorites(): [Set<string>, (key: string) => void] {
  const me = useAuth((s) => s.me);
  const update = useAuth((s) => s.updatePreferences);
  const [local, setLocal] = useState<string[]>([]);
  const stored = me?.preferences.favorites;
  const list = useMemo(() => (me ? (stored ?? []) : local), [me, stored, local]);
  const set = useMemo(() => new Set(list), [list]);
  const toggle = (key: string) => {
    const next = toggleFavorite(list, key);
    if (me) void update({ favorites: next });
    else setLocal(next);
  };
  return [set, toggle];
}
