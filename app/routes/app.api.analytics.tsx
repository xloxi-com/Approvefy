import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { getAnalytics } from "../models/registration-analytics.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const privateNoStoreHeaders = {
    "Content-Type": "application/json",
    "Cache-Control": "private, no-store, max-age=0",
    "CDN-Cache-Control": "no-store",
    "Vercel-CDN-Cache-Control": "no-store",
  };
  const { session } = await authenticate.admin(request);
  const shop = session?.shop ?? "";
  if (!shop) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: privateNoStoreHeaders,
    });
  }

  try {
    const analytics = await getAnalytics(shop);
    return new Response(JSON.stringify(analytics), {
      headers: privateNoStoreHeaders,
    });
  } catch (error) {
    console.error("Error loading analytics", error);
    return new Response(JSON.stringify({ error: "Failed to load analytics" }), {
      status: 500,
      headers: privateNoStoreHeaders,
    });
  }
};

