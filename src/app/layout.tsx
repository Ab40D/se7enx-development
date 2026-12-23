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
  title: "SE7ENX — Give Your Building a Digital Life.",
  description:
    "SE7ENX — Intelligent Buildings. Human Interaction. A local-first intelligent-building platform founded and created by Abdelkhalek Mammeri: Hub, Engineering Studio, Automation Studio and a living Digital Twin. Try the interactive demo or install it on your own hub.",
  applicationName: "SE7ENX",
  authors: [{ name: FOUNDER.name, url: FOUNDER.url }],
  creator: FOUNDER.name,
  manifest: asset("/manifest.webmanifest"),
  openGraph: {
    type: "website",
    siteName: "SE7ENX",
    title: "SE7ENX — Give Your Building a Digital Life.",
    description:
      "Intelligent Buildings. Human Interaction. The local-first intelligent-building platform by Abdelkhalek Mammeri — interactive demo, downloads, documentation and community.",
    images: [{ url: asset("/images/hero-building.jpg"), alt: "SE7ENX intelligent building at dusk with golden light tracing its floors" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "SE7ENX — Give Your Building a Digital Life.",
    description: "Intelligent Buildings. Human Interaction. Founded and Created by Abdelkhalek Mammeri.",
    images: [asset("/images/hero-building.jpg")],
  },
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
