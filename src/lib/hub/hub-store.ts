"use client";

/**
 * Client state for the SE7ENX hub device layer (Devices tab).
 *
 * The hub is the paired SE7ENX bridge (same session token as the Local KNX Bridge mode). In the
 * appliance build the UI is served by the hub itself, so the hub URL is this page's origin.
 * Live updates use the existing authenticated event stream; device state shown here is always the
 * hub's reported state. Requested state is displayed separately until the device confirms it.
 */
import { create } from "zustand";
import { AdapterError, describeError } from "@/lib/adapters/types";
import { BridgeClient, type EventStreamHandle } from "@/lib/bridge/client";
import { clearBridgeSession, peekBridgeSession, saveBridgeSession } from "@/lib/connection/session";
import { checkEndpointUrl } from "@/lib/net/endpoint";
import type { CommandSource } from "@/lib/state/types";
import type { AddDeviceBody, DevicePatchBody, HaAdoptResponse, HaCatalog, HaCatalogEntity, HubCommand, HubDevice, HubOutcome, IntegrationStatus, Safety } from "./contract";

export const APPLIANCE = process.env.NEXT_PUBLIC_SE7ENX_APPLIANCE === "true";

export type HubStatus = "idle" | "connecting" | "needs_pairing" | "ready" | "unsupported" | "error";

export interface CommandResultView {
  ok: boolean;
  text: string;
  hint?: string;
  outcome?: HubOutcome;
  /** machine-readable error code (e.g. STATE_UNKNOWN, DEVICE_OFFLINE) when ok is false */
  code?: string;
  /** HTTP status of a failed request, when known */
  status?: number;
  at: number;
}

export interface CatalogState {
  status: "idle" | "loading" | "ready" | "forbidden" | "unavailable" | "error";
  entities: Record<string, HaCatalogEntity>;
  areas: HaCatalog["areas"];
  floors: HaCatalog["floors"];
  registries: Record<string, string>;
  connected: boolean;
  total: number;
  truncated: boolean;
  error: string | null;
  loadedAt: number | null;
}

const EMPTY_CATALOG: CatalogState = {
  status: "idle",
  entities: {},
  areas: [],
  floors: [],
  registries: {},
  connected: false,
  total: 0,
  truncated: false,
  error: null,
  loadedAt: null,
};

interface HubStore {
  status: HubStatus;
  /** the authenticated event stream is open (live device updates arrive); false while reconnecting */
  live: boolean;
  baseUrl: string | null;
  error: { message: string; hint?: string } | null;
  devices: Record<string, HubDevice>;
  order: string[];
  integrations: IntegrationStatus[];
  persistent: boolean;
  safety: Safety;
  busy: Record<string, boolean>;
  results: Record<string, CommandResultView>;
  connect: () => Promise<void>;
  pair: (code: string, clientName: string) => Promise<void>;
  disconnect: () => void;
  /** Runs a command through the hub's single command pipeline. Resolves with the outcome (null if the device was busy). */
  command: (
    id: string,
    command: HubCommand,
    params?: Record<string, unknown>,
    source?: CommandSource,
    opts?: { confirmed?: boolean },
  ) => Promise<CommandResultView | null>;
  /** Home Assistant entity catalog (every domain), kept live by catalog.changed events. */
  catalog: CatalogState;
  loadCatalog: () => Promise<void>;
  syncCatalog: () => Promise<void>;
  adoptEntities: (entityIds: string[], roomId?: string) => Promise<HaAdoptResponse>;
  /** Re-reads the device's real state (used before answering "is the light on?"). Null on failure. */
  refresh: (id: string) => Promise<HubDevice | null>;
  patch: (id: string, patch: DevicePatchBody) => Promise<void>;
  remove: (id: string) => Promise<void>;
  add: (body: AddDeviceBody) => Promise<HubDevice>;
  setSafety: (active: boolean) => Promise<void>;
  refreshIntegrations: () => Promise<void>;
}

let client: BridgeClient | null = null;
let stream: EventStreamHandle | null = null;
let catalogReload: ReturnType<typeof setTimeout> | null = null;
let rid = 0;
let onAuthLost: (() => void) | null = null;

/** The auth store registers here, so a revoked/expired session anywhere signs the user out of the UI. */
export function setHubAuthLostHandler(fn: (() => void) | null): void {
  onAuthLost = fn;
}

export function hubClient(): BridgeClient {
  if (!client) throw new AdapterError("HUB_NOT_CONNECTED", "Not connected to a SE7ENX hub.");
  return client;
}

function makeClient(baseUrl: string, token: string | null): BridgeClient {
  const check = typeof window !== "undefined" ? checkEndpointUrl(baseUrl, { pageProtocol: window.location.protocol, kind: "bridge" }) : null;
  return new BridgeClient({
    baseUrl,
    token,
    // Appliance: the hub's HttpOnly session cookie authenticates (no token in JavaScript).
    cookieAuth: APPLIANCE,
    targetAddressSpace: check && check.ok ? check.targetAddressSpace : undefined,
    appOrigin: typeof window !== "undefined" ? window.location.origin : undefined,
  });
}

function upsert(state: Pick<HubStore, "devices" | "order">, d: HubDevice): Pick<HubStore, "devices" | "order"> {
  return { devices: { ...state.devices, [d.id]: d }, order: state.order.includes(d.id) ? state.order : [...state.order, d.id] };
}

export const useHub = create<HubStore>((set, get) => ({
  status: "idle",
  live: false,
  baseUrl: null,
  error: null,
  devices: {},
  order: [],
  integrations: [],
  persistent: false,
  safety: { active: false },
  busy: {},
  results: {},

  connect: async () => {
    if (get().status === "connecting") return;
    const session = peekBridgeSession();
    const baseUrl = APPLIANCE && typeof window !== "undefined" ? window.location.origin : (session?.baseUrl ?? null);
    if (!baseUrl || (!APPLIANCE && (!session || session.baseUrl !== baseUrl))) {
      set({ status: "needs_pairing", baseUrl, error: null });
      return;
    }
    set({ status: "connecting", baseUrl, error: null });
    stream?.close();
    client = makeClient(baseUrl, APPLIANCE ? null : (session?.token ?? null));
    try {
      const [list, integ] = await Promise.all([client.devices(), client.integrations()]);
      set({
        status: "ready",
        devices: Object.fromEntries(list.devices.map((d) => [d.id, d])),
        order: list.devices.map((d) => d.id),
        safety: list.safety,
        integrations: integ.integrations,
        persistent: integ.persistent,
      });
    } catch (err) {
      if (err instanceof AdapterError && err.status === 401) {
        clearBridgeSession();
        set({ status: "needs_pairing", error: { message: "The hub session expired or was revoked. Sign in or pair again." } });
        onAuthLost?.();
        return;
      }
      if (err instanceof AdapterError && err.status === 403) {
        // Signed in, but this role may not view devices: not an error of the hub.
        set({ status: "ready", devices: {}, order: [], integrations: [], error: null });
        return;
      }
      if (err instanceof AdapterError && err.status === 404) {
        set({ status: "unsupported", error: { message: "This SE7ENX bridge has no device API.", hint: "Update the bridge/hub to version 1.1 or later." } });
        return;
      }
      const e = describeError(err);
      set({ status: "error", error: { message: e.message, hint: e.hint } });
      return;
    }
    stream = client.openEvents({
      onEvent: (ev) => {
        if (ev.type === "device.state") set((s) => upsert(s, ev.data));
        else if (ev.type === "device.removed")
          set((s) => {
            const devices = { ...s.devices };
            delete devices[ev.data.id];
            return { devices, order: s.order.filter((x) => x !== ev.data.id) };
          });
        else if (ev.type === "integration.status")
          set((s) => ({ integrations: [...s.integrations.filter((i) => i.name !== ev.data.name), ev.data].sort((a, b) => a.name.localeCompare(b.name)) }));
        else if (ev.type === "safety") set({ safety: ev.data });
        else if (ev.type === "catalog.changed" && ev.data.integration === "homeassistant") {
          const cat = get().catalog;
          if (cat.status !== "ready" && cat.status !== "loading") return;
          if (ev.data.resync) {
            // the hub asks for a reload (reconnect, many changes, registry update): coalesce bursts
            if (catalogReload) clearTimeout(catalogReload);
            catalogReload = setTimeout(() => void get().loadCatalog(), 400);
            return;
          }
          set((s) => {
            const entities = { ...s.catalog.entities };
            for (const e of ev.data.changed) entities[e.entityId] = e;
            for (const id of ev.data.removed) delete entities[id];
            return { catalog: { ...s.catalog, entities, total: Object.keys(entities).length } };
          });
        }
      },
      onOpen: () => set({ live: true }),
      onDrop: () => set({ live: false }),
      onAuthError: () => {
        set({ live: false });
        clearBridgeSession();
        set({ status: "needs_pairing", error: { message: "The hub session expired or was revoked. Sign in or pair again." } });
        onAuthLost?.();
      },
    });
  },

  pair: async (code, clientName) => {
    const baseUrl = get().baseUrl ?? (typeof window !== "undefined" ? window.location.origin : null);
    if (!baseUrl) throw new AdapterError("HUB_URL_UNKNOWN", "Hub address unknown.");
    const c = makeClient(baseUrl, null);
    const res = await c.pair(code, clientName);
    saveBridgeSession({ baseUrl, token: res.token, expiresAt: res.expiresAt });
    set({ status: "idle" });
    await get().connect();
  },

  disconnect: () => {
    stream?.close();
    stream = null;
    client = null;
    set({ live: false, status: "idle", devices: {}, order: [], integrations: [], catalog: EMPTY_CATALOG });
  },

  command: async (id, command, params = {}, source = "manual", opts = {}) => {
    if (get().busy[id]) return null;
    set((s) => ({ busy: { ...s.busy, [id]: true } }));
    let result: CommandResultView;
    try {
      const res = await hubClient().deviceCommand(id, command, params, `ui-${Date.now().toString(36)}-${++rid}`, source, !!opts.confirmed);
      result = { ok: true, outcome: res.outcome, text: res.detail, at: Date.now() };
      set((s) => ({ ...upsert(s, res.device), results: { ...s.results, [id]: result } }));
    } catch (err) {
      const e = describeError(err);
      const status = err instanceof AdapterError ? err.status : undefined;
      result = { ok: false, text: e.message, hint: e.hint, code: e.code, status, at: Date.now() };
      set((s) => ({ results: { ...s.results, [id]: result } }));
    } finally {
      set((s) => ({ busy: { ...s.busy, [id]: false } }));
    }
    return result;
  },

  refresh: async (id) => {
    try {
      const device = await hubClient().refreshDevice(id);
      set((s) => upsert(s, device));
      return device;
    } catch {
      return null;
    }
  },
  patch: async (id, patch) => {
    const d = await hubClient().patchDevice(id, patch);
    set((s) => upsert(s, d));
  },

  remove: async (id) => {
    await hubClient().removeDevice(id);
    set((s) => {
      const devices = { ...s.devices };
      delete devices[id];
      return { devices, order: s.order.filter((x) => x !== id) };
    });
  },

  add: async (body) => {
    const d = await hubClient().addDevice(body);
    set((s) => upsert(s, d));
    return d;
  },

  setSafety: async (active) => {
    const safety = await hubClient().setSafety(active);
    set({ safety });
  },

  catalog: EMPTY_CATALOG,

  loadCatalog: async () => {
    set((s) => ({ catalog: { ...s.catalog, status: s.catalog.status === "ready" ? "ready" : "loading", error: null } }));
    try {
      const cat = await hubClient().haCatalog();
      set({
        catalog: {
          status: "ready",
          entities: Object.fromEntries(cat.entities.map((e) => [e.entityId, e])),
          areas: cat.areas,
          floors: cat.floors,
          registries: cat.registries,
          connected: cat.connected,
          total: cat.total,
          truncated: cat.truncated,
          error: null,
          loadedAt: Date.now(),
        },
      });
    } catch (err) {
      const status = err instanceof AdapterError ? err.status : undefined;
      set((s) => ({
        catalog: {
          ...s.catalog,
          status: status === 403 ? "forbidden" : status === 404 ? "unavailable" : "error",
          error: describeError(err).message,
        },
      }));
    }
  },

  syncCatalog: async () => {
    await hubClient().haSync();
    await get().loadCatalog();
  },

  adoptEntities: async (entityIds, roomId) => {
    const res = await hubClient().haAdopt(entityIds, roomId);
    set((s) => {
      let next = s;
      for (const d of res.added) next = { ...next, ...upsert(next, d) };
      const entities = { ...s.catalog.entities };
      for (const d of res.added) {
        const eid = typeof d.config.entityId === "string" ? d.config.entityId : null;
        if (eid && entities[eid]) entities[eid] = { ...entities[eid], adopted: [...entities[eid].adopted, d.id] };
      }
      return { devices: next.devices, order: next.order, catalog: { ...s.catalog, entities } };
    });
    return res;
  },

  refreshIntegrations: async () => {
    const r = await hubClient().integrations();
    set({ integrations: r.integrations, persistent: r.persistent });
  },
}));
