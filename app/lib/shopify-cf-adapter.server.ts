/**
 * Cloudflare Workers Shopify adapter.
 * `@shopify/shopify-app-react-router` already loads the Web API adapter.
 * Workers still need the official `@shopify/shopify-api/adapters/cf-worker`
 * runtime wiring because the React Router package only ships a Node adapter.
 */
import { cfWorkerAdapterInitialized } from "@shopify/shopify-api/adapters/cf-worker";
import { setAbstractRuntimeString } from "@shopify/shopify-api/runtime";

if (!cfWorkerAdapterInitialized) {
  throw new Error("Failed to initialize Cloudflare Worker adapter");
}

setAbstractRuntimeString(() => "React Router (Cloudflare Workers)");
