import { useSyncExternalStore } from "react";

const subscribeNever = () => () => {};

/** `false` during SSR and the hydration render, `true` on every client render after that. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
}

/**
 * SSR (Workers/Vercel) runs in UTC with the runtime's default ICU locale, while the merchant's browser
 * has its own time zone and locale — formatting both ways would differ and break hydration (React
 * #418/#425/#423). Before hydration, format with a fixed locale in UTC so server and first client
 * render match; afterwards use the browser's time zone (and locale when none is given).
 */
export function formatDateForRender(
  value: string | number | Date | null | undefined,
  hydrated: boolean,
  options: Intl.DateTimeFormatOptions,
  locale?: string,
): string | null {
  if (value == null || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const resolvedLocale = locale || (hydrated ? undefined : "en-US");
  const resolvedOptions = hydrated ? options : { ...options, timeZone: "UTC" };
  try {
    return date.toLocaleString(resolvedLocale, resolvedOptions);
  } catch {
    return date.toISOString();
  }
}

/** Same components as `Date#toLocaleString()` with no options. */
export const DATE_TIME_DEFAULT: Intl.DateTimeFormatOptions = {};

export const DATE_TIME_MEDIUM: Intl.DateTimeFormatOptions = {
  dateStyle: "medium",
  timeStyle: "short",
};

export const DATE_SHORT: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "numeric",
};
