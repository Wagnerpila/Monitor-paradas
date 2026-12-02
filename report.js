"use strict";
// Gera o dashboard HTML (autossuficiente) de um relatório salvo.
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const tm = (s) => { if (!/^\d{1,2}:\d{2}$/.test(s || "")) return null; const [a, b] = s.split(":").map(Number); return a * 60 + b; };
const COL = { "Não iniciada": "#8A9199", "Em andamento": "#F2A900", "Concluída": "#00843D", "Impedida": "#C8102E" };
const ICON = { "Não iniciada": "⏳", "Em andamento": "🔄", "Concluída": "✅", "Impedida": "⛔" };

function analyse(snap) {
  const acts = snap.acts.slice().sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
  const dur = (a) => { const i = tm(a.ini), f = tm(a.fim); return i != null && f != null && f > i ? (f - i) / 60 : 0; };
  const w = (a) => Math.max(dur(a), 0.25);
  const live = snap.nowDate === snap.cfg.data;
  const late = (a) => { if (!live || a.status === "Concluída") return false; const f = tm(a.fim) ?? tm(a.ini); return f != null && snap.nowMin > f; };
  const pctOf = (list) => { let W = 0, P = 0; list.forEach((a) => { W += w(a); P += w(a) * (a.pct || 0); }); return W ? P / W : 0; };
  const groups = []; acts.forEach((a) => { if (!groups.includes(a.grupo)) groups.push(a.grupo); });
  const cnt = { "Não iniciada": 0, "Em andamento": 0, "Concluída": 0, "Impedida": 0 };
  acts.forEach((a) => cnt[a.status]++);
  const lateList = acts.filter((a) => a.status !== "Impedida" && late(a));
  const blocked = acts.filter((a) => a.status === "Impedida");
  const disc = snap.cfg.disc || [];
  const os = disc.reduce((s, d) => s + d.os, 0), osc = disc.reduce((s, d) => s + Math.min(d.c || 0, d.os), 0), hh = disc.reduce((s, d) => s + d.h, 0);
  return { acts, dur, late, pctOf, groups, cnt, lateList, blocked, disc, os, osc, hh, geral: pctOf(acts), live };
}

function ring(p) {
  const r = 54, c = 2 * Math.PI * r, off = c * (1 - p / 100);
  return `<svg viewBox="0 0 140 140" class="ring"><circle cx="70" cy="70" r="${r}" fill="none" stroke="#E3EAE6" stroke-width="14"/><circle cx="70" cy="70" r="${r}" fill="none" stroke="url(#g)" stroke-width="14" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 70 70)"/><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#00843D"/><stop offset="1" stop-color="#8CC63F"/></linearGradient></defs><text x="70" y="76" text-anchor="middle" font-size="34" font-weight="800" fill="#00573A">${Math.round(p)}%</text></svg>`;
}

function render(snap) {
  const A = analyse(snap), cfg = snap.cfg;
  const total = A.acts.length;
  const dateBR = String(cfg.data || "").split("-").reverse().join("/");
  const title = `${cfg.titulo || "Parada"} – ${Math.round(A.geral)}% concluído`;
  const desc = `Emitido em ${snap.label} · ${A.cnt["Concluída"]}/${total} atividades concluídas · ${A.cnt["Em andamento"]} em andamento · ${A.lateList.length + A.blocked.length} atraso/impedimento`;

  const stack = ["Concluída", "Em andamento", "Não iniciada", "Impedida"].map((s) => A.cnt[s] ? `<i style="width:${A.cnt[s] / total * 100}%;background:${COL[s]}" title="${s}: ${A.cnt[s]}"></i>` : "").join("");

  // timeline
  const S0 = 360, S1 = 1320, SP = S1 - S0;
  const hours = []; for (let h = 6; h <= 22; h += 2) hours.push(`<span style="left:${(h * 60 - S0) / SP * 100}%">${String(h).padStart(2, "0")}h</span>`);
  const rows = A.acts.filter((a) => tm(a.ini) != null).map((a) => {
    const i = tm(a.ini), f = tm(a.fim), pt = f == null || f <= i;
    const left = Math.max(0, (i - S0) / SP * 100), wd = pt ? 0 : Math.min(100 - left, (Math.min(f, S1) - Math.max(i, S0)) / SP * 100);
    const col = A.late(a) && a.status === "Não iniciada" ? COL["Impedida"] : COL[a.status];
    const fill = !pt && a.pct > 0 && a.status !== "Concluída" ? `background:linear-gradient(90deg,${col} ${a.pct}%,${col}55 ${a.pct}%)` : `background:${col}`;
    return `<div class="tr"><div class="tn">${esc(a.nome)}</div><div class="tt">${pt ? `<b class="pt" style="left:${left}%;background:${col}"></b>` : `<b style="left:${left}%;width:${wd}%;${fill}"></b>`}</div></div>`;
  }).join("");
  const nowPos = A.live && snap.nowMin >= S0 && snap.nowMin <= S1 ? `<div class="now" style="left:calc(34% + ${(snap.nowMin - S0) / SP * 66}%)"><em>agora</em></div>` : "";

  const gbars = A.groups.map((g) => {
    const l = A.acts.filter((a) => a.grupo === g), p = A.pctOf(l), d = l.filter((a) => a.status === "Concluída").length;
    return `<div class="gb"><div class="gt"><span>${esc(g)}</span><b>${Math.round(p)}%</b></div><div class="bar"><i style="width:${p}%"></i></div><small>${d}/${l.length} concluídas</small></div>`;
  }).join("");

  const alerts = (A.blocked.length || A.lateList.length) ? `<section class="card alert"><h2>⚠️ Pontos de atenção</h2>${A.blocked.map((a) => `<div class="al"><b>⛔ Impedida</b> ${esc(a.nome)}${a.obs ? ` — ${esc(a.obs)}` : ""}</div>`).join("")}${A.lateList.map((a) => `<div class="al"><b>⏰ Atrasada</b> ${esc(a.nome)} (previsto ${esc(a.fim || a.ini)}) — ${a.pct || 0}%</div>`).join("")}</section>` : "";

  const lists = A.groups.map((g) => {
    const items = A.acts.filter((a) => a.grupo === g).map((a) => {
      const f = tm(a.fim) != null ? ` – ${esc(a.fim)}` : "";
      const real = a.realIni || a.realFim ? ` · real ${esc(a.realIni || "—")}${a.realFim ? " – " + esc(a.realFim) : ""}` : "";
      return `<div class="it" style="border-left-color:${COL[a.status]}"><div class="ir"><span class="in">${ICON[a.status]} ${esc(a.nome)}${A.late(a) ? ' <u>ATRASO</u>' : ""}</span><span class="chip" style="background:${COL[a.status]}">${esc(a.status)}</span></div><div class="im">${esc(a.ini || "—")}${f}${real} · ${a.pct || 0}%</div><div class="bar sm"><i style="width:${a.pct || 0}%"></i></div>${a.obs ? `<div class="io">💬 ${esc(a.obs)}</div>` : ""}</div>`;
    }).join("");
    return `<h3>${esc(g)}</h3>${items}`;
  }).join("");

  const disc = A.disc.map((d) => { const p = d.os ? Math.min(100, (d.c || 0) / d.os * 100) : 0; return `<div class="gb"><div class="gt"><span>${esc(d.n)}</span><b>${d.c || 0}/${d.os} OS</b></div><div class="bar"><i style="width:${p}%"></i></div><small>≈ ${d.h} h planejadas</small></div>`; }).join("");

  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="robots" content="noindex">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:type" content="website">
<style>
:root{--g:#00843D;--gd:#00573A;--gl:#E6F2EA;--lime:#8CC63F;--ink:#1F2A24;--mut:#5B6760;--line:#D9E2DC;--red:#C8102E}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;background:#F3F6F4;color:var(--ink);font-size:15px;line-height:1.35}
header{background:linear-gradient(120deg,var(--gd),var(--g));color:#fff;padding:16px 16px 18px}
.w{max-width:980px;margin:0 auto}.brand{font-size:11px;font-weight:800;letter-spacing:.6px;text-transform:uppercase;opacity:.9}
h1{margin:3px 0 2px;font-size:22px}header p{margin:0;font-size:13px;opacity:.92}
main{max-width:980px;margin:0 auto;padding:12px 12px 30px}
.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px;margin-bottom:12px}
h2{margin:0 0 10px;font-size:16px;color:var(--gd)}h3{margin:14px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:.4px;color:var(--gd);display:flex;gap:8px;align-items:center}h3::after{content:"";flex:1;height:1px;background:var(--line)}
.hero{display:flex;gap:14px;align-items:center;flex-wrap:wrap}.ring{width:132px;height:132px;flex:none}
.kp{flex:1;min-width:210px;display:grid;grid-template-columns:1fr 1fr;gap:8px}
.k{background:var(--gl);border-radius:10px;padding:8px 10px}.k b{display:block;font-size:24px;color:var(--gd);line-height:1.1}.k small{font-size:11px;color:var(--mut);font-weight:600;text-transform:uppercase}
.k.r b{color:var(--red)}
.stack{display:flex;height:12px;border-radius:99px;overflow:hidden;background:#E3EAE6;margin-top:12px}.stack i{display:block}
.lg{display:flex;gap:10px;flex-wrap:wrap;font-size:12px;color:var(--mut);margin-top:6px}.lg b{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:4px}
.bar{height:9px;background:#E3EAE6;border-radius:99px;overflow:hidden}.bar i{display:block;height:100%;background:linear-gradient(90deg,var(--g),var(--lime));border-radius:99px}.bar.sm{height:6px;margin-top:5px}
.gb{margin-bottom:10px}.gt{display:flex;justify-content:space-between;font-weight:700;font-size:14px;margin-bottom:4px;gap:8px}.gb small{font-size:11px;color:var(--mut)}
.alert{border-left:6px solid var(--red);background:#FFF6F7}.al{padding:5px 0;border-bottom:1px dashed #F0C9CF;font-size:14px}.al:last-child{border:0}
.tl{position:relative}.th{position:relative;height:16px;margin-left:34%;font-size:10px;color:var(--mut);border-bottom:1px solid var(--line)}.th span{position:absolute;transform:translateX(-50%)}
.tr{display:flex;align-items:center;height:22px;border-bottom:1px dashed #EDF1EE}.tn{width:34%;font-size:10.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-right:6px}.tt{position:relative;flex:1;height:100%}
.tt b{position:absolute;top:5px;height:12px;border-radius:3px;min-width:4px}.tt b.pt{width:10px;height:10px;top:6px;transform:rotate(45deg);border-radius:2px;min-width:0}
.now{position:absolute;top:0;bottom:0;width:2px;background:var(--red);z-index:2}.now em{position:absolute;top:-1px;left:3px;font-size:9px;color:var(--red);font-style:normal;font-weight:700}
.it{border:1px solid var(--line);border-left:5px solid;border-radius:9px;padding:7px 10px;margin-bottom:6px}.ir{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}
.in{font-weight:700;font-size:14px}.in u{color:var(--red);font-size:10px;border:1px solid var(--red);border-radius:99px;padding:0 6px;text-decoration:none;margin-left:4px}
.chip{color:#fff;font-size:11px;font-weight:700;padding:2px 9px;border-radius:99px;white-space:nowrap}.im{font-size:12px;color:var(--mut);margin-top:2px}.io{font-size:12.5px;margin-top:4px}
.live{display:inline-block;margin-top:10px;background:#fff;color:var(--gd);font-weight:700;text-decoration:none;padding:8px 14px;border-radius:9px;font-size:14px}
footer{text-align:center;color:var(--mut);font-size:11px;padding:4px 12px 20px}
@media print{header{-webkit-print-color-adjust:exact;print-color-adjust:exact}.live{display:none}}
</style></head><body>
<header><div class="w"><div class="brand">Klabin S.A. · Unidade Puma</div><h1>${esc(cfg.titulo || "Parada programada")}</h1><p>Relatório de andamento · ${esc(dateBR)} · emitido em ${esc(snap.label)}</p><a class="live" href="/">Ver painel ao vivo →</a></div></header>
<main>
<section class="card"><div class="hero">${ring(A.geral)}<div class="kp">
<div class="k"><b>${A.cnt["Concluída"]}/${total}</b><small>Concluídas</small></div>
<div class="k"><b>${A.cnt["Em andamento"]}</b><small>Em andamento</small></div>
<div class="k r"><b>${A.lateList.length + A.blocked.length}</b><small>Atraso / impedidas</small></div>
<div class="k"><b>${A.osc}/${A.os}</b><small>OS concluídas</small></div></div></div>
<div class="stack">${stack}</div>
<div class="lg"><span><b style="background:${COL["Concluída"]}"></b>Concluída</span><span><b style="background:${COL["Em andamento"]}"></b>Em andamento</span><span><b style="background:${COL["Não iniciada"]}"></b>Não iniciada</span><span><b style="background:${COL["Impedida"]}"></b>Impedida</span></div>
${cfg.aviso ? `<div class="al" style="margin-top:10px">📢 ${esc(cfg.aviso)}</div>` : ""}
<div class="lg" style="margin-top:8px">🎯 Retorno de produção previsto: 22h00 · ≈ ${Math.round(A.hh)} h de manutenção planejadas</div></section>
${alerts}
<section class="card"><h2>Avanço por etapa</h2>${gbars}</section>
<section class="card"><h2>Linha do tempo (06h → 22h)</h2><div class="tl"><div class="th">${hours.join("")}</div>${rows}${nowPos}</div></section>
<section class="card"><h2>Atividades</h2>${lists}</section>
<section class="card"><h2>Escopo de manutenção por disciplina</h2>${disc}</section>
</main><footer>Relatório congelado em ${esc(snap.label)} · Painel de andamento de paradas</footer></body></html>`;
}
module.exports = { render };
