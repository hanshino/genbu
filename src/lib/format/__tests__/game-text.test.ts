import { expect, it } from "vitest";
import { gameTextPlain, toneOfColor, tokenizeGameText, truncateGameTokens } from "../game-text";

const text = (value: string, tone: string | null = null) => ({ type: "text", text: value, tone });
const br = { type: "br" };

it.each<[string, string, object[]]>([
  [
    "一般色碼與字面 \\n",
    "清除<FONT COLOR=007000>碧絲蛇</FONT>，\\n只有<FONT COLOR=F80000>五分鐘</FONT>。",
    [text("清除"), text("碧絲蛇", "highlight"), text("，"), br, text("只有"), text("五分鐘", "important"), text("。")],
  ],
  [
    "開標籤缺 `>`（msg 98305）文字不被吃掉",
    "<FONT COLOR=F88900（莊主終於回書房了……）\\n（夫人說過）</FONT>",
    [text("（莊主終於回書房了……）", "narration"), br, text("（夫人說過）", "narration")],
  ],
  [
    "巢狀回到外層顏色",
    "<FONT COLOR=F88900>（最怕<FONT COLOR=007000>獨孤嫵</FONT>那ㄚ頭）</FONT>",
    [text("（最怕", "narration"), text("獨孤嫵", "highlight"), text("那ㄚ頭）", "narration")],
  ],
  [
    "多餘 </FONT> 忽略、未關閉延續到結尾",
    "你是師兄</FONT>派來的<FONT COLOR=F88900>（嗯",
    [text("你是師兄派來的"), text("（嗯", "narration")],
  ],
])("%s", (_label, raw, tokens) => {
  expect(tokenizeGameText(raw)).toEqual(tokens);
});

it("罕見色碼歸到最近語意；無法解析者為 emphasis", () => {
  const tones = ["0070000", "007003", "008000", "F88903", "0000F8", "FFF"].map(toneOfColor);
  expect(tones).toEqual(["highlight", "highlight", "highlight", "narration", "info", "emphasis"]);
});

it("全形空白串當換行，頭尾與連續換行收斂", () => {
  expect(gameTextPlain("　　　好。　　　　\\n是！　　")).toBe("好。\n是！");
});

it("依看得到的字數截斷，不切壞標記", () => {
  const tokens = tokenizeGameText("ab<FONT COLOR=007000>cdef</FONT>gh");
  expect(truncateGameTokens(tokens, 4)).toEqual([text("ab"), text("cd…", "highlight")]);
  expect(truncateGameTokens(tokens, 99)).toEqual(tokens);
});
