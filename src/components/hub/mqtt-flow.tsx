"use client";

/**
 * MQTT: broker settings (the password stays on the hub), Home Assistant MQTT discovery proposals,
 * manual devices with explicit topics, and a read-only, redacted topic inspector. SE7ENX only ever
 * publishes to command topics configured here; incoming messages are never treated as commands.
 */
import { RefreshCw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Badge, Callout, Input, Label, Switch } from "@/components/ui/primitives";
import { describeError } from "@/lib/adapters/types";
import type { MqttConfig, MqttMessage, MqttProposal } from "@/lib/hub/contract";
import { slugifyId } from "@/lib/hub/format";
import { hubClient, useHub } from "@/lib/hub/hub-store";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

function Row({ id, label, hint, children }: { id: string; label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className="text-[11px] text-ink-400">{hint}</p> : null}
    </div>
  );
}

const TYPES = ["switch", "outlet", "light", "cover", "sensor"] as const;
type MqttType = (typeof TYPES)[number];

export function MqttFlow({ onDone }: { onDone: () => void }) {
  const { t } = useT();
  const add = useHub((s) => s.add);
  const devices = useHub((s) => s.devices);
  const [cfg, setCfg] = useState<MqttConfig | null>(null);
  const [host, setHost] = useState("");
  const [port, setPort] = useState("1883");
  const [tls, setTls] = useState(false);
  const [tlsInsecure, setTlsInsecure] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [clientId, setClientId] = useState("se7enx-hub");
  const [discovery, setDiscovery] = useState(true);
  const [filters, setFilters] = useState("");
  const [proposals, setProposals] = useState<MqttProposal[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // manual device
  const [name, setName] = useState("");
  const [type, setType] = useState<MqttType>("switch");
  const [stateTopic, setStateTopic] = useState("");
  const [commandTopic, setCommandTopic] = useState("");
  const [payloadOn, setPayloadOn] = useState("ON");
  const [payloadOff, setPayloadOff] = useState("OFF");
  const [jsonKey, setJsonKey] = useState("");
  const [jsonCommands, setJsonCommands] = useState(false);

  const apply = (c: MqttConfig) => {
    setCfg(c);
    if (c.config.host) setHost(c.config.host);
    setPort(String(c.config.port));
    setTls(c.config.tls);
    setTlsInsecure(c.config.tlsInsecure);
    setUsername(c.config.username ?? "");
    setClientId(c.config.clientId);
    setDiscovery(c.config.discovery);
    setFilters(c.config.inspectorFilters.join(", "));
  };

  useEffect(() => {
    let alive = true;
    hubClient()
      .mqtt()
      .then(async (c) => {
        if (!alive) return;
        apply(c);
        if (c.status.state === "connected") {
          const list = await hubClient().mqttDiscovered();
          if (alive) setProposals(list);
        }
      })
      .catch((err) => {
        if (alive) setError(describeError(err).message);
      });
    return () => {
      alive = false;
    };
  }, []);

  async function run(fn: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const text = await fn();
      if (text) setNote(text);
    } catch (err) {
      setError(describeError(err).message);
    } finally {
      setBusy(false);
    }
  }

  const body = () => ({
    host: host.trim(),
    port: Number(port) || 1883,
    tls,
    tlsInsecure: tls && tlsInsecure,
    ...(username.trim() ? { username: username.trim() } : {}),
    ...(password ? { password } : {}),
    clientId: clientId.trim() || "se7enx-hub",
    discovery,
    inspectorFilters: filters
      .split(",")
      .map((f) => f.trim())
      .filter(Boolean),
  });

  const connected = cfg?.status.state === "connected";
  const ids = Object.keys(devices);

  return (
    <div className="space-y-4">
      <p className="text-xs text-ink-300">{t("mqtt.intro")}</p>
      <Callout tone="neutral">{t("mqtt.safety")}</Callout>
      {cfg ? (
        <p className="text-xs text-ink-300" data-testid="mqtt-state">
          {t("mqtt.status")} <span className={connected ? "text-ok" : "text-warn"}>{cfg.status.state}</span> · {cfg.status.detail}
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Row id="mqtt-host" label={t("mqtt.host")}>
          <Input id="mqtt-host" dir="ltr" value={host} onChange={(e) => setHost(e.target.value)} placeholder="192.168.1.10" autoComplete="off" />
        </Row>
        <Row id="mqtt-port" label={t("mqtt.port")}>
          <Input id="mqtt-port" dir="ltr" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, "").slice(0, 5))} />
        </Row>
        <Row id="mqtt-user" label={t("mqtt.username")}>
          <Input id="mqtt-user" dir="ltr" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" />
        </Row>
        <Row id="mqtt-pass" label={cfg?.config.passwordStored ? t("mqtt.passwordStored") : t("mqtt.password")}>
          <Input id="mqtt-pass" type="password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </Row>
        <Row id="mqtt-client" label={t("mqtt.clientId")}>
          <Input id="mqtt-client" dir="ltr" value={clientId} onChange={(e) => setClientId(e.target.value)} />
        </Row>
        <Row id="mqtt-filters" label={t("mqtt.filters")} hint={t("mqtt.filtersHint")}>
          <Input id="mqtt-filters" dir="ltr" value={filters} onChange={(e) => setFilters(e.target.value)} placeholder="zigbee2mqtt/#" />
        </Row>
      </div>
      <Switch id="mqtt-tls" label={t("mqtt.tls")} checked={tls} onCheckedChange={setTls} />
      {tls ? <Switch id="mqtt-insecure" label={t("mqtt.tlsInsecure")} description={t("mqtt.tlsInsecureHint")} checked={tlsInsecure} onCheckedChange={setTlsInsecure} /> : null}
      <Switch id="mqtt-discovery" label={t("mqtt.discovery")} description={t("mqtt.discoveryHint")} checked={discovery} onCheckedChange={setDiscovery} />
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" disabled={busy || !host.trim()} onClick={() => void run(async () => (await hubClient().testMqtt(body())).detail)} data-testid="mqtt-test">
          {t("mqtt.test")}
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={busy || !host.trim()}
          data-testid="mqtt-save"
          onClick={() =>
            void run(async () => {
              setCfg(await hubClient().configureMqtt(body()));
              setPassword("");
              for (let i = 0; i < 20; i++) {
                await new Promise((r) => setTimeout(r, 500));
                const c = await hubClient().mqtt();
                setCfg(c);
                if (c.status.state === "connected") {
                  await new Promise((r) => setTimeout(r, 600)); // retained discovery configs arrive right after subscribing
                  setProposals(await hubClient().mqttDiscovered());
                  return t("mqtt.connected");
                }
                if (c.status.state === "auth_failed") return null;
              }
              return t("mqtt.saved");
            })
          }
        >
          {t("mqtt.save")}
        </Button>
      </div>
      {note ? <p className="text-xs text-ok">{note}</p> : null}
      {error ? <p className="text-xs text-danger">{error}</p> : null}

      {connected ? (
        <section className="space-y-2" aria-labelledby="mqtt-discovered">
          <div className="flex items-center justify-between gap-2">
            <h3 id="mqtt-discovered" className="text-sm font-semibold text-ink-100">
              {t("mqtt.discovered", { n: proposals.length })}
            </h3>
            <Button variant="ghost" size="sm" onClick={() => void run(async () => (setProposals(await hubClient().mqttDiscovered()), null))}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </div>
          {proposals.length === 0 ? <p className="text-xs text-ink-400">{t("mqtt.discoveredEmpty")}</p> : null}
          <ul className="scrollbar-thin max-h-64 space-y-1 overflow-y-auto">
            {proposals.map((p) => (
              <li key={p.key} className="flex items-center justify-between gap-2 rounded-lg border border-ink-700 px-2 py-1.5 text-xs" data-testid={`mqtt-proposal-${p.uniqueId ?? p.key}`}>
                <span className="min-w-0">
                  <span className="block truncate text-ink-100" dir="auto">
                    {p.name ?? p.key} <span className="text-ink-400">· {p.component}</span>
                  </span>
                  <span className="block truncate font-mono text-[11px] text-ink-400" dir="ltr">
                    {p.stateTopic ?? "—"} → {p.commandTopic ?? t("mqtt.readOnly")}
                  </span>
                  {!p.supported && p.reason ? <span className="block text-[11px] text-warn">{p.reason}</span> : null}
                </span>
                {p.supported ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || p.added}
                    onClick={() =>
                      void run(async () => {
                        const res = await hubClient().mqttAdopt([p.key]);
                        for (const d of res.added) useHub.setState((s) => ({ devices: { ...s.devices, [d.id]: d }, order: s.order.includes(d.id) ? s.order : [...s.order, d.id] }));
                        setProposals(await hubClient().mqttDiscovered());
                        return res.added.length ? t("mqtt.added") : (res.skipped[0]?.error ?? null);
                      })
                    }
                  >
                    {p.added ? t("hub.add.ha.added") : t("hub.add.ha.add")}
                  </Button>
                ) : (
                  <Badge tone="neutral">{t("mqtt.unsupported")}</Badge>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {connected ? (
        <section className="space-y-3 rounded-xl border border-ink-700 p-3" aria-labelledby="mqtt-manual">
          <h3 id="mqtt-manual" className="text-sm font-semibold text-ink-100">
            {t("mqtt.manual")}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Row id="mqtt-name" label={t("mqtt.name")}>
              <Input id="mqtt-name" value={name} onChange={(e) => setName(e.target.value)} />
            </Row>
            <Row id="mqtt-type" label={t("hub.add.type")}>
              <select id="mqtt-type" className="h-11 w-full rounded-xl border border-ink-600 bg-ink-900 px-3 text-sm" value={type} onChange={(e) => setType(e.target.value as MqttType)}>
                {TYPES.map((x) => (
                  <option key={x} value={x}>
                    {t(`hub.type.${x}`)}
                  </option>
                ))}
              </select>
            </Row>
            <Row id="mqtt-state-topic" label={t("mqtt.stateTopic")}>
              <Input id="mqtt-state-topic" dir="ltr" value={stateTopic} onChange={(e) => setStateTopic(e.target.value)} placeholder="home/relay1/state" />
            </Row>
            {type !== "sensor" ? (
              <Row id="mqtt-cmd-topic" label={t("mqtt.commandTopic")} hint={t("mqtt.commandTopicHint")}>
                <Input id="mqtt-cmd-topic" dir="ltr" value={commandTopic} onChange={(e) => setCommandTopic(e.target.value)} placeholder="home/relay1/set" />
              </Row>
            ) : null}
            <Row id="mqtt-on" label={t("mqtt.payloadOn")}>
              <Input id="mqtt-on" dir="ltr" value={payloadOn} onChange={(e) => setPayloadOn(e.target.value)} />
            </Row>
            <Row id="mqtt-off" label={t("mqtt.payloadOff")}>
              <Input id="mqtt-off" dir="ltr" value={payloadOff} onChange={(e) => setPayloadOff(e.target.value)} />
            </Row>
            <Row id="mqtt-json" label={t("mqtt.jsonKey")} hint={t("mqtt.jsonKeyHint")}>
              <Input id="mqtt-json" dir="ltr" value={jsonKey} onChange={(e) => setJsonKey(e.target.value)} placeholder="state" />
            </Row>
          </div>
          {type === "switch" || type === "outlet" || type === "light" ? <Switch id="mqtt-jsoncmd" label={t("mqtt.jsonCommands")} checked={jsonCommands} onCheckedChange={setJsonCommands} /> : null}
          <Button
            variant="secondary"
            size="sm"
            disabled={busy || !name.trim() || !(stateTopic.trim() || commandTopic.trim())}
            data-testid="mqtt-add-manual"
            onClick={() =>
              void run(async () => {
                await add({
                  device: {
                    integration: "mqtt",
                    id: slugifyId(name, ids),
                    name: name.trim(),
                    type,
                    ...(stateTopic.trim() ? { stateTopic: stateTopic.trim() } : {}),
                    ...(type !== "sensor" && commandTopic.trim() ? { commandTopic: commandTopic.trim() } : {}),
                    payloadOn: payloadOn || "ON",
                    payloadOff: payloadOff || "OFF",
                    ...(jsonKey.trim() ? { stateJsonKey: jsonKey.trim() } : {}),
                    ...(jsonCommands && type !== "cover" && type !== "sensor" ? { jsonCommands: true } : {}),
                  },
                });
                setName("");
                return t("mqtt.added");
              })
            }
          >
            {t("mqtt.addManual")}
          </Button>
        </section>
      ) : null}
      <Button variant="ghost" size="sm" onClick={onDone}>
        {t("hub.add.ha.done")}
      </Button>
    </div>
  );
}

/** Read-only view of recent messages on subscribed topics (secret-looking fields redacted by the hub). */
export function MqttInspector() {
  const { t } = useT();
  const [messages, setMessages] = useState<MqttMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = () =>
    hubClient()
      .mqttInspector()
      .then((m) => {
        setMessages(m);
        setError(null);
      })
      .catch((err) => setError(describeError(err).message));
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 4000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="space-y-2" data-testid="mqtt-inspector">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-ink-300">{t("mqtt.inspectorHint")}</p>
        <Button variant="ghost" size="sm" onClick={() => void refresh()} aria-label={t("mqtt.refresh")}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </div>
      {error ? <p className="text-xs text-danger">{error}</p> : null}
      {messages && messages.length === 0 ? <p className="text-xs text-ink-400">{t("mqtt.inspectorEmpty")}</p> : null}
      <ul className="scrollbar-thin max-h-72 space-y-1 overflow-y-auto font-mono text-[11px]" dir="ltr">
        {(messages ?? []).map((m, i) => (
          <li key={`${m.at}-${m.topic}-${i}`} className={cn("rounded border border-ink-800 px-2 py-1", m.kind === "device" ? "text-ink-100" : "text-ink-300")}>
            <span className="text-ink-400">{m.at.slice(11, 19)}</span> <span className="text-accent">{m.topic}</span> {m.retained ? <span className="text-warn">[retained]</span> : null}
            <span className="block break-all text-ink-300">{m.payload}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
