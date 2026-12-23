# Zigbee Integration

## Status (honest)

The hub has **no native Zigbee coordinator stack yet**. Today Zigbee devices reach SE7ENX
through maintained bridges that already solve the radio side:

- **Zigbee2MQTT → MQTT integration** (device discovery proposals, adoption by a user), or
- **Home Assistant → HA integration** (capability-driven entities).

Both paths are verified against fakes/mocks, not against a physical coordinator fleet. The
Engineering Studio shows this status on a real hub instead of pretending to pair devices.

## Demonstration (demo mode)

In the public demo, Studio → Zigbee runs a labelled simulation: simulated coordinator health
(PAN/channel), a **120-second permit-join window that closes automatically**, a simulated
device interview (occupancy/temperature/battery, endpoints and clusters), room assignment and
registration into the demo list. The device is fictional, never merged into a real building.

## Design for the native integration (planned)

- Coordinator configuration (USB/network), adapter health, network information.
- Time-limited permit-join (never open indefinitely), install codes where available.
- Interview-driven, capability-based device registration (lights, dimmers, RGB, temperature/
  humidity/motion/contact sensors, plugs, switches, covers, energy where reported).
- Availability, link quality/signal where reported, diagnostics and logs.
- A transparent compatibility catalogue: support is per-device and tested, never assumed
  from a device name alone.
