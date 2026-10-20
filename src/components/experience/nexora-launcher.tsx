"use client";

/**
 * NEXORA from anywhere: a header button opening the same assistant conversation as the Experience
 * tab (shared state), in a side panel. It acts on the device selected in the Smart Light Experience
 * and goes through the same hub command pipeline and permissions as every other control.
 */
import { Dialog } from "radix-ui";
import { Sparkles, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ASSISTANT_NAME } from "@/lib/assistant/identity";
import { useT } from "@/lib/i18n";
import { AssistantChat } from "./assistant-chat";

export function NexoraLauncher() {
  const { t, dir } = useT();
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="sm" className="h-8 gap-1.5" aria-label={t("nexora.open")} title={t("nexora.open")} data-testid="nexora-launcher">
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          <span className="hidden font-semibold tracking-wide lg:inline" dir="ltr">
            {ASSISTANT_NAME}
          </span>
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
        <Dialog.Content
          dir={dir}
          className="fixed inset-y-0 end-0 z-50 flex w-full max-w-md flex-col gap-3 overflow-y-auto border-s border-ink-700 bg-ink-950 p-4 shadow-2xl focus-visible:outline-none"
          data-testid="nexora-dialog"
        >
          <div className="flex items-center justify-between gap-2">
            <Dialog.Title className="text-base font-semibold text-ink-50" dir="ltr">
              {ASSISTANT_NAME}
            </Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("nexora.close")}>
                <X className="h-4 w-4" aria-hidden />
              </Button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="text-xs text-ink-300">{t("nexora.description")}</Dialog.Description>
          <AssistantChat />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
