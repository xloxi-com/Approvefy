import type { AppLoadContext, EntryContext } from "react-router";
import { ServerRouter } from "react-router";
import { isbot } from "isbot";
import { renderToReadableStream } from "react-dom/server";
import { addDocumentResponseHeaders } from "./shopify.server";
import {
  applyServerTimingHeaders,
  runWithRequestTiming,
  timeAsync,
} from "./lib/request-timing.server";

export const streamTimeout = 5_000;

export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  _loadContext: AppLoadContext,
) {
  return runWithRequestTiming(request, async () => {
    addDocumentResponseHeaders(request, responseHeaders);

    let shellRendered = false;
    const userAgent = request.headers.get("user-agent");

    const body = await timeAsync("ssrMs", () =>
      renderToReadableStream(
        <ServerRouter context={routerContext} url={request.url} />,
        {
          signal: AbortSignal.timeout(streamTimeout + 1_000),
          onError(error: unknown) {
            responseStatusCode = 500;
            if (shellRendered) {
              console.error(error);
            }
          },
        },
      ),
    );
    shellRendered = true;

    if ((userAgent && isbot(userAgent)) || routerContext.isSpaMode) {
      await body.allReady;
    }

    responseHeaders.set("Content-Type", "text/html");
    applyServerTimingHeaders(responseHeaders);
    return new Response(body, {
      headers: responseHeaders,
      status: responseStatusCode,
    });
  });
}
