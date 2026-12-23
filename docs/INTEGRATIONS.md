# Integrations

One Hub, one unified device model (DEVICE_MODEL.md). Integration lifecycle states are shown
honestly: Disconnected → Discovered → Configured → Connected → Available → Monitored.

| Integration | Path to devices | Status |
| --- | --- | --- |
| KNX | KNX/IP interface + explicit GA/DPT mapping (xknx) | Fake-tested; physical bus pending |
| MQTT | Broker config, discovery proposals adopted by a user, Zigbee2MQTT-style lights | Fake-tested (+ real Mosquitto earlier) |
| Zigbee | Via Zigbee2MQTT (MQTT) or Home Assistant; native coordinator planned | See ZIGBEE_INTEGRATION.md |
| Matter | Via Home Assistant today; native controller planned | See MATTER_INTEGRATION.md |
| Shelly | Local IP identification, Gen1/Gen2+ | Fake-tested |
| Home Assistant | Server-side token, full entity catalog, explicit adoption | Fake-tested (mock) |
| Node-RED | Flows/webhooks as events and actions | Fake-tested |
| Simulated | Demo devices in the appliance/demo | Verified in tests |

Credentials are accepted on input only, stored in the Hub's secrets store, never returned by
the API and never logged. Discovery never auto-registers devices without a user adopting them.
