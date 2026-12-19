/**
 * Safe Polaris App Home `s-*` CallbackEvent readers.
 *
 * `event.currentTarget` is null after the listener returns. Always call these
 * synchronously in the handler body — never inside a deferred `setState` updater.
 */

function asValueCarrier(
  node: EventTarget | null | undefined,
): { value?: unknown; checked?: unknown } | null {
  if (!node || typeof node !== "object") return null;
  return node as { value?: unknown; checked?: unknown };
}

export function readPolarisFieldValue(e: Event | null | undefined): string {
  const cur = asValueCarrier(e?.currentTarget);
  if (cur && typeof cur.value === "string") return cur.value;
  const tgt = asValueCarrier(e?.target);
  if (tgt && typeof tgt.value === "string") return tgt.value;
  return "";
}

export function readPolarisCheckboxChecked(e: Event | null | undefined): boolean {
  const cur = asValueCarrier(e?.currentTarget);
  if (cur && typeof cur.checked === "boolean") return cur.checked;
  const tgt = asValueCarrier(e?.target);
  if (tgt && typeof tgt.checked === "boolean") return Boolean(tgt.checked);
  return false;
}
