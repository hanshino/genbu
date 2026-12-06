import { permanentRedirect } from "next/navigation";
import { compareRedirectTarget } from "@/lib/compare-redirect";

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** 比較頁已拿掉：舊網址轉到排行頁（見 compareRedirectTarget）。 */
export default async function ComparePage({ searchParams }: Props) {
  permanentRedirect(compareRedirectTarget(await searchParams));
}
