import Link from "next/link";
import {
  EVENTS,
  WEEKDAYS,
  fitsLevel,
  formatWait,
  nextSlot,
  slotPhase,
  slotsOn,
  type EventKey,
  type EventSlot,
  type TaipeiTime,
} from "@/lib/event-schedule";
import { cn } from "@/lib/utils";
import { SceneImage, textLink } from "@/components/daily/scene-image";

const slotId = (s: EventSlot) => `${s.day}-${s.start}-${s.event}`;

function Where({ event }: { event: EventKey }) {
  if (event === "quiz") {
    return (
      <Link href="/quiz" className={textLink}>
        查猜謎題庫
      </Link>
    );
  }
  return EVENTS[event].where ?? null;
}

function phaseText(slot: EventSlot, now: TaipeiTime): string | null {
  switch (slotPhase(slot, now)) {
    case "open":
      return slot.closes ? `進行中，${slot.closes} 停止入場` : "現在開始";
    case "began":
      return `${slot.start} 已開始${slot.event === "demon" ? "，停止入場時間還沒確認" : ""}`;
    case "closed":
      return `${slot.closes} 已停止入場`;
    default:
      return null;
  }
}

function SlotRow({
  slot,
  now,
  level,
  lead,
}: {
  slot: EventSlot;
  now: TaipeiTime;
  level: number | null;
  /** 下一場：放大並顯示倒數 */
  lead?: { dayLabel: string | null; status: string };
}) {
  const phase = slotPhase(slot, now);
  const quiet = !lead && (!fitsLevel(slot, level) || phase === "began" || phase === "closed");
  const hasWhere = slot.event === "quiz" || EVENTS[slot.event].where;
  const status = phaseText(slot, now);
  return (
    <li
      className={cn(
        "grid grid-cols-[68px_1fr] items-baseline gap-x-3 border-t py-3.5 first:border-t-0 sm:grid-cols-[84px_1fr]",
        lead && "py-5",
        quiet && "text-muted-foreground",
      )}
    >
      <time
        className={cn(
          "font-bold tabular-nums",
          lead ? "text-2xl sm:text-3xl" : "text-base sm:text-2xl",
          quiet && "font-medium",
        )}
      >
        {slot.start}
      </time>
      <h2 className={cn("font-semibold", lead ? "text-2xl" : "text-base", quiet && "font-normal")}>
        {lead?.dayLabel && `${lead.dayLabel} `}
        {EVENTS[slot.event].name}
      </h2>
      <p className="col-start-2 text-sm text-muted-foreground">
        <Where event={slot.event} />
        {hasWhere && " · "}
        {slot.note ?? EVENTS[slot.event].level}
      </p>
      {lead ? (
        <p className="col-start-2 font-bold text-primary-ink">{lead.status}</p>
      ) : (
        status && <p className="col-start-2 text-sm text-muted-foreground">{status}</p>
      )}
    </li>
  );
}

export function TodayPanel({ now, level }: { now: TaipeiTime; level: number | null }) {
  const next = nextSlot(now, level);
  const today = slotsOn(now.day);
  const status = next && (phaseText(next.slot, now) ?? formatWait(next.wait));
  const nextToday = next?.daysAway === 0;
  return (
    <section
      aria-label="今天的活動"
      className="mt-5 grid overflow-hidden rounded-xl border bg-card lg:grid-cols-[5fr_7fr]"
    >
      <div className="flex flex-col px-[18px] pt-5 pb-3 sm:px-8 sm:pt-7 sm:pb-6 lg:min-h-[440px]">
        <div className="flex items-end gap-4 border-b pb-5">
          <span className="font-heading text-[60px] leading-[.95] font-bold tracking-tight sm:text-[88px]">
            週{WEEKDAYS[now.day]}
          </span>
          <span className="tabular-nums">
            {now.month} 月 {now.date} 日
          </span>
        </div>
        <ul>
          {next && status && !nextToday && (
            <SlotRow
              slot={next.slot}
              now={now}
              level={level}
              lead={{
                dayLabel: next.daysAway === 1 ? "明天" : `週${WEEKDAYS[next.slot.day]}`,
                status: next.daysAway === 7 ? formatWait(next.wait) : status,
              }}
            />
          )}
          {today.map((slot) => (
            <SlotRow
              key={slotId(slot)}
              slot={slot}
              now={now}
              level={level}
              lead={
                nextToday && status && next.slot === slot ? { dayLabel: null, status } : undefined
              }
            />
          ))}
        </ul>
      </div>
      <div className="relative order-first aspect-[2/1] lg:order-none lg:aspect-auto">
        <SceneImage
          name={next?.slot.event ?? "guild"}
          width={1200}
          height={640}
          eager
          className="absolute inset-0 h-full"
        />
      </div>
    </section>
  );
}

export function WeekTable({ today, level }: { today: number; level: number | null }) {
  return (
    <section className="mt-11 sm:mt-14">
      <h2 className="mb-4 text-2xl font-bold">這一週</h2>
      <ul className="overflow-hidden rounded-xl border bg-card lg:grid lg:grid-cols-7">
        {[1, 2, 3, 4, 5, 6, 0].map((day) => (
          <li
            key={day}
            className={cn(
              "grid grid-cols-[44px_1fr] gap-3 border-t px-4 py-3.5 first:border-t-0 lg:block lg:border-t-0 lg:border-l lg:px-2.5 lg:pb-4 lg:first:border-l-0",
              day === today && "bg-secondary",
            )}
          >
            <h3 className="lg:flex lg:h-9 lg:items-baseline lg:justify-between lg:px-0.5">
              <span className="sr-only">週</span>
              <span className="text-2xl leading-none font-bold">{WEEKDAYS[day]}</span>
              {day === today && (
                <span className="mt-1 block font-sans text-xs font-bold tracking-normal">今天</span>
              )}
            </h3>
            <div className="grid gap-2 sm:gap-3 lg:gap-4">
              {slotsOn(day).map((slot) => {
                const off = !fitsLevel(slot, level);
                return (
                  <div
                    key={slotId(slot)}
                    className={cn(
                      "grid grid-cols-[56px_1fr] items-baseline gap-x-2 sm:grid-cols-[88px_56px_1fr] sm:items-center lg:block",
                      off && "text-muted-foreground",
                    )}
                  >
                    <SceneImage
                      name={`t-${slot.event}`}
                      width={400}
                      height={250}
                      className={cn(
                        "hidden aspect-[8/5] rounded-md sm:block lg:mb-2",
                        off && "opacity-40",
                      )}
                    />
                    <time className={cn("block font-bold tabular-nums", off && "font-medium")}>
                      {slot.start}
                    </time>
                    <div>
                      <p className={cn("text-sm font-medium", off && "font-normal")}>
                        {EVENTS[slot.event].name}
                      </p>
                      {(slot.note ?? slot.closes) && (
                        <p className="text-xs text-muted-foreground">
                          {slot.note ?? `${slot.closes} 停止入場`}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </li>
        ))}
      </ul>
      <ul className="mt-5 grid grid-cols-2 gap-x-7 gap-y-4 text-sm lg:grid-cols-4">
        {(Object.keys(EVENTS) as EventKey[]).map((key) => (
          <li key={key}>
            <h3 className="text-base font-semibold">{EVENTS[key].name}</h3>
            <p className="text-muted-foreground">{EVENTS[key].level}</p>
            <p>
              <Where event={key} />
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
