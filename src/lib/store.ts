import { useCallback, useSyncExternalStore } from "react";

// Tiny persisted key/value store: state survives switching tabs (components unmount) and page reloads (localStorage).
const mem = new Map<string, unknown>();
const subs = new Map<string, Set<() => void>>();
const PREFIX = "udx:";

function read<T>(key: string, init: T): T {
  if (mem.has(key)) return mem.get(key) as T;
  let v = init;
  try { const s = localStorage.getItem(PREFIX + key); if (s != null) v = JSON.parse(s) as T; } catch { /* storage unavailable */ }
  mem.set(key, v);
  return v;
}

export function usePersisted<T>(key: string, init: T): [T, (v: T | ((p: T) => T)) => void] {
  const sub = useCallback((cb: () => void) => { (subs.get(key) ?? subs.set(key, new Set()).get(key)!).add(cb); return () => subs.get(key)!.delete(cb); }, [key]);
  const value = useSyncExternalStore(sub, () => read(key, init));
  const set = useCallback((v: T | ((p: T) => T)) => {
    const next = typeof v === "function" ? (v as (p: T) => T)(read(key, init)) : v;
    mem.set(key, next);
    try { localStorage.setItem(PREFIX + key, JSON.stringify(next)); } catch { /* quota / private mode */ }
    subs.get(key)?.forEach((cb) => cb());
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return [value, set];
}

/** Raw (non-JSON) text kept in localStorage, e.g. an uploaded CSV. */
export function saveText(key: string, text: string | null): string | null {
  try { if (text == null) localStorage.removeItem(PREFIX + key); else localStorage.setItem(PREFIX + key, text); return null; }
  catch (e) { return String((e as Error).name ?? e); }
}
export const loadText = (key: string): string | null => { try { return localStorage.getItem(PREFIX + key); } catch { return null; } };
