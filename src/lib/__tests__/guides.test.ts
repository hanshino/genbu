import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { guideMdxComponents } from "@/components/guides/mdx-components";
import {
  getAdjacentGuides,
  getGuide,
  getGuides,
  extractHeadings,
  headingId,
  renderGuideBody,
  toGuideMeta,
  type GuideStage,
} from "../guides";
import { getGuideRef, type GuideRefKind } from "../guide-refs";
import { getItemBoxContents } from "../queries/mission-logic";
import { getMissionDetail } from "../queries/missions";
import { getStepData } from "../guide-steps.server";
import type { StepInput } from "../guide-steps";

const CONTENT_DIR = path.join(process.cwd(), "content", "guides");

/** 每篇攻略去掉 frontmatter 的內文。 */
const BODIES = getGuides().map(({ slug, category }) => ({
  slug,
  dungeon: category === "dungeon",
  body: getGuide(slug)!.source,
}));
const DUNGEONS = BODIES.filter((g) => g.dungeon);

describe("getGuides", () => {
  it("每個 mdx 都列出、依 order 排序、必填欄位完整", () => {
    const guides = getGuides();
    const files = fs.readdirSync(CONTENT_DIR).filter((f) => f.endsWith(".mdx"));
    expect(guides.map((g) => `${g.slug}.mdx`).sort()).toEqual(files.sort());
    const orders = guides.map((g) => g.order);
    expect(orders).toEqual([...new Set(orders)].sort((a, b) => a - b));

    const validStages: GuideStage[] = ["beginner", "sub-clan", "advanced", "rebirth", "topic"];
    for (const g of guides) {
      expect(g.slug).toMatch(/^[a-z0-9-]+$/);
      for (const text of [g.title, g.summary, g.author]) expect(text.trim(), g.slug).not.toBe("");
      expect(validStages).toContain(g.stage);
      expect(Array.isArray(g.unlocks)).toBe(true);
      expect(g.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(g.readingMinutes).toBeGreaterThanOrEqual(1);
      expect(g.category === "dungeon", g.slug).toBe(g.slug.startsWith("dungeon-"));
    }
  });

  it("攻略不能用 /guides 底下靜態路由佔走的 slug", () => {
    expect(() => toGuideMeta({ slug: "dungeons" }, "", "dungeons.mdx")).toThrow(/保留字/);
  });
});

describe("headingId / extractHeadings", () => {
  it("頭尾空白去掉，中間空白併成一個連字號", () => {
    expect(headingId("  foo   bar ")).toBe("foo-bar");
  });

  it("## 標題與 DungeonStep 依文件順序合併，編號補零，錨點只用標題，屬性順序不拘", () => {
    const body = `
## 前言

<DungeonStep n={1} title="外圍" stage={1932}>
內文
</DungeonStep>

## 中場休息

<DungeonStep
  title="水源"
  stage={1932}
  crop={[150, 380, 1400, 1380]}
  n={12}
>
內文
</DungeonStep>
`;
    expect(extractHeadings(body)).toEqual([
      { id: "前言", text: "前言" },
      { id: "外圍", text: "01 · 外圍" },
      { id: "中場休息", text: "中場休息" },
      { id: "水源", text: "12 · 水源" },
    ]);
  });
});

describe("getGuide", () => {
  it("路徑穿越、不合格式與不存在的 slug 都回 null", () => {
    const bad = [
      "../etc",
      "../../etc/passwd",
      "..%2f..%2fetc",
      "foo/bar",
      "Beginner-1-30",
      "beginner_1_30",
      "does-not-exist-guide",
    ];
    for (const slug of bad) expect(getGuide(slug), slug).toBeNull();
  });
});

it("getAdjacentGuides：成長路線前後相接，頭尾為 null；主題文章與不存在的 slug 沒有前後篇", () => {
  const around = (slug: string) => {
    const { prev, next } = getAdjacentGuides(slug);
    return [prev?.slug ?? null, next?.slug ?? null];
  };
  expect(around("beginner-1-30")).toEqual([null, "sub-clan-30-65"]);
  expect(around("sub-clan-30-65")).toEqual(["beginner-1-30", "advanced-65-100"]);
  expect(around("rebirth-100-140")).toEqual(["advanced-65-100", null]);
  expect(around("party-exp")).toEqual([null, null]);
  expect(around("does-not-exist")).toEqual([null, null]);
});

describe("攻略內文引用的遊戲資料", () => {
  /** 掃出所有 `<標籤 id={n}`，回傳查不到資料的「檔名 標籤 id」。 */
  function unresolved(tags: string[], resolves: (tag: string, id: number) => boolean) {
    const found: string[] = [];
    const missing: string[] = [];
    for (const { slug, body } of BODIES) {
      for (const [, tag, id] of body.matchAll(/<([A-Z]\w+)\s+id=\{(\d+)\}/g)) {
        if (!tags.includes(tag)) continue;
        found.push(tag);
        if (!resolves(tag, Number(id))) missing.push(`${slug} <${tag} id={${id}}>`);
      }
    }
    // 每種標籤都要真的掃到，不然規則失效也不會發現。
    expect([...new Set(found)].sort()).toEqual([...tags].sort());
    return missing;
  }

  it("Item／Map／Monster／Skill／Mission 連結都查得到", () => {
    const missing = unresolved(["Item", "Map", "Monster", "Skill", "Mission"], (tag, id) => {
      const kind = tag.toLowerCase() as GuideRefKind;
      const ref = getGuideRef(kind, id);
      return ref?.id === id && ref.kind === kind && ref.name !== "" && ref.href.startsWith("/");
    });
    expect(missing).toEqual([]);
  });

  it("BoxContents 有內容物、MissionCard 查得到任務", () => {
    const missing = unresolved(["BoxContents", "MissionCard"], (tag, id) =>
      tag === "BoxContents" ? getItemBoxContents(id).length > 0 : getMissionDetail(id) !== null,
    );
    expect(missing).toEqual([]);
  });
});

describe("getGuideRef", () => {
  it("不存在或不合法的 id 回 null", () => {
    for (const kind of ["item", "map", "monster", "skill", "mission"] as const) {
      expect(getGuideRef(kind, 999999999)).toBeNull();
    }
    for (const id of [0, -1, 1.5]) expect(getGuideRef("item", id)).toBeNull();
  });

  it("道具與怪物帶圖，任務帶連結與說明", () => {
    expect(getGuideRef("item", 24222)?.icon?.url).toBeTruthy(); // 新手禮盒
    expect(getGuideRef("monster", 8126)?.icon?.url).toBeTruthy(); // ●李大嘴
    const mission = getGuideRef("mission", 801)!;
    expect(mission).toMatchObject({ name: "如假似真", href: "/missions/801", icon: null });
    expect(mission.facts.length).toBeGreaterThan(0);
  });
});

/** 解出開場標籤的 props（字串或 {JS 字面值}）。內容都是本 repo 自己寫的，可以直接求值。 */
function parseTagProps(attrs: string): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  const re = /([a-zA-Z][\w-]*)\s*=\s*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrs)) !== null) {
    let end = re.lastIndex;
    if (attrs[end] === "{") {
      let depth = 0;
      do {
        if (attrs[end] === "{") depth++;
        else if (attrs[end] === "}") depth--;
        end++;
      } while (depth > 0);
      props[m[1]] = new Function(`return (${attrs.slice(re.lastIndex + 1, end - 1)});`)();
    } else {
      end = attrs.indexOf(attrs[end], end + 1) + 1;
      props[m[1]] = attrs.slice(re.lastIndex + 1, end - 1);
    }
    re.lastIndex = end;
  }
  return props;
}

describe("迷宮攻略", () => {
  it("每個 DungeonStep：編號連續、有底圖、怪物與標記有座標、路線與通道都畫得出來", () => {
    const problems: string[] = [];
    for (const { slug, body } of DUNGEONS) {
      const steps = [...body.matchAll(/<DungeonStep\b([\s\S]*?)>/g)].map((m) =>
        parseTagProps(m[1]),
      );
      if (steps.length === 0) problems.push(`${slug} 沒有 DungeonStep`);
      steps.forEach((props, i) => {
        const input = props as unknown as StepInput;
        const report = (what: string) => problems.push(`${slug} 第 ${i + 1} 步：${what}`);
        if (props.n !== i + 1) report(`編號是 ${props.n}`);
        const data = getStepData(input);
        if (!data.image) report("沒有底圖");
        for (const g of data.groups) {
          if (g.map !== false && g.points.length === 0) report(`怪物組 ${g.key} 沒有座標`);
        }
        for (const mark of data.marks) {
          if (!mark.tbd && mark.points.length === 0) report(`標記 ${mark.key} 沒有座標`);
        }
        const tbd = (input.marks ?? []).filter((mark) => mark.tbd).map((mark) => mark.id);
        const missing = data.missing.filter((id) => !tbd.includes(id));
        if (missing.length > 0) report(`查不到 id ${missing.join("、")}`);
        for (const key of ["routes", "walk"] as const) {
          const drawn = (data[key] ?? []).map((x) => x.label);
          const lost = (input[key] ?? []).filter((x) => !drawn.includes(x.label));
          if (lost.length > 0) report(`${key} 畫不出來：${lost.map((x) => x.label).join("、")}`);
        }
        const [x0, y0, x1, y1] = input.crop ?? [0, 0, Infinity, Infinity];
        for (const { label, box: b } of data.zones ?? []) {
          if (b[0] < x0 || b[1] < y0 || b[2] > x1 || b[3] > y1) report(`${label} 超出本區塊`);
        }
        // 分頁沒打開就不渲染，所以在這裡檢查；步行段不能退回跨平台直線（烈漠四樓修過）。
        for (const route of data.routes ?? []) {
          route.segPaths.forEach((segment, j) => {
            if (route.points[j].as !== "portal" && !segment) report(`${route.label} 走不到下一點`);
          });
        }
      });
    }
    expect(problems).toEqual([]);
  });

  it("每篇都能編譯渲染，沒有「待作者核對」的提示", async () => {
    for (const { slug, body } of DUNGEONS) {
      const html = renderToStaticMarkup(await renderGuideBody(body, guideMdxComponents));
      expect(/alt="[^"]*地圖/.test(html), `${slug} 沒畫出地圖`).toBe(true);
      expect(html.match(/待作者核對：[^<]*/g), slug).toBeNull();
    }
  });

  it("敘事文字不用怪物編號、不寫「內功」，並說明內力與外功", () => {
    for (const { slug, body } of DUNGEONS) {
      // 外形 ID 表、標籤 props 與網址裡的數字是合法的，先拿掉。
      const prose = body
        .replace(/<details>[\s\S]*?<\/details>/g, "")
        .replace(/<[^>]*>/g, " ")
        .replace(/https?:\/\/\S+/g, "");
      const ids = (prose.match(/\b\d{4,5}\b/g) ?? []).filter((n) => !/^20\d{2}$/.test(n));
      expect(ids, slug).toEqual([]);
      expect(prose, slug).not.toContain("內功");
      expect(prose, slug).toContain("內力");
      expect(prose, slug).toContain("外功");
    }
  });
});

it("等級範圍的單個 ~ 不會變成刪除線", async () => {
  const html = renderToStaticMarkup(
    await renderGuideBody("1~9 等、低自己 2~4 等；~~真刪除線~~", {}),
  );
  expect(html).toContain("1~9 等、低自己 2~4 等");
  expect(html.match(/<del>/g)).toHaveLength(1);
});
