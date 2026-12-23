"use client";

/** Registers the service worker that makes the web app installable (production builds only). */
import { useEffect } from "react";
import { asset } from "@/lib/demo/config";

export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator) || !window.isSecureContext) return;
    void navigator.serviceWorker.register(asset("/sw.js"), { scope: asset("/") }).catch(() => undefined);
  }, []);
  return null;
}
