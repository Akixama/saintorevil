// Shared between the browser and the Worker.
export const SCALE = {
  "-5": "saint", "-4": "basically a saint", "-3": "that's kind of sweet", "-2": "a good egg",
  "-1": "harmless", "0": "neutral", "1": "we've all done it", "2": "a little bad",
  "3": "that's bad", "4": "that's really bad", "5": "evil",
};
export const scaleLabel = (v) => SCALE[String(Math.max(-5, Math.min(5, Math.round(v))))];

export const REACTS = {
  been_there: "been there", not_bad: "that's not even bad", need_help: "you need help",
  respect: "respect", scared: "i'm scared of you",
};
export const SUPPORT_REACTS = {
  hear_you: "i hear you", not_your_fault: "that wasn't your fault", sending_love: "sending you love",
};
export const ALL_REACTS = { ...REACTS, ...SUPPORT_REACTS };

export const fmtScore = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1);
export const ID_RE = /^[A-Za-z0-9]{8}$/;
