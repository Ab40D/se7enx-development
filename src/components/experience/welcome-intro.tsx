"use client";
/**
 * Cinematic welcome — "THE BUILDING COMES ALIVE" (first visit only, "Replay intro" any time):
 *   dark architectural blueprint appears → a golden pulse spreads from the SE7ENX Hub through
 *   the building → lights, shutters, HVAC and sensors activate → the building becomes the
 *   Digital Twin → SE7ENX reveal. ~8 s, skippable at any moment, never blocks direct access
 *   to the demo, static when the user prefers reduced motion, and no sound ever autoplays:
 *   the spoken welcome only starts if the browser allows it, otherwise a button is offered.
 *
 * The spoken welcome uses the Web Speech API. Browsers usually block speech without a user
 * gesture: then a "Play welcome" button is shown. The UI only says "Speaking…" once the browser
 * actually started speaking.
 */
import { Dialog } from "radix-ui";
import { Cable, FlaskConical, House, Play, RotateCcw, Volume2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { LogoMark, Wordmark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { speak, stopSpeaking } from "@/lib/assistant/speech";
import { DEMO } from "@/lib/demo/config";
import { useReducedMotion } from "@/lib/device";
import { useExperience } from "@/lib/experience/store";
import { useT } from "@/lib/i18n";
import { useUi } from "@/lib/state/ui-store";
import { cn } from "@/lib/utils";
import { TwinRoom } from "./twin-room";

type Phase = 0 | 1 | 2 | 3 | 4;
type VoiceState = "idle" | "speaking" | "done" | "blocked" | "unsupported" | "no-voice";

const TIMELINE: [Phase, number][] = [
  [1, 300], // blueprint
  [2, 2600], // golden pulse from the hub
  [3, 5000], // devices activate, twin reveal
  [4, 7200], // light on + SE7ENX reveal
];

export function WelcomeIntro() {
  const open = useUi((s) => s.introOpen);
  if (!open) return null;
  return <IntroOverlay />;
}

function IntroOverlay() {
  const { t, locale, dir } = useT();
  const reduced = useReducedMotion();
  const closeIntro = useUi((s) => s.closeIntro);
  const setTab = useUi((s) => s.setTab);
  const selectSim = useExperience((s) => s.selectSim);
  const [run, setRun] = useState(0);
  const [phase, setPhase] = useState<Phase>(0);
  const [voice, setVoice] = useState<VoiceState>("idle");
  const shown: Phase = reduced ? 4 : phase;

  // animation timeline (restarted by "Replay")
  useEffect(() => {
    if (reduced) return;
    const timers = TIMELINE.map(([p, ms]) => setTimeout(() => setPhase(p), ms));
    return () => timers.forEach(clearTimeout);
  }, [reduced, run]);

  const playWelcome = useCallback(() => {
    void speak(t("intro.spoken"), locale, {
      onStart: () => setVoice("speaking"),
      onEnd: () => setVoice("done"),
    }).then(({ outcome }) => {
      if (outcome === "blocked") setVoice("blocked");
      else if (outcome === "unsupported") setVoice("unsupported");
      else if (outcome === "no-voice") setVoice("no-voice");
    });
  }, [t, locale]);

  // try to speak once when the intro opens; browsers may block it until the user interacts
  useEffect(() => {
    const timer = setTimeout(playWelcome, reduced ? 0 : 400);
    return () => {
      clearTimeout(timer);
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening / replay
  }, [run]);

  const finish = (next?: "connect" | "simulation" | "home") => {
    stopSpeaking();
    closeIntro();
    if (next === "simulation") {
      selectSim();
      setTab("experience");
    } else if (next === "connect") {
      setTab("connect");
    } else if (next === "home") {
      setTab("home");
    }
  };

  const restart = () => {
    stopSpeaking();
    setVoice("idle");
    setPhase(0);
    setRun((r) => r + 1);
  };

  return (
    <Dialog.Root open onOpenChange={(o) => (o ? undefined : finish())}>
      <Dialog.Portal>
        <Dialog.Content
          dir={dir}
          data-testid="welcome-intro"
          data-phase={shown}
          aria-describedby="intro-support"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            document.getElementById("intro-skip")?.focus();
          }}
          className="fixed inset-0 z-[70] flex flex-col overflow-y-auto bg-ink-950 focus:outline-none"
        >
          {/* dark premium stage + light reflections */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(900px_520px_at_50%_30%,rgb(79_140_255/0.10),transparent_65%),radial-gradient(700px_420px_at_50%_80%,rgb(255_207_153/0.06),transparent_70%)]"
          />
          <div aria-hidden className="intro-sheen pointer-events-none absolute inset-0" />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 transition-opacity duration-1000"
            style={{ opacity: shown >= 3 ? 1 : 0, background: "radial-gradient(520px 380px at 50% 45%, rgb(255 207 153 / 0.13), transparent 70%)" }}
          />

          <div className="relative z-10 flex items-center justify-end gap-2 p-3 sm:p-5">
            <Button id="intro-skip" variant="ghost" size="sm" onClick={() => finish()} data-testid="intro-skip">
              <X className="h-3.5 w-3.5" aria-hidden />
              {t("intro.skip")}
            </Button>
          </div>

          <div className="relative z-10 mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center gap-6 px-5 pb-10 text-center">
            {/* original logo, uniform scale only — never distorted, recoloured or cropped */}
            <div
              className={cn(
                "flex flex-col items-center gap-3 transition-all duration-700",
                shown >= 1 ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0",
              )}
            >
              <LogoMark className="h-16 w-16 sm:h-20 sm:w-20" />
              <span dir="ltr">
                <Wordmark className="text-2xl sm:text-3xl" />
              </span>
            </div>

            <div className="relative w-full max-w-xl">
              {/* Scene 1-2: architectural blueprint, then the hub pulse spreading through it */}
              <div
                aria-hidden
                className={cn("transition-opacity duration-1000", shown >= 3 ? "pointer-events-none absolute inset-0 opacity-0" : "opacity-100")}
                data-testid="intro-blueprint"
                style={{ opacity: shown === 0 ? 0 : shown >= 3 ? 0 : 1 }}
              >
                <svg viewBox="0 0 400 240" className="w-full drop-shadow-[0_30px_60px_rgba(0,0,0,0.6)]" aria-hidden>
                  <defs>
                    <radialGradient id="intro-pulse" cx="50%" cy="50%" r="50%">
                      <stop offset="0" stopColor="#f5b84b" stopOpacity="0.85" />
                      <stop offset="0.4" stopColor="#f5b84b" stopOpacity="0.25" />
                      <stop offset="1" stopColor="#f5b84b" stopOpacity="0" />
                    </radialGradient>
                  </defs>
                  <g fill="none" stroke="#4f8cff" strokeOpacity="0.55" strokeWidth="1">
                    <rect x="60" y="40" width="280" height="160" />
                    <line x1="60" y1="110" x2="340" y2="110" />
                    <line x1="150" y1="40" x2="150" y2="110" />
                    <line x1="240" y1="110" x2="240" y2="200" />
                    <line x1="150" y1="150" x2="240" y2="150" />
                    <rect x="85" y="60" width="40" height="30" strokeOpacity="0.35" />
                    <rect x="265" y="60" width="50" height="30" strokeOpacity="0.35" />
                    <rect x="85" y="130" width="40" height="45" strokeOpacity="0.35" />
                    <rect x="265" y="130" width="50" height="45" strokeOpacity="0.35" />
                  </g>
                  <g stroke="#f5b84b" strokeOpacity={shown >= 2 ? 0.9 : 0} strokeWidth="1.2" style={{ transition: "stroke-opacity 1.2s ease 0.2s" }}>
                    <path d="M200 110 L105 75 M200 110 L290 75 M200 110 L105 152 M200 110 L290 152 M200 110 L200 55" fill="none" />
                  </g>
                  <circle cx="200" cy="110" r={shown >= 2 ? 90 : 6} fill="url(#intro-pulse)" style={{ transition: "r 2s ease" }} />
                  <circle cx="200" cy="110" r="7" fill="#f5b84b" />
                  <g fill="#f5b84b" opacity={shown >= 2 ? 1 : 0.25} style={{ transition: "opacity 1s ease 0.8s" }}>
                    <circle cx="105" cy="75" r="3.5" /><circle cx="290" cy="75" r="3.5" />
                    <circle cx="105" cy="152" r="3.5" /><circle cx="290" cy="152" r="3.5" /><circle cx="200" cy="55" r="3.5" />
                  </g>
                </svg>
                <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.25em] text-ink-400">{t("intro.blueprint")}</p>
              </div>
              {/* Scene 3-5: the building becomes the Digital Twin and comes alive */}
              <TwinRoom lit={shown >= 4} revealed={shown >= 3} label={t("intro.roomLabel")} className="drop-shadow-[0_30px_60px_rgba(0,0,0,0.6)]" />
            </div>

            <div
              className={cn("space-y-3 transition-all duration-700", shown >= 4 ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-2 opacity-0")}
            >
              <Dialog.Title className="text-balance text-2xl font-semibold text-ink-50 sm:text-3xl">{t("intro.title")}</Dialog.Title>
              <p id="intro-support" className="mx-auto max-w-xl text-balance text-sm leading-relaxed text-ink-200 sm:text-base">
                {t("intro.support")}
              </p>
              <p className="text-xs text-ink-400" dir="ltr">{t("intro.founder", { name: "Abdelkhalek Mammeri" })}</p>
              <div className="flex flex-col items-center justify-center gap-3 pt-2 sm:flex-row">
                {DEMO ? (
                  <Button variant="primary" size="lg" onClick={() => finish("home")} data-testid="intro-demo" tabIndex={shown >= 4 ? 0 : -1}>
                    <House className="h-5 w-5" aria-hidden />
                    {t("demo.introOpen")}
                  </Button>
                ) : (
                  <Button variant="primary" size="lg" onClick={() => finish("connect")} data-testid="intro-connect" tabIndex={shown >= 4 ? 0 : -1}>
                    <Cable className="h-5 w-5" aria-hidden />
                    {t("intro.connect")}
                  </Button>
                )}
                <Button variant="outline" size="lg" onClick={() => finish("simulation")} data-testid="intro-explore" tabIndex={shown >= 4 ? 0 : -1}>
                  <FlaskConical className="h-5 w-5" aria-hidden />
                  {t("intro.explore")}
                </Button>
              </div>
            </div>

            <div
              className="flex min-h-9 flex-wrap items-center justify-center gap-2 text-xs text-ink-300"
              aria-live="polite"
              data-testid="intro-voice"
              data-voice={voice}
            >
              {voice === "speaking" ? (
                <span className="inline-flex items-center gap-1.5 text-accent">
                  <Volume2 className="h-3.5 w-3.5 animate-pulse" aria-hidden />
                  {t("intro.playing")}
                </span>
              ) : voice === "blocked" ? (
                <>
                  <span>{t("intro.blocked")}</span>
                  <Button variant="secondary" size="sm" onClick={playWelcome} data-testid="intro-play">
                    <Play className="h-3.5 w-3.5" aria-hidden />
                    {t("intro.play")}
                  </Button>
                </>
              ) : voice === "unsupported" ? (
                <span>{t("intro.noSpeech")}</span>
              ) : voice === "no-voice" ? (
                <span>{t("intro.noVoice")}</span>
              ) : voice === "done" ? (
                <Button variant="ghost" size="sm" onClick={playWelcome}>
                  <Volume2 className="h-3.5 w-3.5" aria-hidden />
                  {t("intro.play")}
                </Button>
              ) : null}
              {shown >= 4 && !reduced ? (
                <Button variant="ghost" size="sm" onClick={restart} data-testid="intro-replay">
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                  {t("intro.replay")}
                </Button>
              ) : null}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
