import assert from "node:assert/strict";
import { once } from "node:events";
import { database, server } from "./local.mjs";
import { password } from "./api.mjs";
const { db, sqlite } = database(":memory:"),
  srv = server({ DB: db });
srv.listen(0, "127.0.0.1");
await once(srv, "listening");
const port = srv.address().port,
  url = "http://127.0.0.1:" + port,
  origin = "http://localhost:" + port;
async function call(path, cookie = "", body) {
  const r = await fetch(url + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Origin: origin,
      Cookie: cookie,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return {
    status: r.status,
    body: await r.json(),
    cookie: r.headers.get("set-cookie")?.split(";")[0],
  };
}
const put = (s, ...a) => sqlite.prepare(s).run(...a),
  q = (s, ...a) => sqlite.prepare(s).get(...a);
try {
  const admin = await call("demo", "", { role: "admin" });
  assert.equal(admin.status, 200);
  const teacher = (await call("demo", admin.cookie, { role: "teacher" }))
      .cookie,
    student = (await call("demo", admin.cookie, { role: "student" })).cookie;
  const h = (await call("home", student)).body,
    e = h.exams.find((e) => e.start < Date.now() && e.end > Date.now());
  const foreign = (await call("demo", "", { role: "student" })).cookie;
  assert.equal((await call("open", foreign, { exam: e.id })).status, 404);
  assert.equal((await call("bank?exam=" + e.id, student)).status, 403);
  const started = (await call("open", student, { exam: e.id })).body;
  assert.equal(started.end, e.end);
  assert(!("key" in started.questions[0]));
  const answers = { 0: "1", 1: "Threads share memory." };
  assert.equal(
    (await call("save", student, { exam: e.id, revision: 0, answers })).status,
    200,
  );
  assert.equal(
    (await call("save", student, { exam: e.id, revision: 0, answers: {} }))
      .status,
    409,
  );
  assert.deepEqual(
    (await call("open", student, { exam: e.id })).body.answers,
    answers,
  );
  assert.equal(
    (await call("submit", student, { exam: e.id, revision: 1, answers }))
      .status,
    200,
  );
  assert.equal((await call("publish", teacher, { exam: e.id })).status, 400);
  put("UPDATE exams SET end=? WHERE id=?", Date.now() - 10, e.id);
  assert.equal(
    (await call("save", student, { exam: e.id, revision: 2, answers: {} }))
      .status,
    409,
  );
  const sub = (await call("submissions?exam=" + e.id, teacher)).body.rows[0];
  assert.equal(sub.objective, 5);
  assert.equal(
    (
      await call("grade", teacher, {
        exam: e.id,
        student: sub.student,
        grades: [4],
      })
    ).status,
    200,
  );
  assert.equal(
    (await call("home", student)).body.exams.find((x) => x.id === e.id).marks,
    null,
  );
  assert.equal((await call("publish", teacher, { exam: e.id })).status, 200);
  const result = (await call("home", student)).body.exams.find(
    (x) => x.id === e.id,
  );
  assert.equal(result.marks, 9);
  assert(!("answers" in result));
  const hash = await password("test-only-password");
  put(
    "INSERT INTO people VALUES(?,?,?,?,?,?,?)",
    "admin",
    "main",
    "Test",
    "admin@test.local",
    "admin",
    hash,
    null,
  );
  assert.equal(
    (
      await call("login", "", {
        email: "admin@test.local",
        password: "incorrect",
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await call("login", "", {
        email: "admin@test.local",
        password: "test-only-password",
      })
    ).status,
    200,
  );
  const user = q("SELECT campus FROM people WHERE id=?", sub.student),
    section = e.section,
    campus = user.campus;
  put(
    "UPDATE exams SET end=?,published=0 WHERE id=?",
    Date.now() + 60000,
    e.id,
  );
  const cookies = [];
  for (let i = 0; i < 200; i++) {
    const id = "load" + i,
      token = crypto.randomUUID(),
      hex = Buffer.from(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
      ).toString("hex");
    put(
      "INSERT INTO people VALUES(?,?,?,?,?,?,?)",
      id,
      campus,
      id,
      id + "@test",
      "student",
      null,
      null,
    );
    put("INSERT INTO sessions VALUES(?,?,?)", hex, id, Date.now() + 60000);
    put("INSERT INTO roster VALUES(?,?)", section, id);
    cookies.push("exam_session=" + token);
  }
  for (const [path, build] of [
    ["open", () => ({ exam: e.id })],
    ["save", () => ({ exam: e.id, revision: 0, answers })],
    ["submit", () => ({ exam: e.id, revision: 1, answers })],
  ]) {
    const start = Date.now(),
      out = await Promise.all(cookies.map((c) => call(path, c, build())));
    assert(out.every((r) => r.status === 200));
    console.log(
      path +
        ": 200/200 concurrent HTTP requests passed in " +
        (Date.now() - start) +
        " ms",
    );
  }
  assert.equal(
    q(
      "SELECT count(*) n FROM attempts WHERE exam=? AND student LIKE 'load%' AND submitted IS NOT NULL",
      e.id,
    ).n,
    200,
  );
  console.log(
    "Verified isolation, deadline, autosave recovery, revision conflicts, grading, marks visibility, password login and 200 distinct student submissions.",
  );
} finally {
  srv.closeAllConnections();
  srv.close();
  sqlite.close();
}
