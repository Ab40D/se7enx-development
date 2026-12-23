/**
 * Public demo build (SE7ENX_BUILD_TARGET=demo). The demo is a static site: the "hub" it talks
 * to is simulated inside the visitor's browser, so there is no server and no path to hardware.
 */
export const DEMO = process.env.NEXT_PUBLIC_SE7ENX_DEMO === "true";

/** Set when the site is served from a sub-path (e.g. GitHub Pages: "/se7enx-downloads/demo"). */
export const BASE_PATH = process.env.NEXT_PUBLIC_SE7ENX_BASE_PATH ?? "";

/** Prefix a file in public/ with the base path. Next does not do this for plain strings. */
export function asset(path: string): string {
  return `${BASE_PATH}${path}`;
}
