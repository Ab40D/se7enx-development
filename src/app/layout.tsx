import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { asset, DEMO } from "@/lib/demo/config";
import { FOUNDER } from "@/lib/project";
import "./globals.css";

/**
 * The public demo is static hosting without custom headers, so the policy ships in the page.
 * connect-src 'self' means the demo cannot reach a LAN device, a hub or any third party
 * (it also blocks MediaPipe's usage telemetry).
 */
const DEMO_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: mediastream:",
  "font-src 'self' data:",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

export const metadata: Metadata = {
  title: "SE7ENX — Intelligent Buildings. Human Interaction.",
  description:
    "A local-first smart-building platform with voice, hand gestures and a digital twin. Try it in the simulated demo or run it on your own hub.",
  applicationName: "SE7ENX",
  authors: [{ name: FOUNDER.name, url: FOUNDER.url }],
  creator: FOUNDER.name,
  manifest: asset("/manifest.webmanifest"),
  appleWebApp: { capable: true, title: "SE7ENX", statusBarStyle: "black-translucent" },
  icons: { apple: asset("/icons/apple-touch-icon.png") },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: "#050608",
  width: "device-width",
  initialScale: 1,
  colorScheme: "dark",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} dark`}>
      <head>{DEMO ? <meta httpEquiv="Content-Security-Policy" content={DEMO_CSP} /> : null}</head>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
