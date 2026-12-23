# Device Discovery & Hub Onboarding

## Hub discovery and pairing

- The SE7ENX apps connect to a Hub by: local-network discovery where available, **QR pairing**
  (the hub prints/shows a one-time pairing code; account setup uses the same code for the first
  owner), or **manual IP/host entry**. Pairing codes are single-use, time-limited and
  rate-limited; sessions can be revoked.
- Multi-Hub: each connected building is a separate authenticated session; demo data and real
  buildings are never merged.

## Integration lifecycle

Every integration moves through honest states:
**Disconnected → Discovered → Configured → Connected → Available → Monitored.**
When an integration fails, the UI shows its actual state and last error. SE7ENX never silently
simulates a successful connection.

## Device discovery

- **MQTT:** discovery proposals (e.g. Zigbee2MQTT-style) are listed and must be *adopted* by
  an authorised user before they become devices.
- **Home Assistant:** the entity catalog is read server-side and entities adopted explicitly.
- **Shelly:** identify by local IP (Gen1/Gen2+).
- **KNX:** devices are created from explicit group-address/DPT mappings; the bus is never
  scanned into existence.
- **Zigbee/Matter:** see ZIGBEE_INTEGRATION.md / MATTER_INTEGRATION.md — pairing and
  commissioning are explicit, time-limited and capability-interview-driven.
