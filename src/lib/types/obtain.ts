export type ObtainKind = "sale" | "achievement" | "shop" | "drop" | "mission" | "npc" | "compound" | "box";

/** 現在拿得到某件道具的一個管道。 */
export interface ObtainSource {
  kind: ObtainKind;
  /** 去哪裡拿：禮盒、商人、怪物、任務或配方的名稱。 */
  label: string;
  href: string | null;
  /** 開一次抽中的機率（商城禮盒）。 */
  prob?: number;
  /** 兌換價。 */
  price?: { amount: number; currency: string | null };
}
