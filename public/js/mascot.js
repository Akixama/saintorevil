// The halo/horns mascot. v runs from -5 (saint) to +5 (evil). Returns an SVG string.
const lerp = (a, b, t) => a + (b - a) * t;
function mix(c1, c2, t) {
  const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [a, b] = [p(c1), p(c2)];
  return "#" + a.map((x, i) => Math.round(lerp(x, b[i], t)).toString(16).padStart(2, "0")).join("");
}
export function mascotSVG(v = 0, size = 120) {
  v = Math.max(-5, Math.min(5, Number(v) || 0));
  const saint = Math.max(0, -v) / 5, evil = Math.max(0, v) / 5;
  const face = v < 0 ? mix("#FFD9A0", "#FFF1C2", saint) : mix("#FFD9A0", "#FF6B57", evil);
  const ink = "#1F1A17";
  const mouthCurve = lerp(8, -6, (v + 5) / 10);            // smile -> frown-smirk
  const smirk = evil * 6;
  const browTilt = evil * 7;
  const eyesClosed = saint > 0.55;
  const eyes = eyesClosed
    ? `<path d="M40 62 q6 -7 12 0 M68 62 q6 -7 12 0" stroke="${ink}" stroke-width="4" fill="none" stroke-linecap="round"/>`
    : `<circle cx="46" cy="62" r="5" fill="${ink}"/><circle cx="74" cy="62" r="5" fill="${ink}"/>`;
  const brows = evil > 0.25
    ? `<path d="M38 ${50 - browTilt * 0.2} L54 ${50 + browTilt * 0.6} M82 ${50 - browTilt * 0.2} L66 ${50 + browTilt * 0.6}" stroke="${ink}" stroke-width="4.5" stroke-linecap="round" opacity="${Math.min(1, evil * 1.6)}"/>`
    : "";
  const blush = saint > 0.2
    ? `<ellipse cx="36" cy="76" rx="7" ry="4" fill="#FF9EB0" opacity="${saint}"/><ellipse cx="84" cy="76" rx="7" ry="4" fill="#FF9EB0" opacity="${saint}"/>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="${size}" height="${size}">
  <ellipse cx="60" cy="16" rx="30" ry="8" fill="none" stroke="#F5B700" stroke-width="6" opacity="${saint}"/>
  <path d="M28 40 L22 8 L46 30 Z M92 40 L98 8 L74 30 Z" fill="#C8241A" stroke="${ink}" stroke-width="4" stroke-linejoin="round" opacity="${evil}"/>
  <circle cx="60" cy="68" r="42" fill="${face}" stroke="${ink}" stroke-width="5"/>
  ${blush}${brows}${eyes}
  <path d="M46 84 Q60 ${84 + mouthCurve} 74 ${84 - smirk}" stroke="${ink}" stroke-width="5" fill="none" stroke-linecap="round"/>
</svg>`;
}
