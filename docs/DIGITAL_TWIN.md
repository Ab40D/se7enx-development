# Digital Twin

## Implemented

- **2D building twin** (Home tab): floor filter and room focus, cover position bars, and every floor and room of the building model with the
  *reported* state of its devices. Lit rooms glow with the reported light colour/brightness;
  lights, plugs and fans switch in place; other devices open their card. Unknown/offline state
  is never drawn as "on".
- **3D Smart Light room** (Experience): the original SE7ENX lamp/room scene reflecting the
  selected light's reported state, including RGB colour.
- Persistent binding: Hub device ID ↔ room/building/floor (building model and placement) ↔
  visual marker. Shutters animate through reported positions in the demo hub; on real
  hardware the Twin follows reported status and never fabricates exact positions without
  position feedback.
- Camera-style navigation: building overview → floor → room (2D), room focus (3D experience).

## Model

Building → floors → rooms/zones → placed devices (see core building model and
`GET /api/v1/building`). Multiple buildings are separate sites/buildings in the same model.

## Planned

Whole-building interactive 3D (the current 3D view is the single-room experience), a Twin
editor for adding floors/rooms and positioning devices, GLB/glTF model import, and HVAC /
sensor visualisation overlays per room. The 2D twin remains the performance/accessibility
alternative.
