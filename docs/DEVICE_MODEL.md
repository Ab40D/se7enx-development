# The Unified Device Model

Every integration — KNX, Zigbee (via bridge), Matter (planned), MQTT, Shelly, Home Assistant,
Node-RED, simulated — feeds one SE7ENX device model (`/api/v1/devices`). Users control a light
without caring which protocol drives it; protocol detail stays available in Engineering Studio.

## Separation of concerns

Physical device · integration · protocol · **capabilities** · command interface · state
interface (reported state, kept distinct from requested state) · room assignment · Digital
Twin object · automation dependencies.

## Standard types and capabilities (only what the hardware reports)

- **Lights:** on/off, brightness, colour temperature, RGB/RGBW/RGB+CCT, white mode, effects —
  each only when reported. The Twin glows with the *reported* colour.
- **Covers/shutters:** up/down/stop, position % only when reported, motion status.
- **HVAC:** current/target temperature, modes, fan where reported.
- **Sensors:** temperature, humidity, motion, smoke, contact, air quality, power, energy.
- **Security:** locks, alarm arm/disarm (sensitive commands need explicit confirmation),
  contact/intrusion events and notifications.
- **Energy:** measured power/energy only; history/analytics are planned, and demo data is
  labelled simulated. SE7ENX never invents physical measurements.

Commands are validated against the device's reported capabilities everywhere: dashboard,
Automation Studio compiler, assistant. A capability the hardware does not provide is never exposed.
