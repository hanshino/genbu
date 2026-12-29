import Link from "next/link";
import type { ReactNode } from "react";
import type { SkillLearnInfo } from "@/lib/queries/magic-learn";

interface SkillRequirementsProps {
  learn: SkillLearnInfo;
  /** 施放要拿的武器；不限為 null。 */
  weapon: string | null;
}

/** 學習條件：第一級的角色等級與經驗、前置技能、武器。逐級的數字在下面的等級表。 */
export function SkillRequirements({ learn, weapon }: SkillRequirementsProps) {
  const first = learn.levels[0];
  const rows: { label: string; value: ReactNode }[] = [];
  if (first) {
    if (first.charLevel != null) rows.push({ label: "角色等級", value: `Lv ${first.charLevel} 起` });
    rows.push({
      label: `學 Lv ${first.level}`,
      value:
        first.exp === null
          ? "技能視窗學不到，要靠任務、NPC 或秘笈"
          : first.exp === 0
            ? "不用經驗"
            : `${first.exp.toLocaleString()} 經驗`,
    });
  }
  if (learn.isMeridian) {
    rows.push({
      label: "打通方式",
      value: (
        <Link href="/tools/meridian" className="underline underline-offset-4 hover:text-primary">
          經脈穴道，成功率與丹田花費看經脈頁
        </Link>
      ),
    });
  }
  if (learn.prereqs.length > 0 && first) {
    rows.push({
      label: "前置技能",
      value: (
        <ul className="space-y-1">
          {learn.prereqs.map((p) => (
            <li key={`${p.level}-${p.id}`}>
              <Link
                href={`/skills/${p.id}?level=${p.reqLevel}`}
                className="underline underline-offset-4 hover:text-primary"
              >
                {p.name} Lv {p.reqLevel}
              </Link>
              {p.level > first.level && (
                <span className="text-muted-foreground">（學 Lv {p.level} 起）</span>
              )}
            </li>
          ))}
        </ul>
      ),
    });
  }
  if (weapon) rows.push({ label: "需要武器", value: weapon });
  if (rows.length === 0) return null;

  return (
    <section
      aria-labelledby="skill-requirements"
      className="rounded-lg border border-border/60 bg-card"
    >
      <h2 id="skill-requirements" className="border-b border-border/60 px-4 py-2 text-sm font-medium">
        學習條件
      </h2>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 px-4 py-3 text-sm">
        {rows.map((r) => (
          <div key={r.label} className="contents">
            <dt className="text-muted-foreground">{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
