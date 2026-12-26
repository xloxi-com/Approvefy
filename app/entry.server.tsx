import type { AppLoadContext, EntryContext } from "react-router";
import { handleRequest as vercelHandleRequest } from "@vercel/react-router/entry.server";
import { addDocumentResponseHeaders } from "./shopify.server";
import {
  applyServerTimingHeaders,
  runWithRequestTiming,
  timeAsync,
} from "./lib/request-timing.server";

export { streamTimeout } from "@vercel/react-router/entry.server";

export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  reactRouterContext: EntryContext,
  loadContext?: AppLoadContext,
) {
  return runWithRequestTiming(request, async () => {
    addDocumentResponseHeaders(request, responseHeaders);
    const response = await timeAsync("ssrMs", () =>
      vercelHandleRequest(
        request,
        responseStatusCode,
        responseHeaders,
        reactRouterContext,
        loadContext,
      ),
    );
    applyServerTimingHeaders(response.headers);
    return response;
  });
}
