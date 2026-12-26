"use client";

import { useState } from "react";
import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";
import { cn } from "@/lib/utils";

function Collapsible({ defaultOpen, ...props }: CollapsiblePrimitive.Root.Props) {
  // 伺服器重繪（例如換頁）可能帶來不同的 defaultOpen；只認掛載當下的值，否則 Base UI 會報錯
  const [initialOpen] = useState(defaultOpen);
  return <CollapsiblePrimitive.Root data-slot="collapsible" defaultOpen={initialOpen} {...props} />;
}

function CollapsibleTrigger({
  className,
  ...props
}: CollapsiblePrimitive.Trigger.Props) {
  return (
    <CollapsiblePrimitive.Trigger
      data-slot="collapsible-trigger"
      className={cn(
        "w-full text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-0",
        className,
      )}
      {...props}
    />
  );
}

function CollapsiblePanel({
  className,
  ...props
}: CollapsiblePrimitive.Panel.Props) {
  return (
    <CollapsiblePrimitive.Panel
      data-slot="collapsible-panel"
      className={cn(
        "overflow-hidden transition-[height] duration-150 ease-out data-starting-style:h-0 data-ending-style:h-0 h-[var(--collapsible-panel-height)]",
        className,
      )}
      {...props}
    />
  );
}

export { Collapsible, CollapsiblePanel, CollapsibleTrigger };
