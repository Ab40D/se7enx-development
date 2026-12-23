# Mobile Installation

## Android

The Android client (`android/`) is a thin client for your own Hub: enter the Hub address (or
pair), then use the full SE7ENX interface. Plain HTTP is accepted only for private-network
addresses; camera/microphone need HTTPS (hub local CA, then install its CA on the phone).
Release APKs are signed only when the owner's signing secrets are configured in CI; otherwise
CI produces a clearly named **debug-signed test APK**. It has never been run on a physical
phone yet — see FEATURE_MATRIX.md. Google developer verification applies before public APK
distribution; see PLATFORMS.md.

## iPhone and iPad

No IPA is published, and a GitHub-downloaded IPA cannot be installed on general iPhones:
that requires the App Store/TestFlight (paid Apple Developer Program) or Ad Hoc signing for
registered devices. Use the web app instead: open your Hub or the demo in Safari → Share →
**Add to Home Screen**. It installs as a PWA with the full interface. Camera/microphone need
HTTPS; voice recognition support varies in Safari.

## Pairing (both)

1. Install/start your Hub and create the owner account (setup code from the Hub console).
2. In the app: Connect → discover the Hub on your network, scan/enter the pairing code, or
   enter the Hub IP manually.
3. The session is authenticated and revocable; multiple Hubs/buildings stay separate.
