/**
 * KNX project model for the Engineering Studio (browser-side project file).
 *
 * A mapping row links one group address to a SE7ENX device. Validation is honest and local:
 * address syntax (three/two-level/free), DPT known to this UI, duplicate command/state
 * assignments and unknown devices are reported — never silently "fixed". The project is kept
 * in this browser only (localStorage) and can be exchanged as CSV. Importing an ETS
 * `.knxproj` is documented in docs/KNX_ENGINEERING.md: SE7ENX reads exported CSV/XML
 * interchange, it does not replace ETS or manufacturer application programming.
 */
import { parseGroupAddress } from "@/lib/knx/group-address";

export type GaRole = "command" | "state" | "command_state";

export interface GaMapping {
  id: string;
  address: string;
  name: string;
  dpt: string;
  role: GaRole;
  deviceId: string;
  note: string;
}

/** Datapoint types this UI can decode/encode today (wider KNX support lives on the hub). */
export const STUDIO_DPTS = ["1.001", "1.008", "1.009", "3.007", "5.001", "5.010", "9.001", "9.004", "9.007", "9.021"] as const;

export const EXAMPLE_PROJECT: GaMapping[] = [
  { id: "ga-1", address: "0/0/1", name: "Living Room Light Switch", dpt: "1.001", role: "command", deviceId: "demo-living-light", note: "Illustrative example" },
  { id: "ga-2", address: "0/0/2", name: "Living Room Light State", dpt: "1.001", role: "state", deviceId: "demo-living-light", note: "Actuator feedback" },
  { id: "ga-3", address: "0/0/3", name: "Living Room Dimming", dpt: "5.001", role: "command", deviceId: "demo-living-light", note: "" },
  { id: "ga-4", address: "1/0/1", name: "Shutter UP/DOWN", dpt: "1.008", role: "command", deviceId: "demo-living-blind", note: "Illustrative example" },
  { id: "ga-5", address: "1/0/2", name: "Shutter Position", dpt: "5.001", role: "command_state", deviceId: "demo-living-blind", note: "Only if the actuator reports position" },
  { id: "ga-6", address: "1/0/3", name: "Shutter Stop", dpt: "1.009", role: "command", deviceId: "demo-living-blind", note: "" },
];

export interface GaIssue {
  rowId: string;
  message: string;
}

export function validateProject(rows: GaMapping[], deviceIds: ReadonlySet<string>): GaIssue[] {
  const issues: GaIssue[] = [];
  const seen = new Map<string, GaMapping>();
  for (const row of rows) {
    const parsed = parseGroupAddress(row.address);
    if (!parsed.ok) {
      issues.push({ rowId: row.id, message: parsed.error.message });
      continue;
    }
    if (!(STUDIO_DPTS as readonly string[]).includes(row.dpt)) {
      issues.push({ rowId: row.id, message: `DPT ${row.dpt} is not decodable in this UI.` });
    }
    if (row.deviceId && !deviceIds.has(row.deviceId)) {
      issues.push({ rowId: row.id, message: `Mapped device '${row.deviceId}' does not exist on this hub.` });
    }
    const key = `${parsed.value.canonical}:${row.deviceId}:${row.role}`;
    const previous = seen.get(key);
    if (previous) {
      issues.push({ rowId: row.id, message: `Conflicts with '${previous.name}': same address, device and role.` });
    } else {
      seen.set(key, row);
    }
  }
  return issues;
}

const CSV_HEADER = "address,name,dpt,role,deviceId,note";

export function projectToCsv(rows: GaMapping[]): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [CSV_HEADER, ...rows.map((r) => [r.address, r.name, r.dpt, r.role, r.deviceId, r.note].map(esc).join(","))].join("\n") + "\n";
}

export function projectFromCsv(text: string): GaMapping[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const rows: GaMapping[] = [];
  for (const [i, line] of lines.entries()) {
    if (i === 0 && line.toLowerCase().startsWith("address")) continue;
    const cells = splitCsv(line);
    if (cells.length < 3) continue;
    const role = cells[3] === "state" || cells[3] === "command_state" ? cells[3] : "command";
    rows.push({
      id: `ga-import-${i}-${cells[0]}`,
      address: cells[0] ?? "",
      name: cells[1] ?? "",
      dpt: cells[2] ?? "1.001",
      role,
      deviceId: cells[4] ?? "",
      note: cells[5] ?? "",
    });
  }
  return rows;
}

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { current += '"'; i++; }
      else if (ch === '"') quoted = false;
      else current += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { out.push(current.trim()); current = ""; }
    else current += ch;
  }
  out.push(current.trim());
  return out;
}
