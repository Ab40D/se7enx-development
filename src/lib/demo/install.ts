/**
 * Demo build only: answers same-origin /api/v1/* requests from the in-browser DemoHub instead of
 * the network. Installed before the app makes its first request.
 */
import { DEMO } from "./config";
import { DemoHub } from "./demo-hub";

const API = "/api/v1";
const PING_MS = 15_000;

let hub: DemoHub | null = null;

export function demoHub(): DemoHub {
  hub ??= new DemoHub();
  return hub;
}

function eventStream(target: DemoHub, signal: AbortSignal | null | undefined): Response {
  const encoder = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const emit = (event: string, data: unknown) => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      const unsubscribe = target.subscribe(emit);
      const ping = setInterval(() => emit("ping", {}), PING_MS);
      stop = () => {
        unsubscribe();
        clearInterval(ping);
      };
      signal?.addEventListener(
        "abort",
        () => {
          stop();
          controller.error(new DOMException("Aborted", "AbortError"));
        },
        { once: true },
      );
    },
    cancel() {
      stop();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
}

/** A fetch() that serves the demo API locally and passes everything else through. */
export function createDemoFetch(target: DemoHub, passthrough: typeof fetch, origin: string): typeof fetch {
  return async (input, init) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, origin);
    if (url.origin !== origin || !url.pathname.startsWith(`${API}/`)) return passthrough(input, init);
    const path = url.pathname.slice(API.length);
    const method = (init?.method ?? "GET").toUpperCase();
    if (path === "/events") return eventStream(target, init?.signal);
    let body: Record<string, unknown> = {};
    if (typeof init?.body === "string") {
      try {
        body = JSON.parse(init.body) as Record<string, unknown>;
      } catch {
        body = {};
      }
    }
    const res = target.handle(method, path, body);
    return new Response(JSON.stringify(res.body), { status: res.status, headers: { "Content-Type": "application/json" } });
  };
}

if (DEMO && typeof window !== "undefined") {
  window.fetch = createDemoFetch(demoHub(), window.fetch.bind(window), window.location.origin);
}
