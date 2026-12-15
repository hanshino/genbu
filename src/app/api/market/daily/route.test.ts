// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as daily from "@/lib/queries/market-daily";
import { POST } from "./route";

const body = { server: "fish", day: 20_000, items: [] };

function request(payload: string, authorization = "Bearer test-token") {
  return new Request("http://localhost/api/market/daily", {
    method: "POST",
    headers: { Authorization: authorization },
    body: payload,
  });
}

beforeEach(() => {
  vi.stubEnv("GENBU_INGEST_TOKEN", "test-token");
  vi.spyOn(daily, "importDaily").mockReturnValue({ day: 20_000, inserted: 0, skipped: false });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("POST /api/market/daily", () => {
  it("憑證不符回 401，不存取 DB", async () => {
    expect((await POST(request(JSON.stringify(body), "Bearer bad"))).status).toBe(401);
    expect(daily.importDaily).not.toHaveBeenCalled();
  });

  it.each(["{", JSON.stringify({ ...body, day: "x" })])("格式錯誤回 400：%s", async (payload) => {
    expect((await POST(request(payload))).status).toBe(400);
    expect(daily.importDaily).not.toHaveBeenCalled();
  });

  it("正常匯入回 200", async () => {
    const response = await POST(request(JSON.stringify(body)));
    expect(response.status).toBe(200);
    expect(daily.importDaily).toHaveBeenCalledWith(body);
  });
});
