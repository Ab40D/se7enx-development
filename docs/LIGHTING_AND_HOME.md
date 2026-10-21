# Home dashboard and advanced lighting

Status: implemented 2026-10-21 (commits `edcc446`, `8f743bf`, `30a8722`, `f1ebc9a`).
Legend used below: ✅ verified in automated tests · 🧪 verified against a protocol fake only ·
⬜ not tested / not implemented (needs hardware or further work).

Screenshots (appliance build against simulated devices and the FAKE Home Assistant, 2026-10-21):
`docs/screenshots/2026-10-21-*.jpg` — home dashboard (desktop, Arabic RTL, 360 px), Experience with
RGB controls, device details with the light panel, group control.

## 1. Home dashboard (main entry point)

- **Home** is the first tab and the default view after sign-in. Guests keep the Smart Light
  Experience (simulation) and see a respectful sign-in card on Home; nothing is blocked.
- **Data-driven:** every configured, non-hidden hub device appears as a card automatically
  (simulated, Shelly, Home Assistant, KNX, MQTT…). Adding a device never needs a frontend change.
- **Cards** (reference: `uploads/image-1.png`): name, status dot and label (ON/OFF/OPEN/CLOSED/
  ONLINE/UNKNOWN/OFFLINE), one key metric (brightness, power, position, temperature or sensor value),
  a generic unbranded illustration (`public/devices/*.webp`, chosen by type/capability — never a
  claimed model), a **Specs** button (device details dialog) and, where safe, a one-tap power button.
  - The border **glow uses the colour the light REPORTED**; cyan for other active devices, gold for
    open covers. Off, unknown and offline devices never glow.
  - Unknown or offline state is never shown as on/open (offline wins over the last reported value).
  - Sensitive devices (garage doors, gates, locks, valves, alarms) never get a one-tap button.
- **Summaries:** lights on, covers open, offline devices and alerts — from *reliable* state only
  (online or simulated). Alerts = failing connection (error/unauthorized), a triggered alarm, or an
  alert-class sensor that is on (smoke, gas, moisture, CO, problem, safety, tamper, heat).
- **Filters and views:** all / favorites / recently used; room and category filters; group by
  rooms or categories; search. Favorites are stored in the user's account preferences on the hub
  (they follow the user). "Recently used" comes from the hub's own `requestedAt` per device, so it
  includes commands from every client.
- **Rooms are optional.** There is no standalone Building navigation item any more; floors, rooms
  and placement live under **Devices → Rooms & building**. A device works without a room; rooms
  come from SE7ENX metadata or, for Home Assistant entities, from the HA area.
- **Add Device** (needs `device.configure`) opens the existing add flows (Shelly, Home Assistant,
  KNX, MQTT, simulated).
- **Group mode** (needs `device.control`): select devices, then only operations that **every**
  selected device supports are offered (see §3). Each device gets its own command, once; the
  outcome is shown per device (confirmed / accepted, not confirmed / simulated / already in that
  state / failed with reason / busy, not sent).
- **Details dialog:** the full device card (state, reported vs requested, enable/disable control,
  commissioning, remove) plus, for colour lights, the full lighting panel and **Open in the 3D view**.

## 2. Lighting

### 2.1 Light kinds and controls

The hub derives what a light can do from the integration's own data and exposes it as commands and
constraints. The UI renders only those controls:

| Kind (`constraints.lightKind`) | Controls |
| --- | --- |
| `onoff` | on/off only (a relay is never given a slider) |
| `dimmable` | + brightness |
| `ct` | + colour temperature (Cool → Warm slider, bounded by the device range) |
| `rgb` | + colour wheel, colour presets, custom colours |
| `rgbw` | + white channel mode |
| `rgbcct` | colour + colour temperature (+ white mode when the device lists it) |

Effects appear only when the device lists them (`constraints.effects`). Presets are filtered per
light: whites use colour temperature and are never faked with RGB on RGB-only lights.

The colour wheel keeps the selection local while dragging (or with the arrow keys) and sends **one**
`set_color` on release / Enter. The wheel draws two markers: the user's selection and the colour
the device reported.

### 2.2 Honest outcomes

- `confirmed` only when the device/integration **reports** the new state. Colour is compared after
  normalising both colours to full brightness (tolerance 48/255 per channel), because Zigbee bulbs
  report CIE xy and RGB lights fold brightness into the colour. Colour temperature allows ±3 %
  (min 60 K). A device that reports a different colour is never "confirmed".
- `accepted` = delivered (HA call accepted, MQTT PUBACK) but not confirmed. The UI says so and the
  3D twin keeps showing the last **reported** colour.
- The **3D twin** (globe, bulb, point light, halo, floor pool and light cone) and the card glow
  take their colour only from reliable reported state; pending, offline and off lights are drawn
  without colour. The requested colour is shown separately ("Requested" card, wheel selection).
- Out-of-range colour temperatures and unknown effects are refused by the hub (HTTP 422) before
  anything is sent.

### 2.3 Support per integration

| Integration | On/off | Brightness | Colour | Colour temp. | White | Effects | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Home Assistant `light.*` | ✅ | ✅ | ✅ from `supported_color_modes` (hs/xy/rgb/rgbw/rgbww) | ✅ (`min/max_color_temp_kelvin`) | ✅ (`white` mode) | ✅ (EFFECT bit **and** `effect_list`) | 🧪 fake HA (real WebSocket protocol) |
| MQTT JSON lights (Zigbee2MQTT / HA JSON schema) | ✅ | ✅ | ✅ `{"color":{r,g,b}}`, state rgb or xy | ✅ mireds, or kelvin when `color_temp_kelvin` | — | ✅ (`effect_list`) | 🧪 real Mosquitto + scripted device |
| MQTT discovery | proposals map `supported_color_modes`, mireds/kelvin range, `effect_list`; nothing is added automatically | | | | | | 🧪 |
| Simulated hub light | ✅ | ✅ | ✅ | ✅ 2200–6500 K | ✅ | ✅ | ✅ (labelled SIMULATED everywhere) |
| Shelly RGB/RGBW | ⬜ | | | | | | not implemented (see §5) |
| KNX colour | ⬜ | | | | | | not implemented (see §5) |
| Browser simulation (guest) | ✅ | ✅ | refused (it is a dimmable white light) | — | — | — | ✅ |

### 2.4 Groups of lights

`commonOps()` (`src/lib/hub/light-model.ts`): the intersection of the members' commands, limited to
`turn_on, turn_off, set_brightness, set_color, set_color_temp, set_white, set_effect, open, close,
stop, set_position`, minus any command that is sensitive on any member. Colour-temperature ranges
are intersected (no common range → no CT); effects are intersected by exact name. Example: an
RGB+CCT light + a relay light + a switch → on/off only.

## 3. Real-device testing guide (lights)

Do this once per light model/firmware and record results in `HARDWARE_TEST_MATRIX.md`.

1. Add the light (Home Assistant explorer, MQTT discovery or manual). Leave control **disabled**.
2. Change the light with its own app or wall switch: the card and the twin must follow (state,
   brightness, colour, colour temperature). If nothing changes, the integration does not report
   state and commands can never be confirmed.
3. Check the light kind badge in the details dialog against the product data sheet. Missing
   controls usually mean the integration does not expose them (HA `supported_color_modes`, MQTT
   discovery flags) — SE7ENX does not guess.
4. Enable control (explicit acknowledgement). Send one command of each kind while watching the
   light: on, off, brightness 20 %/80 %, a preset colour, Cool and Warm ends of the CT slider,
   white mode, one effect.
5. Expected outcome: **Confirmed** within a few seconds. **Accepted, not confirmed** means the
   command was delivered but no matching state came back (check the device's reporting, polling
   interval or colour-mode behaviour).
6. Power the light off at the mains: the card must show OFFLINE/UNKNOWN (no glow), commands must be
   refused or end as not confirmed.
7. Activate **Stop all devices**: every command must be refused until resumed.
8. Group test: select two lights of different kinds and verify that only common operations are
   offered and that each result is reported per light.

## 4. Troubleshooting

| Symptom | Likely cause / what to check |
| --- | --- |
| Colour stays "accepted, not confirmed" | The device does not report colour, reports it only after a poll, or reports a different colour mode. For HA, open Developer tools → States and check `rgb_color`/`color_mode` after the change. |
| No colour temperature slider | The light does not list `color_temp` (HA) or the MQTT device has no colour temperature in discovery. |
| Colour temperature wildly wrong on an MQTT light | Kelvin vs mireds: the device must announce `color_temp_kelvin: true` when it uses kelvin. Re-adopt it from discovery after updating its firmware/bridge. |
| Zigbee bulb colour looks slightly different in the UI | Zigbee reports CIE xy; SE7ENX converts xy → sRGB at full brightness (approximate by nature). |
| No effects | HA lights need the EFFECT feature bit **and** an `effect_list`; MQTT lights need `effect: true` + `effect_list`. |
| Card shows UNKNOWN | The hub is not connected to the device/integration, or the device has not reported yet. |
| No Building tab | By design: open **Devices → Rooms & building**. |

## 5. Not implemented yet — requirements (no placeholders in the product)

- **Shelly RGB/RGBW (Gen2+):** `RGB.Set` / `RGBW.Set` (`rgb` [r,g,b] 0–255, `white` 0–255,
  `brightness` 1–100) and their `GetStatus` (`output`, `rgb`, `brightness`, `white`). Colour must be
  offered only when the device actually has an `rgb:N`/`rgbw:N` component (on the Plus RGBW PM this
  depends on the configured profile: light / rgb / rgbw). Gen1 RGBW2 uses `/color/0`. Today such
  components are reported as unsupported, not faked.
- **KNX colour:** xknx's `Light` supports RGB (DPT 232.600), RGBW (DPT 251.600), xyY (DPT 242.600),
  hue/saturation (DPT 5.003/5.001), relative tunable white (5.001) and absolute colour temperature
  (DPT 7.600 or 9) with separate `_state` group addresses. SE7ENX will expose colour on a KNX light
  only after the installer has mapped those GAs **and** a read-back/verification test confirmed the
  actuator's response — a GA alone is not proof. Until then KNX lights stay on/off/dimmable.
- **Tuya:** not integrated. Two different paths, to be labelled clearly in the UI:
  - *Local LAN* (e.g. TinyTuya, MIT, protocols 3.1–3.5): needs device ID, IP, protocol version and
    the device's 16-character **local key**, which must be fetched once from a Tuya IoT Platform
    cloud project and changes when the device is re-paired. So "local" still has a one-time cloud
    dependency, and not every device/firmware works locally.
  - *Cloud API*: depends on Tuya's servers and an IoT Platform project; credentials must stay on the
    hub (never in the browser) and the cloud dependency must be visible on every Tuya device.
- **Scenes for lights:** Home Assistant and KNX scenes already work as entities (activate). SE7ENX's
  own synchronised light scenes (capture/apply per-light colour) are not implemented yet.
- Other protocols (BACnet, Modbus, OPC UA, Matter direct, Zigbee/Z-Wave direct, DALI, PLCs, ESPHome
  native API, cameras/RTSP bridge): not implemented as direct adapters. Matter, Zigbee, Z-Wave and
  ESPHome devices can be used today through Home Assistant or MQTT (Zigbee2MQTT, ESPHome MQTT).
