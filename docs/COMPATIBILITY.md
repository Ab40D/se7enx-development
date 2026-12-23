# Compatibility

The honest catalogue. "Fake-tested" means verified against a protocol fake/mock in CI;
"Simulated" means demo behaviour only; "Planned" means not implemented. Nothing is listed as
hardware-verified until it has run against the physical device (HARDWARE_TEST_MATRIX.md).

| Protocol | Device types | Capabilities (where reported) | Status | Requirements |
| --- | --- | --- | --- | --- |
| KNX | Lights, covers (via mapping) | on/off, brightness, position | Fake-tested | KNX/IP interface, GA+DPT mapping, allowlist |
| MQTT | Lights, sensors, generic | on/off, brightness, colour | Fake-tested | Broker; discovery adoption by user |
| Zigbee | Via Zigbee2MQTT/HA: lights, sensors, plugs, switches, covers | Per device/bridge | Via integration | Zigbee2MQTT or Home Assistant |
| Matter | Via Home Assistant | Per device | Via integration | HA Matter integration; native controller planned |
| Shelly | Switches, plugs, lights (Gen1/Gen2+) | on/off, power | Fake-tested | Local IP reachable from Hub |
| Home Assistant | Every exposed domain | Capability-driven per entity | Fake-tested | HA URL + token stored on Hub |
| Simulated | Full demo catalogue | Lights (dim/RGB/CT), covers, HVAC, fan, lock, alarm, sensors, scenes | Simulated | Demo only |

Community compatibility reports: open a GitHub issue with the `device_compatibility`
template — device, protocol, capabilities actually observed, and your test setup.
