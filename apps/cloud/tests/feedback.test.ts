import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { feedbackServer } from "../app/feedback.ts";
import { diagnostics, record } from "../../workbench/server/infrastructure/desktop/diagnostics.ts";
test("反馈仅凭登录提交，不接收原稿、密钥和未知字段", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "feedback-"));
  const start = async (s: Server) => {
    s.listen(0, "127.0.0.1");
    await once(s, "listening");
    return "http://127.0.0.1:" + (s.address() as any).port;
  };
  const auth = createServer((req, res) =>
    res
      .writeHead(req.headers.authorization === "Bearer test" ? 200 : 401)
      .end('{"id":"test"}'),
  );
  const service = feedbackServer(root, await start(auth));
  const url = (await start(service)) + "/api/feedback";
  t.after(() => {
    service.close();
    auth.close();
    rmSync(root, { recursive: true, force: true });
  });
  record(root, { event: "task", model: "sk-private" });
  record(root, { event: "rate-limit" });
  const report = diagnostics(root);
  assert.equal(report.events.length, 2);
  assert(!JSON.stringify(report).includes("private"));
  const send = (data: unknown, authorization = "Bearer test") =>
    fetch(url, {
      method: "POST",
      headers: { authorization },
      body: JSON.stringify(data),
    });
  assert.equal((await send(report, "Bearer other")).status, 401);
  assert.equal((await send({ ...report, script: "private" })).status, 400);
  assert.equal(
    (
      await send({
        ...report,
        events: [{ ...report.events[0], prompt: "private" }],
      })
    ).status,
    400,
  );
  const r = await send(report);
  assert.equal(r.status, 201);
  assert.match((await r.json()).id, /^[a-f0-9-]{36}$/);
});
