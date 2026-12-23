# Matter Integration

## Status (honest)

A **native Matter controller is not implemented** in the hub yet. No device can be
commissioned from SE7ENX today, and no page claims otherwise. Matter devices can reach
SE7ENX through Home Assistant in the meantime.

## Demonstration (demo mode)

Studio → Matter runs a labelled simulation on a fictional fabric: setup-code format checking
(11-digit manual code or `MT:` QR payload), controller/network checks, fabric join, endpoint
and cluster reads, entity creation. No real device is commissioned, no credential is stored,
and fabric secrets/PINs are never logged.

## Design for the real controller (planned)

- Modular separation: commissioning, fabric/device management, cluster-level control.
- QR and manual setup-code commissioning for Wi-Fi/Ethernet devices first; Thread devices
  when a Thread Border Router is present; Bluetooth commissioning where the platform supports it.
- Endpoint/cluster inspection, attribute reporting, state synchronisation, diagnostics.
- Baseline interoperability first; Matter 1.6 capabilities only advertised once implemented
  and tested.
