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
    let renderSettled = false;
    const userAgent = request.headers.get("user-agent");

    // AbortSignal.timeout() cannot be cancelled: when waitUntil keeps the isolate alive, it fires
    // after the stream closed and React reports "ReadableStream is closed". Clear it on completion.
    const abortController = new AbortController();
    const abortTimer = setTimeout(() => {
      if (!renderSettled) abortController.abort(new Error("SSR stream timeout"));
    }, streamTimeout + 1_000);
    const settleRender = () => {
      renderSettled = true;
      clearTimeout(abortTimer);
    };

    let body: Awaited<ReturnType<typeof renderToReadableStream>>;
    try {
      body = await timeAsync("ssrMs", () =>
        renderToReadableStream(
          <ServerRouter context={routerContext} url={request.url} />,
          {
            signal: abortController.signal,
            onError(error: unknown) {
              if (renderSettled) return;
              responseStatusCode = 500;
              if (shellRendered) {
                console.error(error);
              }
            },
          },
        ),
      );
    } catch (error) {
      settleRender();
      throw error;
    }
    shellRendered = true;
    body.allReady.then(settleRender, settleRender);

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
