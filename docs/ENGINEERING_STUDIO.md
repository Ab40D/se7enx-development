# SE7ENX Engineering Studio

The Engineering Studio is the professional workspace inside SE7ENX (the **Studio** tab), for
building engineers and advanced users. It is not a settings page.

## Sections

| Section | What it does | Status |
| --- | --- | --- |
| KNX group addresses | Hierarchical group-address project: create/edit addresses, names, DPTs, command/state roles, mapping to SE7ENX devices, conflict validation, CSV import/export. Stored in the browser; never silently uploaded. | Implemented (this build) |
| Command & test console | GroupValueRead / GroupValueWrite payload preparation, DPT encode/decode. Dry-run by default; real writes are refused here and must go through Devices, where confirmation, allowlist, rate limits and audit apply. | Implemented (dry-run/decode + labelled demo simulation) |
| Group Monitor | Telegram table (timestamp, source, destination, type, payload, decoded value, DPT), filter, JSON export. In the demo the telegrams are simulated from your project addresses. On a real hub the monitor is **not wired to the event stream yet** and says so instead of inventing telegrams. | Demo simulated; real pending |
| Zigbee | Coordinator health, time-limited permit-join, device discovery/interview, room assignment, registration. Demonstration in the demo; on a real hub, honest status (via Zigbee2MQTT/MQTT or Home Assistant today). See ZIGBEE_INTEGRATION.md. | Demo simulated; real via integrations |
| Matter | Controller/fabric status and commissioning flow. Demonstration in the demo; on a real hub, not implemented yet and labelled as such. See MATTER_INTEGRATION.md. | Demo simulated; real planned |
| Compatibility | Device/integration catalogue: protocol, device type, capabilities, configuration requirements and testing status. Tested vs fake-tested vs simulated vs planned are distinguished. | Implemented |

## Safety rules

- Real KNX writes are never enabled by default and never from the demo.
- Potentially disruptive operations require project authorisation, explicit confirmation and
  dry-run first; commands are recorded in the audit ledger on the hub.
- Pairing windows are time-limited and close automatically.
- Fabric credentials, setup PINs and integration secrets are never shown in logs.

## ETS

SE7ENX assists KNX engineering and commissioning; it does **not** replace ETS. Device parameter
configuration, application-program downloads and full commissioning remain official ETS /
manufacturer workflows. See KNX_ENGINEERING.md for the handoff workflow.
