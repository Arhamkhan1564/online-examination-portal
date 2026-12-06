const id = () => crypto.randomUUID();
const hex = (bytes) =>
  Array.from(new Uint8Array(bytes), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
const digest = async (s) =>
  hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
export async function password(value, salt = id()) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(value),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  return (
    salt +
    "." +
    hex(
      await crypto.subtle.deriveBits(
        {
          name: "PBKDF2",
          hash: "SHA-256",
          salt: new TextEncoder().encode(salt),
          iterations: 100000,
        },
        key,
        256,
      ),
    )
  );
}
const error = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const requireValue = (value, message) => value || error(400, message);
const str = (value, max = 200) =>
  typeof value === "string" && value.trim() && value.length <= max
    ? value.trim()
    : error(400, "Check the required fields and their lengths.");
const secret = (value) =>
  typeof value === "string" && value.length > 0 && value.length <= 256
    ? value
    : error(400, "Invalid password length.");
const roles = ["student", "teacher", "admin"];
const samples = [
  {
    title: "Operating Systems",
    paper: "Processes & threads",
    code: "CS-301",
    qs: [
      {
        text: "Which structure stores the state of a process?",
        type: "choice",
        choices: ["Page table", "Process control block", "File descriptor"],
        key: "1",
        points: 5,
      },
      {
        text: "Explain one benefit of threads in a web server.",
        type: "written",
        points: 5,
      },
    ],
  },
  {
    title: "Computer Networks",
    paper: "Network fundamentals",
    code: "CS-214",
    qs: [
      {
        text: "Which protocol resolves domain names?",
        type: "choice",
        choices: ["DNS", "TCP", "SMTP"],
        key: "0",
        points: 10,
      },
    ],
  },
  {
    title: "Database Systems",
    paper: "Relational databases",
    code: "CS-220",
    qs: [
      {
        text: "A primary key uniquely identifies a row.",
        type: "boolean",
        choices: ["True", "False"],
        key: "0",
        points: 10,
      },
    ],
  },
];
function validateQuestions(qs) {
  requireValue(
    Array.isArray(qs) && qs.length > 0 && qs.length <= 100,
    "Add between 1 and 100 questions.",
  );
  return qs.map((q) => {
    const item = {
      text: str(q.text, 3000),
      points: Number(q.points),
      type: q.type,
    };
    requireValue(
      Number.isInteger(item.points) &&
        item.points > 0 &&
        item.points <= 100 &&
        ["choice", "boolean", "written"].includes(q.type),
      "Check the question type and marks.",
    );
    if (q.type !== "written") {
      const c = q.type === "boolean" ? ["True", "False"] : q.choices;
      requireValue(
        Array.isArray(c) && c.length >= 2 && c.length <= 8,
        "Use 2–8 answer choices.",
      );
      item.choices = c.map((x) => str(x, 500));
      item.key = String(q.key);
      requireValue(
        Object.keys(item.choices).includes(item.key),
        "Select a valid correct option.",
      );
    }
    return item;
  });
}
export async function api(request, env) {
  const url = new URL(request.url),
    path = url.pathname.slice(5),
    db = env.DB,
    now = Date.now();
  const stmt = (s, ...args) => db.prepare(s).bind(...args);
  const one = (s, ...args) => stmt(s, ...args).first();
  const all = async (s, ...args) => (await stmt(s, ...args).all()).results;
  const run = (s, ...args) => stmt(s, ...args).run();
  const json = (v, headers = {}) =>
    Response.json(v, { headers: { "Cache-Control": "no-store", ...headers } });
  const cookies = Object.fromEntries(
    (request.headers.get("Cookie") || "").split(/; */).map((s) => s.split("=")),
  );
  const cookie = (k, v, age) =>
    k +
    "=" +
    v +
    "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
    age +
    (url.protocol === "https:" ? "; Secure" : "");
  const session = async (person) => {
    const token = id() + id();
    await run(
      "INSERT INTO sessions VALUES(?,?,?)",
      await digest(token),
      person,
      now + 28800000,
    );
    return cookie("exam_session", token, 28800);
  };
  const log = (actor, event, subject) =>
    stmt(
      "INSERT INTO audit(actor,event,subject,at) VALUES(?,?,?,?)",
      actor,
      event,
      subject,
      now,
    );
  try {
    if (
      request.method === "POST" &&
      request.headers.get("Origin") !== url.origin
    )
      error(403, "Invalid request origin.");
    const post = request.method === "POST";
    const b = post ? await request.json() : {};
    const configured = !!(
      env.ENTRA_TENANT &&
      env.ENTRA_CLIENT_ID &&
      env.ENTRA_SECRET
    );
    if (!post && path === "config")
      return json({ sso: configured, demo: env.DISABLE_DEMO !== "1" });
    if (!post && path === "university") {
      if (!configured)
        error(503, "University sign-in needs the campus IT connection.");
      const state = id(),
        verifier = id() + id();
      await run("INSERT INTO sso VALUES(?,?,?)", state, verifier, now + 300000);
      const challenge = btoa(
        String.fromCharCode(
          ...new Uint8Array(
            await crypto.subtle.digest(
              "SHA-256",
              new TextEncoder().encode(verifier),
            ),
          ),
        ),
      )
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "");
      const auth = new URL(
        "https://login.microsoftonline.com/" +
          encodeURIComponent(env.ENTRA_TENANT) +
          "/oauth2/v2.0/authorize",
      );
      auth.search = new URLSearchParams({
        client_id: env.ENTRA_CLIENT_ID,
        response_type: "code",
        redirect_uri: url.origin + "/api/callback",
        scope: "https://graph.microsoft.com/User.Read",
        state,
        code_challenge: challenge,
        code_challenge_method: "S256",
      });
      return new Response(null, {
        status: 302,
        headers: {
          Location: auth,
          "Set-Cookie": cookie("exam_state", state, 300),
        },
      });
    }
    if (!post && path === "callback") {
      const state = url.searchParams.get("state");
      if (!configured || !state || state !== cookies.exam_state)
        error(403, "University sign-in expired.");
      const row = await one(
        "DELETE FROM sso WHERE state=? AND expires>? RETURNING verifier",
        state,
        now,
      );
      if (!row) error(403, "University sign-in expired.");
      const token = await fetch(
        "https://login.microsoftonline.com/" +
          encodeURIComponent(env.ENTRA_TENANT) +
          "/oauth2/v2.0/token",
        {
          method: "POST",
          body: new URLSearchParams({
            client_id: env.ENTRA_CLIENT_ID,
            client_secret: env.ENTRA_SECRET,
            code: url.searchParams.get("code") || "",
            redirect_uri: url.origin + "/api/callback",
            grant_type: "authorization_code",
            code_verifier: row.verifier,
          }),
        },
      );
      if (!token.ok) error(403, "University sign-in failed.");
      const profile = await fetch(
        "https://graph.microsoft.com/v1.0/me?$select=id",
        {
          headers: {
            Authorization: "Bearer " + (await token.json()).access_token,
          },
        },
      );
      if (!profile.ok) error(403, "University profile unavailable.");
      const person = await one(
        "SELECT id FROM people WHERE campus='main' AND university_id=?",
        str((await profile.json()).id),
      );
      if (!person)
        error(
          403,
          "Contact your exam administrator to link your university account.",
        );
      return new Response(null, {
        status: 302,
        headers: { Location: "/", "Set-Cookie": await session(person.id) },
      });
    }
    if (post && path === "login") {
      const p = await one(
        "SELECT * FROM people WHERE campus='main' AND email=?",
        str(b.email).toLowerCase(),
      );
      const hash = await password(
        secret(b.password),
        p?.hash?.split(".")[0] || "absent",
      );
      if (hash !== p?.hash) error(401, "Email or password is incorrect.");
      return json({}, { "Set-Cookie": await session(p.id) });
    }
    const user = cookies.exam_session
      ? await one(
          "SELECT p.* FROM people p JOIN sessions s ON s.person=p.id WHERE s.token=? AND expires>?",
          await digest(cookies.exam_session),
          now,
        )
      : null;
    if (post && path === "demo" && env.DISABLE_DEMO !== "1") {
      const role = roles.includes(b.role) ? b.role : "student";
      let campus = user?.campus;
      if (!campus || campus === "main") {
        campus = id();
        const batch = roles.map((r, i) =>
          stmt(
            "INSERT INTO people(id,campus,name,email,role) VALUES(?,?,?,?,?)",
            campus + r,
            campus,
            ["Arham Khan", "Sara Ahmed", "Campus Admin"][i],
            r + "@example.test",
            r,
          ),
        );
        samples.forEach((s, i) => {
          const section = id(),
            exam = id(),
            start =
              now + (i === 0 ? -1800000 : i === 1 ? 86400000 : -172800000),
            end = start + 7200000;
          batch.push(
            stmt(
              "INSERT INTO sections VALUES(?,?,?,?)",
              section,
              campus,
              s.code + " · " + s.title,
              campus + "teacher",
            ),
            stmt("INSERT INTO roster VALUES(?,?)", section, campus + "student"),
            stmt(
              "INSERT INTO exams VALUES(?,?,?,?,?,?,?,?)",
              exam,
              section,
              s.paper,
              start,
              end,
              "Answer every question. Review your responses before submitting.",
              JSON.stringify(s.qs),
              i === 2 ? 1 : 0,
            ),
          );
          if (i === 2)
            batch.push(
              stmt(
                "INSERT INTO attempts(exam,student,submitted,marks) VALUES(?,?,?,?)",
                exam,
                campus + "student",
                end,
                10,
              ),
            );
        });
        await db.batch(batch);
      }
      return json({}, { "Set-Cookie": await session(campus + role) });
    }
    if (!user) error(401, "Sign in to continue.");
    const { role, campus } = user;
    const allow = (r) => {
      if (role !== r) error(403, "Permission denied.");
    };
    if (post && path === "logout") {
      await run(
        "DELETE FROM sessions WHERE token=?",
        await digest(cookies.exam_session),
      );
      return json({}, { "Set-Cookie": cookie("exam_session", "", 0) });
    }
    const sections =
      role === "student"
        ? await all(
            "SELECT s.* FROM sections s JOIN roster r ON r.section=s.id WHERE r.student=?",
            user.id,
          )
        : await all(
            "SELECT * FROM sections WHERE campus=? AND (teacher=? OR ?=1)",
            campus,
            user.id,
            Number(role === "admin"),
          );
    if (!post && path === "home") {
      if (role === "student")
        await run(
          "UPDATE attempts SET submitted=(SELECT end FROM exams WHERE id=attempts.exam) WHERE student=? AND submitted IS NULL AND exam IN (SELECT id FROM exams WHERE end<=?)",
          user.id,
          now,
        );
      const exams = await all(
        `SELECT e.id,e.title,e.start,e.end,e.published,s.title course,e.section,a.submitted,a.exam attempted,CASE WHEN e.published=1 THEN a.marks END marks,(SELECT SUM(json_extract(value,'$.points')) FROM json_each(e.questions)) total FROM exams e JOIN sections s ON e.section=s.id LEFT JOIN attempts a ON a.exam=e.id AND a.student=? WHERE s.campus=? AND (?='admin' OR s.teacher=? OR EXISTS(SELECT 1 FROM roster WHERE section=s.id AND student=?)) ORDER BY e.start`,
        user.id,
        campus,
        role,
        user.id,
        user.id,
      );
      return json({
        name: user.name,
        role,
        demo: campus !== "main",
        sections,
        exams,
        now,
        people:
          role === "admin"
            ? await all(
                "SELECT id,name,email,role FROM people WHERE campus=? ORDER BY name",
                campus,
              )
            : [],
      });
    }
    if (post && path === "person") {
      allow("admin");
      const email = str(b.email).toLowerCase(),
        pw = b.password || "";
      requireValue(
        roles.includes(b.role) &&
          email.includes("@") &&
          (pw.length >= 12 || b.university_id) &&
          (!pw || pw.length >= 12),
        "Use a valid email and a 12-character password or university object ID.",
      );
      await run(
        "INSERT INTO people VALUES(?,?,?,?,?,?,?)",
        id(),
        campus,
        str(b.name),
        email,
        b.role,
        pw ? await password(secret(pw)) : null,
        b.university_id ? str(b.university_id) : null,
      );
      return json({});
    }
    if (post && path === "section") {
      allow("admin");
      requireValue(
        await one(
          "SELECT id FROM people WHERE campus=? AND role='teacher' AND id=?",
          campus,
          b.teacher,
        ),
        "Select a teacher.",
      );
      await run(
        "INSERT INTO sections VALUES(?,?,?,?)",
        id(),
        campus,
        str(b.title),
        b.teacher,
      );
      return json({});
    }
    if (post && path === "enroll") {
      allow("admin");
      requireValue(
        sections.some((s) => s.id === b.section) &&
          (await one(
            "SELECT id FROM people WHERE campus=? AND role='student' AND id=?",
            campus,
            b.student,
          )),
        "Select a student and section.",
      );
      await run(
        "INSERT OR IGNORE INTO roster VALUES(?,?)",
        b.section,
        b.student,
      );
      return json({});
    }
    if (post && path === "schedule") {
      allow("teacher");
      requireValue(
        sections.some((s) => s.id === b.section) &&
          Number.isSafeInteger(b.start) &&
          Number.isSafeInteger(b.end) &&
          b.end > b.start &&
          b.end > now,
        "Choose your section and valid opening and closing times.",
      );
      const exam = id();
      await db.batch([
        stmt(
          "INSERT INTO exams(id,section,title,start,end,instructions,questions) VALUES(?,?,?,?,?,?,?)",
          exam,
          b.section,
          str(b.title),
          b.start,
          b.end,
          str(b.instructions, 3000),
          JSON.stringify(validateQuestions(b.questions)),
        ),
        log(user.id, "scheduled", exam),
      ]);
      return json({});
    }
    const exam = await one(
      "SELECT * FROM exams WHERE id=?",
      post ? b.exam || "" : url.searchParams.get("exam") || "",
    );
    if (!exam || !sections.some((s) => s.id === exam.section))
      error(404, "Exam unavailable.");
    const qs = JSON.parse(exam.questions),
      total = qs.reduce((n, q) => n + q.points, 0);
    const score = (answers) =>
      qs.reduce(
        (n, q, i) =>
          n + (q.type !== "written" && answers[i] === q.key ? q.points : 0),
        0,
      );
    // Hosted runtime uses the sequential reference; local runtime injects OpenMP.
    const batchScore = (rows) => env.GRADE_BATCH
      ? env.GRADE_BATCH(qs, rows) : Promise.resolve(rows.map(score));
    if (role === "student") {
      if (!post || !["open", "save", "submit"].includes(path))
        error(403, "Permission denied.");
      if (now < exam.start || now >= exam.end)
        error(409, "The exam window is closed.");
      if (path === "open")
        await run(
          "INSERT OR IGNORE INTO attempts(exam,student) SELECT ?,? WHERE unixepoch('subsec')*1000 < ?",
          exam.id,
          user.id,
          exam.end,
        );
      const a = await one(
        "SELECT * FROM attempts WHERE exam=? AND student=?",
        exam.id,
        user.id,
      );
      if (!a) error(409, "Start the exam first.");
      if (a.submitted) {
        if (path === "submit") return json({ submitted: a.submitted });
        error(409, "This attempt has been submitted.");
      }
      if (path === "open")
        return json({
          title: exam.title,
          instructions: exam.instructions,
          end: exam.end,
          now,
          questions: qs.map(({ key, ...rest }) => rest),
          answers: JSON.parse(a.answers),
          revision: a.revision,
        });
      const answers = b.answers;
      requireValue(
        answers && typeof answers === "object" && !Array.isArray(answers),
        "Invalid answers.",
      );
      for (const [i, v] of Object.entries(answers)) {
        const q = qs[i];
        requireValue(
          /^\d+$/.test(i) &&
            q &&
            typeof v === "string" &&
            v.length <= 6000 &&
            (q.type === "written" || Object.keys(q.choices).includes(v)),
          "Invalid answer.",
        );
      }
      const finished = path === "submit",
        submitted = finished ? now : null;
      const updated = await one(
        "UPDATE attempts SET answers=?,revision=revision+1,submitted=?,marks=? WHERE exam=? AND student=? AND revision=? AND submitted IS NULL AND unixepoch('subsec')*1000 < ? RETURNING revision",
        JSON.stringify(answers),
        submitted,
        finished && !qs.some((q) => q.type === "written")
          ? score(answers)
          : null,
        exam.id,
        user.id,
        b.revision,
        exam.end,
      );
      if (!updated)
        error(
          409,
          "Time expired or another tab changed this attempt. Reopen to load the saved copy.",
        );
      return json({ revision: updated.revision, submitted });
    }
    allow("teacher");
    if (path === "bank" && !post) return json(qs);
    if (now >= exam.end)
      await run(
        "UPDATE attempts SET submitted=? WHERE exam=? AND submitted IS NULL",
        exam.end,
        exam.id,
      );
    if (path === "submissions" && !post) {
      const rows = await all(
        "SELECT a.*,p.name,p.email FROM attempts a JOIN people p ON p.id=a.student WHERE a.exam=? AND a.submitted IS NOT NULL ORDER BY p.name",
        exam.id,
      );
      const answers = rows.map(r => JSON.parse(r.answers));
      const scores = await batchScore(answers);
      return json({
        questions: qs,
        rows: rows.map((r, i) => ({
          ...r,
          answers: answers[i],
          objective: scores[i],
        })),
        total,
        published: exam.published,
      });
    }
    if (post && path === "grade") {
      const a = await one(
        "SELECT * FROM attempts WHERE exam=? AND student=? AND submitted IS NOT NULL",
        exam.id,
        b.student,
      );
      requireValue(a, "Submission unavailable.");
      const written = qs.filter((q) => q.type === "written"),
        grades = b.grades;
      requireValue(
        Array.isArray(grades) &&
          grades.length === written.length &&
          grades.every(
            (v, i) => Number.isFinite(v) && v >= 0 && v <= written[i].points,
          ),
        "Check each written mark.",
      );
      const mark =
        score(JSON.parse(a.answers)) + grades.reduce((n, x) => n + x, 0);
      const result = await run(
        "UPDATE attempts SET marks=? WHERE exam=? AND student=? AND (SELECT published FROM exams WHERE id=?)=0",
        mark,
        exam.id,
        b.student,
        exam.id,
      );
      if (!result.meta.changes) error(409, "Published marks are locked.");
      await db.batch([log(user.id, "graded", exam.id + "/" + b.student)]);
      return json({});
    }
    if (post && path === "publish") {
      requireValue(now >= exam.end, "Publish after the exam closes.");
      if (!qs.some((q) => q.type === "written")) {
        const rows = await all(
          "SELECT student,answers FROM attempts WHERE exam=? AND marks IS NULL",
          exam.id,
        );
        if (rows.length) {
          const scores = await batchScore(rows.map(r => JSON.parse(r.answers)));
          // Only the server writes to the database; workers never mutate attempts.
          await db.batch(
            rows.map((r, i) =>
              stmt(
                "UPDATE attempts SET marks=? WHERE exam=? AND student=? AND marks IS NULL",
                scores[i],
                exam.id,
                r.student,
              ),
            ),
          );
        }
      }
      const result = await run(
        "UPDATE exams SET published=1 WHERE id=? AND NOT EXISTS(SELECT 1 FROM attempts WHERE exam=? AND marks IS NULL)",
        exam.id,
        exam.id,
      );
      requireValue(
        result.meta.changes,
        "Grade the remaining written submissions first.",
      );
      await db.batch([log(user.id, "published", exam.id)]);
      return json({});
    }
    error(404, "Page unavailable.");
  } catch (e) {
    const duplicate = String(e).includes("UNIQUE constraint");
    return Response.json(
      {
        error: e.status
          ? e.message
          : duplicate
            ? "That record already exists."
            : "Request could not be completed.",
      },
      {
        status: e.status || (duplicate ? 409 : 500),
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
