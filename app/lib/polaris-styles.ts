import polarisStylesHref from "@shopify/polaris/build/esm/styles.css?url";

export { polarisStylesHref };

let pendingPolarisStyles: Promise<boolean> | undefined;

/**
 * Client-only: resolves once the Polaris React stylesheet has loaded (`true`) or failed (`false`),
 * so lazily rendered Polaris React UI never paints unstyled. Server renders the `<link>` inline instead.
 * A failed load is not cached, so the next caller retries.
 */
export function loadPolarisStyles(): Promise<boolean> {
  if (typeof document === "undefined") return Promise.resolve(true);
  pendingPolarisStyles ??= new Promise<boolean>((resolve) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = polarisStylesHref;
    link.onload = () => resolve(true);
    link.onerror = () => {
      link.remove();
      pendingPolarisStyles = undefined;
      resolve(false);
    };
    document.head.appendChild(link);
  });
  return pendingPolarisStyles;
}
