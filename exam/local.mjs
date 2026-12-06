// Standalone Node 24 runner for the same request handler used by the hosted Worker.
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { api, password } from "./api.mjs";
import { gradeBatch } from "./parallel/batch.mjs";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
export function database(file) {
  const sqlite = new DatabaseSync(file);
  sqlite.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;");
  if (
    !sqlite
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='people'",
      )
      .get()
  ) {
    sqlite.exec("BEGIN;" + read("./schema.sql") + "COMMIT;");
  }
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          const s = sqlite.prepare(sql);
          return {
            first: () => s.get(...args),
            all: () => ({ results: s.all(...args) }),
            run: () => ({ meta: s.run(...args) }),
          };
        },
      };
    },
    batch(items) {
      sqlite.exec("BEGIN");
      try {
        const result = items.map((s) => s.run());
        sqlite.exec("COMMIT");
        return result;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return { db, sqlite };
}
export function server(env) {
  env = { GRADE_BATCH: gradeBatch, ...env };
  const html =
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ExamDesk | University examination portal</title><link rel="stylesheet" href="/style.css"><main id="root"></main><script src="/portal.js"></script></html>';
  const assets = {
    "/": ["text/html", html],
    "/style.css": ["text/css", read("../app/globals.css")],
    "/portal.js": ["text/javascript", read("../public/portal.js")],
  };
  return createServer(async (req, res) => {
    try {
      const origin =
        env.PORTAL_ORIGIN || "http://localhost:" + res.socket.localPort;
      const u = new URL(req.url, origin);
      if (u.pathname.startsWith("/api/")) {
        let body = "",
          size = 0;
        for await (const part of req) {
          size += part.length;
          if (size > 1024 * 1024) {
            res.writeHead(413).end();
            return;
          }
          body += part;
        }
        const r = await api(
          new Request(u, {
            method: req.method,
            headers: req.headers,
            body: body || undefined,
          }),
          env,
        );
        res.writeHead(r.status, Object.fromEntries(r.headers));
        res.end(await r.text());
        return;
      }
      const asset = assets[u.pathname];
      if (!asset) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { "Content-Type": asset[0] + "; charset=utf-8" });
      res.end(asset[1]);
    } catch {
      res.writeHead(500).end("Request failed.");
    }
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { db, sqlite } = database(process.env.EXAM_DB || "examdesk.sqlite");
  if (process.argv[2] === "init-admin") {
    const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12)
      throw Error(
        "Set ADMIN_EMAIL and ADMIN_PASSWORD (minimum 12 characters).",
      );
    sqlite
      .prepare("INSERT INTO people VALUES(?,?,?,?,?,?,?)")
      .run(
        crypto.randomUUID(),
        "main",
        "Campus Admin",
        ADMIN_EMAIL.toLowerCase(),
        "admin",
        await password(ADMIN_PASSWORD),
        null,
      );
    sqlite.close();
  } else {
    const port = Number(process.env.PORT || 3000);
    server({ ...process.env, DB: db }).listen(port, "127.0.0.1", () =>
      console.log("ExamDesk is running at http://localhost:" + port),
    );
  }
}
