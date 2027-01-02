import { Checkbox } from "@/components/ui/checkbox";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { LineIcon } from "@/components/auth/line-icon";
import { cn } from "@/lib/utils";

export const LINE_BUTTON =
  "inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#06C755] px-4 text-sm font-medium text-white transition-colors outline-none hover:bg-[#05A948] focus-visible:ring-3 focus-visible:ring-[#06C755]/45 active:translate-y-px sm:h-9";

export const PRICE_ERROR = "請填大於 0、低於 9,999 的數字，例如 65。";

export function PriceInput({
  unit,
  className,
  ...props
}: React.ComponentProps<"input"> & { unit: string }) {
  return (
    <InputGroup className={cn("h-11 w-40 sm:h-9", className)}>
      <InputGroupInput inputMode="decimal" autoComplete="off" className="tabular-nums" {...props} />
      <InputGroupAddon align="inline-end">{unit}</InputGroupAddon>
    </InputGroup>
  );
}

export function ModifiedCheckbox(props: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 w-fit cursor-pointer items-center gap-2 text-sm sm:min-h-8">
      <Checkbox {...props} />
      包含已強化或鑲嵌的
    </label>
  );
}

const NOTE =
  "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-muted px-4 py-3 text-sm text-foreground";

export function AddFriendNote({ url }: { url: string }) {
  return (
    <div role="status" className={NOTE}>
      <span className="min-w-0 flex-1 basis-56">加官方帳號為 LINE 好友後，才收得到通知。</span>
      <a href={url} target="_blank" rel="noopener noreferrer" className={LINE_BUTTON}>
        <LineIcon className="size-5" />加 LINE 好友
      </a>
    </div>
  );
}

export function QuotaNote({ children }: { children?: React.ReactNode }) {
  return (
    <p role="status" className={NOTE}>
      <span>這個月的 LINE 通知已經發完，下個月 1 日恢復。{children}</span>
    </p>
  );
}
