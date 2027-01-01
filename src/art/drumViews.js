// 太鼓ビートの「見せ方」の 2 つの小さな絵（流れる丸・楽譜）。色は style.css の --don・--ka と、文字の色
const svg = (body) => `<svg viewBox="0 0 96 38" aria-hidden="true">${body}</svg>`;
const don = (x) => `<circle cx="${x}" cy="19" r="8" fill="var(--don)" stroke="var(--don-edge)" stroke-width="1.6"/>`;
const ka = (x) => `<circle cx="${x}" cy="19" r="6.2" fill="var(--ka-in)" stroke="var(--ka)" stroke-width="3.8"/>`;
const LANE = svg(`<rect y="5" width="96" height="28" rx="7" fill="var(--drum-band)"/><circle cx="15" cy="19" r="10.5" fill="none" stroke="currentColor" stroke-width="1.8"/>${don(40)}${ka(61)}${don(82)}`);
const head = (x) => `<ellipse cx="${x}" cy="28.5" rx="5" ry="3.7" transform="rotate(-20 ${x} 28.5)" fill="var(--don)"/>`;
const cross = (x) => `<path d="M${x - 4} 15.5l8 7.4m0-7.4l-8 7.4" stroke="var(--ka)" stroke-width="2.5" stroke-linecap="round"/>`;
const SCORE = svg(`<path d="M2 24H94M49 14V34" stroke="currentColor" stroke-width="1.2" opacity="0.6"/>${head(13)}${cross(32)}${head(62)}${cross(82)}`
  + '<path d="M17.6 27.5V6M36 15.5V6M66.6 27.5V6M86 15.5V6" stroke="currentColor" stroke-width="1.5"/><path d="M17 6.5H36.7M66 6.5H86.7" stroke="currentColor" stroke-width="4"/>');
export const VIEW_ART = { lane: LANE, score: SCORE };
