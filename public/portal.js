"use strict";
(() => {
  const root = document.querySelector("#root"),
    esc = (v) =>
      String(v ?? "").replace(
        /[&<>"']/g,
        (c) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          })[c],
      );
  const fmt = (t) =>
      new Date(t).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }),
    day = (t) =>
      new Date(t).toLocaleDateString(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
      });
  const mark =
      '<span class="mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m3 7 9-4 9 4-9 4-9-4Zm3 4v5l6 3 6-3v-5M21 8v7"/></svg></span>',
    brand = '<span class="brand">' + mark + "ExamDesk</span>";
  const btn = (name, act, cl = "", value = "") =>
    '<button type="button" class="' +
    cl +
    '" data-act="' +
    act +
    '" data-id="' +
    esc(value) +
    '">' +
    esc(name) +
    "</button>";
  const option = (v, t) =>
    '<option value="' + esc(v) + '">' + esc(t) + "</option>";
  const field = (label, name, type = "text", extra = "") =>
    "<label>" +
    label +
    '<input required name="' +
    name +
    '" type="' +
    type +
    '" ' +
    extra +
    "></label>";
  const select = (label, name, options) =>
    "<label>" +
    label +
    '<select required name="' +
    name +
    '">' +
    options +
    "</select></label>";
  const form = (id, title, body, action) =>
    '<form id="' +
    id +
    '" class="card"><h3>' +
    title +
    "</h3>" +
    body +
    "<button>" +
    action +
    "</button></form>";
  let cfg,
    H,
    tab = "Overview",
    active = null,
    timer,
    offset = 0,
    bank = [],
    draftQuestions = [],
    pending = Promise.resolve(),
    delay,
    version = 0,
    saved = 0,
    finishing = false;
  const now = () => Date.now() + offset;
  async function api(path, body) {
    const r = await fetch(
      "/api/" + path,
      body === undefined
        ? { cache: "no-store" }
        : {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          },
    );
    const data = await r.json();
    if (!r.ok)
      throw Object.assign(Error(data.error || "Request failed."), {
        status: r.status,
      });
    return data;
  }
  function status(e) {
    const d = document.querySelector("dialog[open]") || root;
    let p = d.querySelector("[role=alert]");
    if (!p) {
      p = document.createElement("p");
      p.setAttribute("role", "alert");
      p.className = "err";
      d.prepend(p);
    }
    p.textContent = e.message || String(e);
    p.scrollIntoView({ block: "nearest" });
  }
  function modal(title, body) {
    document.querySelector("dialog")?.remove();
    const d = document.createElement("dialog");
    d.innerHTML =
      '<div class="between"><h2>' +
      esc(title) +
      "</h2>" +
      btn("Close", "close", "textbtn") +
      "</div>" +
      body +
      '<p role="alert" class="err"></p>';
    document.body.append(d);
    d.showModal();
    return d;
  }
  function login() {
    root.innerHTML =
      '<div class="auth"><section class="cover">' +
      brand +
      '<div><div class="eyebrow">University examination portal</div><h1>Your exam<br> <em>workspace.</em></h1><p>Access your examination schedule, submit your answers, and review published marks.</p></div><div class="coverfoot">Academic Services &nbsp; / &nbsp; Examinations</div><div class="arch"></div></section><section class="login"><div class="loginbox"><div class="eyebrow">Account access</div><h2>Welcome back</h2><p>Sign in to your examination portal.</p>' +
      btn("Sign in with university account", "sso", "outline") +
      '<div class="or">or use your portal account</div><form id="login">' +
      field(
        "Email address",
        "email",
        "email",
        'autocomplete="username" placeholder="name@university.edu"',
      ) +
      field(
        "Password",
        "password",
        "password",
        'autocomplete="current-password" placeholder="Enter your password"',
      ) +
      '<button class="wide">Sign in</button><p role="alert" class="err"></p></form>' +
      (cfg.demo
        ? '<div class="demo"><strong>Explore the demo</strong><p class="detail">Choose a role to try a sample exam workspace.</p><div class="tools">' +
          ["student", "teacher", "admin"]
            .map((r) =>
              btn(r[0].toUpperCase() + r.slice(1), "demo", "secondary", r),
            )
            .join("") +
          "</div></div>"
        : "") +
      "</div></section></div>";
  }
  async function home() {
    clearInterval(timer);
    active = null;
    finishing = false;
    H = await api("home");
    offset = H.now - Date.now();
    dashboard();
  }
  const state = (e) =>
    e.submitted
      ? "Submitted"
      : now() >= e.end
        ? e.attempted
          ? "Submitted"
          : "Closed"
        : now() < e.start
          ? "Upcoming"
          : "Open";
  function dashboard() {
    const student = H.role === "student",
      teacher = H.role === "teacher",
      tabs = student
        ? ["Overview", "Exams", "Results"]
        : teacher
          ? ["Overview", "Schedule", "Marking"]
          : ["Overview", "Administration"];
    if (!tabs.includes(tab)) tab = "Overview";
    const open = H.exams.filter((e) => state(e) === "Open"),
      up = H.exams.filter((e) => state(e) === "Upcoming"),
      results = H.exams.filter((e) => e.marks != null);
    const date = day(now());
    const items = (exams, mode = "") =>
      exams
        .map(
          (e) =>
            '<div class="item"><div class="row"><div class="calendar"><small>' +
            new Date(e.start).toLocaleDateString(undefined, {
              month: "short",
            }) +
            "</small><b>" +
            new Date(e.start).getDate() +
            "</b></div><div><strong>" +
            esc(e.title) +
            '</strong><span class="detail">' +
            esc(e.course) +
            "<br>" +
            fmt(e.start) +
            " – " +
            fmt(e.end) +
            '</span></div></div><div class="tools">' +
            (mode === "result"
              ? "<strong>" + e.marks + " / " + e.total + "</strong>"
              : teacher
                ? btn("Review", "review", "secondary", e.id)
                : student && state(e) === "Open"
                  ? btn(
                      e.attempted ? "Resume exam" : "View exam",
                      "open",
                      "",
                      e.id,
                    )
                  : '<span class="pill">' + state(e) + "</span>") +
            "</div></div>",
        )
        .join("") || '<p class="muted">No examinations to show.</p>';
    const list = (name, html) =>
      '<section class="panel"><h2>' + name + "</h2>" + html + "</section>";
    let content = "";
    if (tab === "Overview") {
      const e = open[0] || up[0];
      const headline = e ? e.title : "Your examination schedule";
      content =
        '<section class="hero"><span class="tag">' +
        (e
          ? state(e) === "Open"
            ? "Open examination"
            : "Next examination"
          : "Examinations") +
        "</span><h2>" +
        esc(headline) +
        "</h2><p>" +
        esc(
          e
            ? e.course + " · Closes " + fmt(e.end)
            : "Scheduled exams will appear here.",
        ) +
        "</p>" +
        (e && student && state(e) === "Open"
          ? btn(
              e.attempted ? "Resume examination" : "View examination",
              "open",
              "",
              e.id,
            )
          : teacher
            ? btn("Schedule examination", "tab", "", "Schedule")
            : "") +
        '<div class="arch"></div></section><div class="stats">' +
        [
          [open.length, "Open exams"],
          [up.length, "Upcoming exams"],
          [
            student ? results.length : H.sections.length,
            student ? "Published results" : "Sections",
          ],
        ]
          .map(
            ([n, t]) =>
              '<div class="stat"><b>' + n + "</b><span>" + t + "</span></div>",
          )
          .join("") +
        "</div>" +
        list(
          "Examination schedule",
          items([...H.exams].sort((a, b) => b.end - a.end)),
        );
    } else if (tab === "Exams" || tab === "Marking")
      content = list(
        tab === "Exams" ? "My examinations" : "Submission review",
        items(H.exams),
      );
    else if (tab === "Results")
      content = list("Published marks", items(results, "result"));
    else if (tab === "Administration") {
      const people = (r) =>
          H.people
            .filter((p) => p.role === r)
            .map((p) => option(p.id, p.name))
            .join(""),
        sects = H.sections.map((s) => option(s.id, s.title)).join("");
      content =
        '<div class="cols">' +
        form(
          "person",
          "Add account",
          field("Full name", "name") +
            field("Email address", "email", "email") +
            select(
              "Role",
              "role",
              ["student", "teacher", "admin"].map((x) => option(x, x)).join(""),
            ) +
            '<label>Portal password<input type="password" minlength="12" name="password" autocomplete="new-password"></label><label>University directory object ID<input name="university_id"></label><p class="detail">Provide either credential or both.</p>',
          "Create account",
        ) +
        form(
          "section",
          "Create section",
          field("Course, semester and section", "title") +
            select("Assigned teacher", "teacher", people("teacher")),
          "Create section",
        ) +
        form(
          "enroll",
          "Enroll student",
          select("Student", "student", people("student")) +
            select("Section", "section", sects),
          "Enroll student",
        ) +
        "</div>" +
        list(
          "Accounts",
          H.people
            .map(
              (p) =>
                '<div class="item"><strong>' +
                esc(p.name) +
                "</strong><span>" +
                esc(p.email) +
                " · " +
                esc(p.role) +
                "</span></div>",
            )
            .join(""),
        );
    } else if (tab === "Schedule") {
      content =
        '<form id="schedule" class="panel"><h2>Schedule examination</h2>' +
        field("Exam title", "title") +
        select(
          "Section",
          "section",
          H.sections.map((s) => option(s.id, s.title)).join(""),
        ) +
        '<div class="cols">' +
        field("Opens (local time)", "start", "datetime-local") +
        field("Closes for all students", "end", "datetime-local") +
        '</div><label>Instructions<textarea required name="instructions"></textarea></label><h3>Questions</h3><div id="questions"></div><div class="tools">' +
        btn("Add question", "question", "secondary") +
        btn("Reuse past questions", "bank", "secondary") +
        '</div><div class="actions"><button>Schedule exam</button></div></form>';
    }
    root.innerHTML =
      (H.demo
        ? '<div class="rolebar">Demo workspace <select id="switchRole" aria-label="Demo role">' +
          ["student", "teacher", "admin"]
            .map(
              (r) =>
                "<option " +
                (r === H.role ? "selected" : "") +
                ">" +
                r +
                "</option>",
            )
            .join("") +
          "</select></div>"
        : "") +
      '<header class="top">' +
      brand +
      '<nav class="nav">' +
      tabs.map((t) => btn(t, "tab", t === tab ? "active" : "", t)).join("") +
      '</nav><div class="profile"><span class="avatar">' +
      esc(H.name[0]) +
      "</span><small>" +
      esc(H.name) +
      "</small>" +
      btn("Sign out", "logout", "textbtn") +
      '</div></header><div class="wrap"><div class="pagehead"><div><div class="eyebrow">' +
      esc(H.role) +
      " workspace</div><h1>" +
      esc(tab === "Overview" ? "Examination overview" : tab) +
      '</h1></div><span class="detail">' +
      date +
      "</span></div>" +
      content +
      '<p class="err" role="alert"></p></div>';
    if (tab === "Schedule") drawQuestions();
  }
  function drawQuestions() {
    document.querySelector("#questions").innerHTML = draftQuestions
      .map(
        (q, i) =>
          '<div class="box between"><span><b>' +
          esc(q.text) +
          "</b><br>" +
          q.points +
          " marks · " +
          esc(q.type) +
          "</span>" +
          btn("Remove", "removeQ", "textbtn", i) +
          "</div>",
      )
      .join("");
  }
  function question() {
    modal(
      "Add question",
      '<form id="question">' +
        select(
          "Type",
          "type",
          option("choice", "Multiple choice") +
            option("boolean", "True / False") +
            option("written", "Written answer"),
        ) +
        '<label>Question<textarea required name="text"></textarea></label>' +
        field("Marks", "points", "number", 'min="1" max="100" value="5"') +
        '<div id="choicefields"></div><button>Add to exam</button></form>',
    );
    choiceFields();
  }
  function choiceFields() {
    const type = document.querySelector("#question [name=type]").value;
    document.querySelector("#choicefields").innerHTML =
      type === "written"
        ? ""
        : type === "boolean"
          ? select(
              "Correct answer",
              "key",
              option("0", "True") + option("1", "False"),
            )
          : '<label>Choices (one per line)<textarea required name="choices"></textarea></label>' +
            field(
              "Correct option number",
              "number",
              "number",
              'value="1" min="1" max="8"',
            );
  }
  async function start(id) {
    const data = await api("open", { exam: id });
    document.querySelector("dialog")?.close();
    active = { ...data, id, index: 0 };
    offset = data.now - Date.now();
    saved = version = 0;
    pending = Promise.resolve();
    finishing = false;
    drawExam();
    timer = setInterval(tick, 500);
    tick();
  }
  function drawExam() {
    const a = active,
      q = a.questions[a.index];
    root.innerHTML =
      '<header class="top">' +
      brand +
      '<strong class="timer" id="clock"></strong></header><div class="wrap"><div class="eyebrow">Examination in progress</div><div class="pagehead"><h1>' +
      esc(a.title) +
      "</h1></div><p>" +
      esc(a.instructions) +
      '</p><div class="panel"><div class="between"><strong>Question ' +
      (a.index + 1) +
      " of " +
      a.questions.length +
      '</strong><span class="pill">' +
      q.points +
      ' marks</span></div><p class="question">' +
      esc(q.text) +
      "</p>" +
      (q.type === "written"
        ? '<label>Your answer<textarea maxlength="6000" id="answer">' +
          esc(a.answers[a.index] || "") +
          "</textarea></label>"
        : q.choices
            .map(
              (x, j) =>
                '<label class="choice"><input type="radio" name="answer" value="' +
                j +
                '" ' +
                (a.answers[a.index] === String(j) ? "checked" : "") +
                ">" +
                esc(x) +
                "</label>",
            )
            .join("")) +
      '<div class="actions">' +
      (a.index ? btn("Previous", "prev", "secondary") : "") +
      (a.index < a.questions.length - 1
        ? btn("Next question", "next")
        : btn("Review and submit", "confirm")) +
      '</div></div><div class="between"><span id="save" role="status"></span><span class="detail">Closes ' +
      fmt(a.end) +
      '</span></div><p role="alert" class="err"></p></div>';
    saveLabel();
    tick();
  }
  function saveLabel(text) {
    const el = document.querySelector("#save");
    if (el)
      el.textContent =
        text || (saved === version ? "All changes saved" : "Saving answers…");
  }
  function tick() {
    if (!active) return;
    const s = Math.max(0, Math.ceil((active.end - now()) / 1000)),
      clock = document.querySelector("#clock");
    if (clock)
      clock.textContent =
        Math.floor(s / 3600) +
        "h " +
        Math.floor((s % 3600) / 60) +
        "m " +
        (s % 60) +
        "s";
    if (!s && !finishing) {
      finishing = true;
      clearTimeout(delay);
      document.querySelector("dialog")?.close();
      home()
        .then(() =>
          modal(
            "Examination closed",
            "<p>Your last server-saved answers were submitted at the common closing time.</p>",
          ),
        )
        .catch(status);
    }
  }
  function queueSave() {
    const a = active;
    pending = pending
      .catch(() => {})
      .then(async () => {
        if (!a || a !== active || saved === version || finishing) return;
        const v = version,
          r = await api("save", {
            exam: a.id,
            answers: a.answers,
            revision: a.revision,
          });
        a.revision = r.revision;
        saved = v;
        saveLabel();
      });
    pending.catch((e) => {
      saveLabel("Changes pending. Reconnect and retry.");
      status(e);
    });
    return pending;
  }
  async function review(id) {
    const r = await api("submissions?exam=" + encodeURIComponent(id)),
      e = H.exams.find((x) => x.id === id);
    const d = modal(
      e.title,
      "<p>" +
        r.rows.length +
        " submitted · " +
        e.total +
        " total marks</p>" +
        r.rows
          .map(
            (row) =>
              '<form class="box grading" data-student="' +
              esc(row.student) +
              '" data-exam="' +
              esc(id) +
              '"><strong>' +
              esc(row.name) +
              "</strong><p>Objective marks: " +
              row.objective +
              " · Recorded total: " +
              (row.marks ?? "Pending") +
              "</p>" +
              r.questions
                .map((q, i) =>
                  q.type === "written"
                    ? "<p>" +
                      esc(q.text) +
                      "</p><blockquote>" +
                      esc(row.answers[i] || "No answer") +
                      "</blockquote>" +
                      (r.published
                        ? ""
                        : field(
                            "Marks out of " + q.points,
                            "grade",
                            "number",
                            'min="0" max="' + q.points + '" step="any"',
                          ))
                    : "",
                )
                .join("") +
              (r.published ? "" : "<button>Save grade</button>") +
              "</form>",
          )
          .join("") +
        '<div class="tools">' +
        (r.published
          ? '<span class="pill">Published</span>'
          : btn("Publish marks", "publish", "", id)) +
        btn("Download marks CSV", "csv", "secondary") +
        "</div>",
    );
    d.dataset.exam = id;
    d._rows = r.rows;
  }
  document.addEventListener("change", async (e) => {
    try {
      if (e.target.id === "switchRole") {
        await api("demo", { role: e.target.value });
        tab = "Overview";
        await home();
      }
      if (e.target.matches("#question [name=type]")) choiceFields();
    } catch (ex) {
      status(ex);
    }
  });
  document.addEventListener("input", (e) => {
    if (active && (e.target.name === "answer" || e.target.id === "answer")) {
      active.answers[active.index] = e.target.value;
      version++;
      saveLabel();
      clearTimeout(delay);
      delay = setTimeout(queueSave, 220);
    }
  });
  window.addEventListener("online", () => {
    if (active) queueSave();
  });
  document.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const act = el.dataset.act,
      id = el.dataset.id;
    try {
      if (act === "sso") {
        if (cfg.sso) location.assign("/api/university");
        else
          modal(
            "University sign-in",
            "<p>The university identity provider has not been connected yet. Use your portal account or explore a demo workspace.</p>",
          );
      }
      if (act === "demo") {
        el.disabled = true;
        await api("demo", { role: id });
        tab = "Overview";
        await home();
      }
      if (act === "logout") {
        await api("logout", {});
        draftQuestions = [];
        bank = [];
        H = null;
        login();
      }
      if (act === "tab") {
        tab = id;
        dashboard();
      }
      if (act === "close") document.querySelector("dialog")?.close();
      if (act === "question") question();
      if (act === "removeQ") {
        draftQuestions.splice(+id, 1);
        drawQuestions();
      }
      if (act === "bank") {
        bank = (
          await Promise.all(
            H.exams.map((e) => api("bank?exam=" + encodeURIComponent(e.id))),
          )
        ).flat();
        modal(
          "Reuse a question",
          bank
            .map(
              (q, i) =>
                '<div class="item">' +
                esc(q.text) +
                btn("Add", "reuse", "secondary", i) +
                "</div>",
            )
            .join("") || "<p>No previous questions.</p>",
        );
      }
      if (act === "reuse") {
        draftQuestions.push(structuredClone(bank[id]));
        drawQuestions();
        document.querySelector("dialog").close();
      }
      if (act === "open") {
        const x = H.exams.find((e) => e.id === id);
        modal(
          x.title,
          "<p>" +
            esc(x.course) +
            "</p><p><strong>Common deadline</strong><br>" +
            fmt(x.end) +
            "</p><p>You have " +
            Math.max(0, Math.ceil((x.end - now()) / 60000)) +
            " minutes remaining. Your answers save as you work.</p>" +
            btn(
              x.attempted ? "Resume examination" : "Start examination",
              "start",
              "",
              id,
            ),
        );
      }
      if (act === "start") {
        el.disabled = true;
        await start(id);
      }
      if (act === "next" || act === "prev") {
        active.index += act === "next" ? 1 : -1;
        drawExam();
      }
      if (act === "confirm") {
        modal(
          "Submit examination?",
          "<p>You answered " +
            Object.values(active.answers).filter((x) => x.trim()).length +
            " of " +
            active.questions.length +
            " questions. Submission is final.</p>" +
            btn("Submit answers", "submit"),
        );
      }
      if (act === "submit") {
        el.disabled = true;
        clearTimeout(delay);
        await pending.catch(() => {});
        const a = active;
        if (!a) return;
        const r = await api("submit", {
          exam: a.id,
          answers: a.answers,
          revision: a.revision,
        });
        document.querySelector("dialog").close();
        await home();
        modal(
          "Submission received",
          "<p>Submitted at " +
            fmt(r.submitted) +
            ". Your marks will appear in Results after publication.</p>",
        );
      }
      if (act === "review") await review(id);
      if (act === "publish") {
        await api("publish", { exam: id });
        await review(id);
      }
      if (act === "csv") {
        const rows = document.querySelector("dialog")._rows;
        const cell = (v) =>
          '"' +
          String(v ?? "")
            .replace(/^[=+@\-\t\r]/, "'$&")
            .replaceAll('"', '""') +
          '"';
        const blob = new Blob(
          [
            [
              "Student,Email,Marks",
              ...rows.map((x) =>
                [x.name, x.email, x.marks].map(cell).join(","),
              ),
            ].join("\r\n"),
          ],
          { type: "text/csv" },
        );
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "exam-marks.csv";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }
    } catch (ex) {
      el.disabled = false;
      status(ex);
    }
  });
  document.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target,
      data = Object.fromEntries(new FormData(f));
    const button = e.submitter;
    if (button) button.disabled = true;
    try {
      if (f.id === "login") {
        await api("login", data);
        tab = "Overview";
        await home();
      }
      if (["person", "section", "enroll"].includes(f.id)) {
        await api(f.id, data);
        await home();
        modal(
          "Record saved",
          "<p>Your change is saved to the campus workspace.</p>",
        );
      }
      if (f.id === "question") {
        const choices =
            data.type === "boolean"
              ? ["True", "False"]
              : (data.choices || "")
                  .split("\n")
                  .map((s) => s.trim())
                  .filter(Boolean),
          key =
            data.type === "boolean"
              ? data.key
              : String(Number(data.number) - 1);
        if (
          data.type === "choice" &&
          (choices.length < 2 || choices.length > 8 || !choices[key])
        )
          throw Error("Enter 2–8 choices and a valid correct option number.");
        draftQuestions.push({
          text: data.text,
          type: data.type,
          points: Number(data.points),
          choices,
          key,
        });
        document.querySelector("dialog").close();
        drawQuestions();
      }
      if (f.id === "schedule") {
        await api("schedule", {
          ...data,
          start: new Date(data.start).getTime(),
          end: new Date(data.end).getTime(),
          questions: draftQuestions,
        });
        draftQuestions = [];
        tab = "Overview";
        await home();
      }
      if (f.classList.contains("grading")) {
        await api("grade", {
          exam: f.dataset.exam,
          student: f.dataset.student,
          grades: new FormData(f).getAll("grade").map(Number),
        });
        await review(f.dataset.exam);
      }
    } catch (ex) {
      status(ex);
    } finally {
      if (button) button.disabled = false;
    }
  });
  (async () => {
    cfg = await api("config");
    try {
      await home();
    } catch (e) {
      if (e.status === 401) login();
      else throw e;
    }
  })().catch(status);
})();
