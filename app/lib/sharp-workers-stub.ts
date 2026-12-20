/**
 * Cloudflare Workers cannot load the native Sharp binary.
 * The Cloudflare Vite build aliases `sharp` to this stub so the Worker bundle
 * never evaluates Sharp. Vercel/Node continues to import the real package.
 */
export default function sharpWorkersUnavailable(): never {
  throw new Error("Sharp is unavailable on Cloudflare Workers.");
}
