// 太鼓ビートの始める前の画面の絵：「見せ方」の 2 つ（流れる丸・楽譜）と、遊び方。色は style.css の --don・--ka と、文字の色
const svg = (body) => `<svg viewBox="0 0 96 38" aria-hidden="true">${body}</svg>`;
const don = (x) => `<circle cx="${x}" cy="19" r="8" fill="var(--don)" stroke="var(--don-edge)" stroke-width="1.6"/>`;
const ka = (x) => `<circle cx="${x}" cy="19" r="6.2" fill="var(--ka-in)" stroke="var(--ka)" stroke-width="3.8"/>`;
const LANE = svg(`<rect y="5" width="96" height="28" rx="7" fill="var(--drum-band)"/><circle cx="15" cy="19" r="10.5" fill="none" stroke="currentColor" stroke-width="1.8"/>${don(40)}${ka(61)}${don(82)}`);
const head = (x) => `<ellipse cx="${x}" cy="28.5" rx="5" ry="3.7" transform="rotate(-20 ${x} 28.5)" fill="var(--don)"/>`;
const cross = (x) => `<path d="M${x - 4} 15.5l8 7.4m0-7.4l-8 7.4" stroke="var(--ka)" stroke-width="2.5" stroke-linecap="round"/>`;
const SCORE = svg(`<path d="M2 24H94M49 14V34" stroke="currentColor" stroke-width="1.2" opacity="0.6"/>${head(13)}${cross(32)}${head(62)}${cross(82)}`
  + '<path d="M17.6 27.5V6M36 15.5V6M66.6 27.5V6M86 15.5V6" stroke="currentColor" stroke-width="1.5"/><path d="M17 6.5H36.7M66 6.5H86.7" stroke="currentColor" stroke-width="4"/>');
/** 遊び方の絵：太鼓のまん中 = ドン（塗った丸）、ふち = カッ（輪） */
export const HOW_ART = `<svg viewBox="0 0 176 76" role="img" aria-label="太鼓のまん中はドン、ふちはカッ。塗った丸はドン、輪はカッ">
  <circle cx="40" cy="38" r="35" fill="#7d5137"/><circle cx="40" cy="38" r="30.5" fill="none" stroke="#e2b96a" stroke-width="2.6" stroke-dasharray="0.1 5.6" stroke-linecap="round"/><circle cx="40" cy="38" r="25" fill="#f6ead2"/>
  <path d="M46 29H92" stroke="var(--don)" stroke-width="2"/><circle cx="46" cy="29" r="3.4" fill="var(--don)"/>
  <path d="M64 62H92" stroke="var(--ka)" stroke-width="2"/><circle cx="64" cy="62" r="3.4" fill="var(--ka)"/>
  <circle cx="105" cy="26" r="10.5" fill="var(--don)" stroke="var(--don-edge)" stroke-width="2"/><circle cx="105" cy="60" r="8.4" fill="var(--ka-in)" stroke="var(--ka)" stroke-width="4.6"/>
  <text x="122" y="31.5" font-size="15" fill="currentColor">ドン</text><text x="122" y="65.5" font-size="15" fill="currentColor">カッ</text></svg>`;
export const VIEW_ART ={ lane: LANE, score: SCORE };
