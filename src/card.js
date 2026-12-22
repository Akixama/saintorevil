// 1200x630 share card, rendered at the edge with satori (workers-og).
import { ImageResponse } from "workers-og";
import { mascotSVG } from "../public/js/mascot.js";
import { ALL_REACTS, fmtScore } from "../public/js/shared.js";

let fontCache = null;
async function fonts(env, req) {
  if (fontCache) return fontCache;
  const get = async (f) => (await env.ASSETS.fetch(new Request(new URL(`/fonts/${f}`, req.url)))).arrayBuffer();
  const [fredoka, nunito, lora] = await Promise.all([
    get("fredoka-latin-700-normal.woff"), get("nunito-latin-800-normal.woff"), get("lora-latin-500-normal.woff"),
  ]);
  fontCache = [
    { name: "Fredoka", data: fredoka, weight: 700, style: "normal" },
    { name: "Nunito", data: nunito, weight: 800, style: "normal" },
    { name: "Lora", data: lora, weight: 500, style: "normal" },
  ];
  return fontCache;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
const pill = (text, bg = "#FFFFFF") =>
  `<div style="display:flex;align-items:center;padding:14px 26px;line-height:1;border:4px solid #1F1A17;border-radius:999px;background:${bg};font-family:Nunito;font-size:28px;color:#1F1A17;margin-right:16px;">${esc(text)}</div>`;

export async function renderCard(env, req, d) {
  const host = new URL(req.url).host;
  let mascotV = 0, headline, big, sub, pills = [];

  if (!d) {
    headline = "Confess anything.";
    big = "Strangers decide.";
    sub = "saint or evil?";
  } else {
    headline = d.responders ? `I confessed to ${d.responders.toLocaleString("en-US")} stranger${d.responders === 1 ? "" : "s"}.` : "I confessed.";
    const judged = d.judge.forgive + d.judge.condemn;
    const topReact = Object.entries(d.reacts).sort((a, b) => b[1] - a[1])[0];
    if (d.rate.avg !== null) {
      mascotV = d.rate.avg;
      big = fmtScore(d.rate.avg);
      sub = d.rate.label;
    } else if (judged) {
      big = `${Math.round((d.judge.forgive / judged) * 100)}%`;
      sub = "forgave me";
    } else if (topReact) {
      big = `“${ALL_REACTS[topReact[0]]}”`;
      sub = "said the strangers";
    } else {
      big = "?";
      sub = "now you judge";
    }
    if (judged && d.rate.avg !== null) pills.push(pill(`${Math.round((d.judge.forgive / judged) * 100)}% forgave me`, "#FFD23F"));
    if (d.selfRating !== null && d.selfRating !== undefined) pills.unshift(pill(`I said ${d.selfRating > 0 ? "+" + d.selfRating : d.selfRating}`, "#FFF1C2"));
    else if (topReact && d.rate.avg !== null) pills.push(pill(`top reaction: ${ALL_REACTS[topReact[0]]}`));
  }

  const bodyBlock = d && d.showBody && d.body
    ? `<div style="display:flex;margin-top:24px;padding:22px 28px;background:#FFFFFF;border:4px solid #1F1A17;border-radius:24px;font-family:Lora;font-size:30px;line-height:1.35;color:#1F1A17;max-width:1040px;">“${esc(d.body.length > 150 ? d.body.slice(0, 147) + "…" : d.body)}”</div>`
    : d ? `<div style="display:flex;margin-top:24px;align-items:center;font-family:Nunito;font-size:28px;color:#6B5E52;">
           <div style="display:flex;width:360px;height:30px;background:#1F1A17;border-radius:8px;margin-right:18px;"></div>what I confessed stays secret</div>` : "";

  const html = `
  <div style="display:flex;flex-direction:column;width:1200px;height:630px;background:#FFF4DE;padding:56px 64px;font-family:Nunito;color:#1F1A17;">
    <div style="display:flex;align-items:baseline;">
      <div style="display:flex;font-family:Fredoka;font-size:40px;">SAINT OR EVIL</div>
      <div style="display:flex;font-family:Nunito;font-size:28px;color:#6B5E52;margin-left:20px;">${esc(host)}</div>
    </div>
    <div style="display:flex;flex:1;align-items:center;">
      <div style="display:flex;flex-direction:column;flex:1;">
        <div style="display:flex;font-family:Nunito;font-size:40px;">${esc(headline)}</div>
        <div style="display:flex;flex-wrap:wrap;align-items:baseline;margin-top:6px;">
          <div style="display:flex;white-space:nowrap;font-family:Fredoka;font-size:${big.length > 12 ? 96 : 150}px;line-height:1;margin-right:24px;">${esc(big)}</div>
          <div style="display:flex;font-family:Fredoka;font-size:52px;color:#C8241A;">${esc(sub)}</div>
        </div>
        ${pills.length ? `<div style="display:flex;margin-top:24px;">${pills.join("")}</div>` : ""}
        ${bodyBlock}
      </div>
      <img src="data:image/svg+xml;base64,${b64(mascotSVG(mascotV, 260))}" width="260" height="260" />
    </div>
  </div>`;

  return new ImageResponse(html, { width: 1200, height: 630, fonts: await fonts(env, req) });
}
