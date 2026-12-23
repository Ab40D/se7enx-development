# KNX Engineering with SE7ENX

## What works today

- **Hub integration (real):** KNX/IP tunnelling/routing via xknx, explicit group-address +
  DPT mapping per device, a default-deny group-address allowlist
  (`SE7ENX_ALLOWED_GROUP_ADDRESSES`), status-address feedback and honest confirmed/accepted
  outcomes. Verified against a fake KNX/IP interface in CI; **not yet validated on a physical
  bus** (see HARDWARE_TEST_MATRIX.md).
- **Engineering Studio:** group-address project editor with validation and CSV interchange,
  DPT test console (dry-run), and a simulated group monitor in the demo.
- **DPTs:** DPT 1.001 (switch) and 5.001 (scaling) on the light path; the Studio editor lists
  the DPTs it can decode. Wider datapoint coverage is added per tested device type, never by
  guessing payload layouts.

## Example mappings (illustrative, not universal)

Lighting: `0/0/1` switch (command), `0/0/2` switch state (feedback), `0/0/3` dimming.
Shutters: `1/0/1` up/down, `1/0/2` position (only if the actuator reports it), `1/0/3` stop.
Never fabricate exact positions when the actuator gives no position feedback.

## ETS projects and handoff

- `.knxproj` is the ETS project archive format. SE7ENX's supported interchange today is
  **CSV** (address, name, DPT, role, SE7ENX device, note) exported/imported in the Studio,
  which maps cleanly to ETS group-address exports.
- Workflow: engineer the installation in ETS → export group addresses → import the CSV in
  SE7ENX → map addresses to SE7ENX devices → validate conflicts → test with dry-run →
  enable real control per device on the hub.
- Original ETS projects are never modified by SE7ENX. Device parameters, application-program
  downloads and manufacturer-specific commissioning remain in ETS with the manufacturers'
  product databases and licences.

## Safety

- No anonymous or public KNX writes; the demo can never reach a bus (CSP `connect-src 'self'`
  and a simulated in-browser hub).
- Writes go through the hub's allowlist, rate limits, emergency stop and audit ledger.
