# Automation Studio

Visual automations — **TRIGGERS → CONDITIONS → ACTIONS** — with no code.

## Implemented (this build)

- Hub API (`/api/v1/automations`, `/scenes`, `/notifications`) with role-based permissions
  (view / edit / run), backed by the hub engine and SQLite storage, live scheduler
  (time triggers, device-state triggers on reported *changes*), cooldowns and one-run-at-a-time.
- **Compile-on-save:** definitions are validated against the live device registry — unknown
  devices, unsupported commands and invalid parameters are refused with the exact problem;
  risky patterns (e.g. real control not enabled) are warnings.
- **Dry-run:** evaluates triggers/conditions and lists exactly what *would* be sent, sending
  nothing. **Execution traces** record every step's success or failure; run history is kept.
- **Scenes:** reusable command sets, runnable manually or from automations, capability-checked.
- **Notifications:** automation failures and `notify` actions create notifications, filtered
  server-side by audience, with per-user read state.
- Actions: device commands, scenes, notifications, delays (bounded). No arbitrary command
  execution exists in the visual editor.
- Import/export: each automation exports to JSON; importing re-compiles it against the live registry, so a bad import is refused with the exact problem.
- The editor: trigger picker (manual / time / device-state), optional time-window condition,
  action rows with capability-filtered device commands. Example library ships in the demo:
  Morning routine, Entrance motion lighting, Leaving home.
- Demo mode: the same API served by the simulated hub — device-state triggers fire on
  simulated state changes; everything is labelled simulated.

## Safety

Automation commands go through the same pipeline as a manual click: emergency stop,
real-control gate per device, rate limits, KNX allowlist, audit ledger. Sensitive commands
keep their confirmation rules. Emergency (smoke) scenarios only execute explicitly configured,
safe actions — SE7ENX does not replace certified fire/life-safety systems.

## Not yet

Drag-and-drop node canvas (the editor is structured rows today), AND/OR branch graphs,
variables, sun-event triggers, import/export of definitions, version history.
