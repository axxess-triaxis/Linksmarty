"use client";

import { useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

/** false during SSR and the hydration pass, true after. Tests wait on data-hydrated. */
export function useHydrated(): boolean {
  return useSyncExternalStore(noSubscribe, () => true, () => false);
}
