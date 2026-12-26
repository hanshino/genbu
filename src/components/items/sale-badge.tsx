import { ShoppingBagIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";

/** 商城販售中與單買價。 */
export function SaleBadge({ gp }: { gp: number }) {
  return (
    <Badge variant="outline" className="bg-card">
      <ShoppingBagIcon aria-hidden />
      販售中 <span className="font-mono tabular-nums">{gp}</span> 購物金
    </Badge>
  );
}
