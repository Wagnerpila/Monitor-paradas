"use strict";
// Painel de Andamento de Paradas – servidor sem dependências (Node 18+)
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { render: renderReport } = require("./report");

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "db.json");
const SECRET_FILE = path.join(DATA_DIR, "secret.key");
const PUBLIC = path.join(__dirname, "public");
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "Klabin@MP27";
if (!process.env.ADMIN_PASSWORD) console.warn("[aviso] ADMIN_PASSWORD não definida: usando a senha padrão. Defina a variável no EasyPanel.");

fs.mkdirSync(DATA_DIR, { recursive: true });
let SECRET = process.env.SECRET;
if (!SECRET) {
  try { SECRET = fs.readFileSync(SECRET_FILE, "utf8"); }
  catch { SECRET = crypto.randomBytes(32).toString("hex"); fs.writeFileSync(SECRET_FILE, SECRET, { mode: 0o600 }); }
}

/* ---------- armazenamento (JSON atômico) ---------- */
let state;
try { state = JSON.parse(fs.readFileSync(DB_FILE, "utf8")); }
catch { state = JSON.parse(fs.readFileSync(path.join(__dirname, "seed.json"), "utf8")); persist(); }
function persist() {
  const tmp = DB_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, DB_FILE);
}
const now = () => new Date().toISOString();
const REPORTS = path.join(DATA_DIR, "reports");
fs.mkdirSync(REPORTS, { recursive: true });
function brt() {
  const o = {}; new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(new Date()).forEach((p) => { o[p.type] = p.value; });
  const hh = Number(o.hour) % 24, mm = Number(o.minute);
  return { date: `${o.year}-${o.month}-${o.day}`, min: hh * 60 + mm, label: `${o.day}/${o.month}/${o.year} às ${String(hh).padStart(2, "0")}h${o.minute}` };
}
function pruneReports() {
  const f = fs.readdirSync(REPORTS).filter((x) => x.endsWith(".json")).map((x) => ({ x, t: fs.statSync(path.join(REPORTS, x)).mtimeMs })).sort((a, b) => b.t - a.t);
  f.slice(200).forEach((e) => { try { fs.unlinkSync(path.join(REPORTS, e.x)); } catch {} });
}

/* ---------- SSE ---------- */
const clients = new Set();
function snapshot() { return JSON.stringify({ cfg: state.cfg, acts: state.acts }); }
function broadcast() {
  const msg = "event: state\ndata: " + snapshot() + "\n\n";
  for (const r of clients) { try { r.write(msg); } catch { clients.delete(r); } }
}
setInterval(() => { for (const r of clients) { try { r.write(": ping\n\n"); } catch { clients.delete(r); } } }, 25000);

/* ---------- auth ---------- */
const b64 = (b) => Buffer.from(b).toString("base64url");
function sign(payload) { return crypto.createHmac("sha256", SECRET).update(payload).digest("base64url"); }
function makeToken() { const p = b64(JSON.stringify({ exp: Date.now() + 12 * 3600 * 1000 })); return p + "." + sign(p); }
function checkToken(req) {
  const h = req.headers.authorization || ""; const t = h.startsWith("Bearer ") ? h.slice(7) : "";
  const [p, s] = t.split("."); if (!p || !s) return false;
  const good = sign(p);
  if (s.length !== good.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(good))) return false;
  try { return JSON.parse(Buffer.from(p, "base64url").toString()).exp > Date.now(); } catch { return false; }
}
function pwOk(pw) {
  const a = crypto.createHash("sha256").update(String(pw)).digest();
  const b = crypto.createHash("sha256").update(ADMIN_PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}
const tries = new Map();
function limited(ip) {
  const t = Date.now(), arr = (tries.get(ip) || []).filter((x) => t - x < 600000);
  tries.set(ip, arr); return arr.length >= 10;
}

/* ---------- validação ---------- */
const STATUS = ["Não iniciada", "Em andamento", "Concluída", "Impedida"];
const str = (v, n) => String(v == null ? "" : v).slice(0, n);
const tm = (v) => (/^\d{2}:\d{2}$/.test(v) ? v : "");
function cleanActPatch(p) {
  const o = {};
  if ("status" in p && STATUS.includes(p.status)) o.status = p.status;
  if ("pct" in p) { const n = Number(p.pct); o.pct = Math.max(0, Math.min(100, Number.isFinite(n) ? Math.round(n) : 0)); }
  for (const k of ["realIni", "realFim", "ini", "fim"]) if (k in p) o[k] = tm(p[k]);
  for (const k of ["obs", "nome", "grupo", "resp"]) if (k in p) o[k] = str(p[k], 200);
  if ("ordem" in p && Number.isFinite(Number(p.ordem))) o.ordem = Number(p.ordem);
  return o;
}

/* ---------- HTTP ---------- */
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };
function json(res, code, obj) { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(obj)); }
function body(req) {
  return new Promise((ok, no) => {
    let d = ""; req.on("data", (c) => { d += c; if (d.length > 50000) { no(new Error("big")); req.destroy(); } });
    req.on("end", () => { try { ok(d ? JSON.parse(d) : {}); } catch (e) { no(e); } });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  try {
    if (p === "/healthz") return json(res, 200, { ok: true });
    if (p === "/api/state" && req.method === "GET") return json(res, 200, JSON.parse(snapshot()));
    if (p === "/api/stream" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
      res.write("retry: 3000\nevent: state\ndata: " + snapshot() + "\n\n");
      clients.add(res); req.on("close", () => clients.delete(res)); return;
    }
    if (p === "/api/login" && req.method === "POST") {
      const ip = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
      if (limited(ip)) return json(res, 429, { error: "Muitas tentativas. Aguarde 10 minutos." });
      const b = await body(req);
      if (!pwOk(b.password)) { tries.get(ip).push(Date.now()); return json(res, 401, { error: "Senha incorreta." }); }
      return json(res, 200, { token: makeToken() });
    }
    let rm;
    if ((rm = p.match(/^\/r\/([a-f0-9]{10})$/)) && req.method === "GET") {
      try {
        const snap = JSON.parse(fs.readFileSync(path.join(REPORTS, rm[1] + ".json"), "utf8"));
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=3600" });
        return res.end(renderReport(snap));
      } catch { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Relatório não encontrado."); }
    }
    if (p.startsWith("/api/")) {
      if (!checkToken(req)) return json(res, 401, { error: "Sessão expirada. Entre novamente." });
      let m;
      if (p === "/api/act" && req.method === "POST") {
        const b = await body(req); const mx = state.acts.reduce((a, x) => Math.max(a, x.ordem || 0), 0);
        const a = Object.assign({ id: "a" + crypto.randomBytes(4).toString("hex"), ordem: mx + 10, grupo: "Geral", nome: "Nova atividade", ini: "06:00", fim: "07:00", resp: "", status: "Não iniciada", pct: 0, realIni: "", realFim: "", obs: "" }, cleanActPatch(b), { upd: now() });
        state.acts.push(a); persist(); broadcast(); return json(res, 200, a);
      }
      if ((m = p.match(/^\/api\/act\/([\w-]+)$/))) {
        const i = state.acts.findIndex((x) => x.id === m[1]);
        if (i < 0) return json(res, 404, { error: "Atividade não encontrada." });
        if (req.method === "PUT") { Object.assign(state.acts[i], cleanActPatch(await body(req)), { upd: now() }); persist(); broadcast(); return json(res, 200, state.acts[i]); }
        if (req.method === "DELETE") { state.acts.splice(i, 1); persist(); broadcast(); return json(res, 200, { ok: true }); }
      }
      if (p === "/api/report" && req.method === "POST") {
        const t = brt(), id = crypto.randomBytes(5).toString("hex");
        const snap = { id, at: now(), nowDate: t.date, nowMin: t.min, label: t.label, cfg: JSON.parse(JSON.stringify(state.cfg)), acts: JSON.parse(JSON.stringify(state.acts)) };
        fs.writeFileSync(path.join(REPORTS, id + ".json"), JSON.stringify(snap)); pruneReports();
        return json(res, 200, { id, path: "/r/" + id });
      }
      if (p === "/api/reset" && req.method === "POST") {
        const t = now();
        state.acts.forEach((a) => { a.status = "Não iniciada"; a.pct = 0; a.realIni = ""; a.realFim = ""; a.upd = t; });
        state.cfg.disc.forEach((d) => { d.c = 0; }); state.cfg.upd = t;
        persist(); broadcast(); return json(res, 200, { ok: true });
      }
      if (p === "/api/config" && req.method === "PUT") {
        const b = await body(req);
        if ("aviso" in b) state.cfg.aviso = str(b.aviso, 240);
        if (Array.isArray(b.disc) && b.disc.length === state.cfg.disc.length)
          state.cfg.disc.forEach((d, i) => { const n = Math.round(Number(b.disc[i] && b.disc[i].c)); d.c = Math.max(0, Math.min(d.os, Number.isFinite(n) ? n : 0)); });
        state.cfg.upd = now(); persist(); broadcast(); return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: "Rota inexistente." });
    }
    /* estáticos */
    if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "Método não permitido." });
    let f = path.normalize(path.join(PUBLIC, p === "/" ? "index.html" : p));
    if (!f.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
    fs.readFile(f, (e, data) => {
      if (e) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Não encontrado"); }
      res.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-cache" });
      res.end(data);
    });
  } catch (e) { json(res, 400, { error: "Requisição inválida." }); }
});
server.listen(PORT, () => console.log("Painel de paradas em http://0.0.0.0:" + PORT));
