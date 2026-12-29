import Image from "next/image";
import { cn } from "@/lib/utils";

/** 從遊戲地圖裁出的場景圖（public/events）。已壓好尺寸，不必再經過 next/image 最佳化。 */
export function SceneImage({
  name,
  alt = "",
  width,
  height,
  className,
  eager,
}: {
  name: string;
  alt?: string;
  width: number;
  height: number;
  className?: string;
  eager?: boolean;
}) {
  return (
    <Image
      src={`/events/${name}.webp`}
      alt={alt}
      width={width}
      height={height}
      unoptimized
      loading={eager ? "eager" : "lazy"}
      className={cn("w-full bg-secondary object-cover dark:brightness-[.82]", className)}
    />
  );
}

export const textLink =
  "underline decoration-muted-foreground/60 underline-offset-4 outline-none hover:text-primary-ink hover:decoration-current focus-visible:ring-3 focus-visible:ring-ring/50 rounded-sm";
