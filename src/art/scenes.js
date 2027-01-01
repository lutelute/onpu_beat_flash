// ホームの小さな画面：そのゲームで何をするかを、動く絵で見せる（104×52）
// 動きは style.css の「ホーム：動く絵」。動きを減らす設定のときは止まるので、止まった形でも意味が通るように描く。
// 五線はどれもテノール記号（第4線がド）。音の位置と名前は合わせてある
import { glyphPath } from '../render/glyph.js';
import { chromaName } from '../core/music.js';

const GAP = 6; // 線の間隔
const PT = (39 * GAP) / 10;
const TOP = 14; // 第5線の高さ
const y = (p, top = TOP) => top + 4 * GAP - (p * GAP) / 2; // p = 第1線から数えた位置（第1線 0・第4線 6）
const staff = (top = TOP) => `<path class="sc-staff" d="${[0, 1, 2, 3, 4].map((i) => `M0 ${top + i * GAP}H104`).join('')}"/>`;
const clef = (top = TOP) => `<path class="sc-ink" d="${glyphPath('cClef', 5, y(6, top), PT)}"/>`;
const HEAD = `<path d="${glyphPath('noteheadBlack', -3.57, 0, PT)}"/>`;
/** (cx, cy) を原点にした入れもの。拡大・回転はこの原点のまわりになる。i は順番（遅れ） */
const at = (cx, cy, cls, inner, i = 0) => `<g transform="translate(${cx} ${cy})"><g class="${cls}" style="--i:${i}">${inner}</g></g>`;
const word = (x, cy, s, size = 15) => `<text class="sc-word" x="${x}" y="${cy}" font-size="${size}">${s}</text>`;

const DRAW = {
  // 音符が 1 つずつ光って消える
  flash: () => staff() + clef() + [5, 8, 2, 6].map((p, i) => {
    const cx = 42 + i * 16;
    return at(cx, y(p), 'sc-ghost', HEAD) + at(cx, y(p), 'sc-lit', `<circle class="sc-halo" r="8.5"/>${HEAD}`, i);
  }).join(''),

  // 1 音出る → 名前のキーが押される
  quick: (name) => staff() + clef() + '<rect class="sc-face" x="66" y="8" width="38" height="36"/>'
    + at(84, 26, 'sc-press', '<rect class="sc-key" x="-15" y="-14" width="30" height="28" rx="7"/>')
    + [[6, 0], [3, 7], [8, 4]].map(([p, pc], i) => `<g class="sc-turn3" style="--i:${i}">${at(47, y(p), 'sc-tone', HEAD)}<g class="sc-after3" style="--i:${i}">${word(84, 31.5, name(pc))}</g></g>`).join(''),

  // 音符が流れてきて、縦の線に重なった瞬間に光る
  rhythm: () => {
    const seq = [5, 2, 7];
    return staff() + `<g class="sc-flow">${[0, 1, 2, 3, 4, 5].map((k) => at(30 + k * 26, y(seq[k % 3]), 'sc-ink', HEAD)).join('')}</g>`
      + '<path class="sc-line" d="M30 6V46"/>'
      + seq.map((p, i) => at(30, y(p), 'sc-ring3', '<circle class="sc-hoop" r="9"/>', i)).join('');
  },

  // 五線を持った敵が降りてきて、砲台に撃たれる
  battle: () => {
    const foe = (p) => `<path class="sc-foe-body" d="M-14 -10L-13.5 -19L-7 -14.5H7L13.5 -19L14 -10V9Q14 12 11 12H-11Q-14 12 -14 9Z"/>
      <circle class="sc-foe-eye" cx="-4.6" cy="-10" r="2.1"/><circle class="sc-foe-eye" cx="4.6" cy="-10" r="2.1"/>
      <rect class="sc-card" x="-11.5" y="-6.5" width="23" height="17" rx="2.5"/>
      <path class="sc-staff" d="M-10 -2H10M-10 1H10M-10 4H10M-10 7H10"/><ellipse class="sc-ink" cx="2" cy="${p}" rx="2.6" ry="1.9" transform="rotate(-18 2 ${p})"/>`;
    return '<path class="sc-sky" d="M0 0H104V45H0Z"/><path class="sc-wall" d="M0 45H104V52H0Z"/>'
      + [[28, 2.5], [76, 5.5]].map(([x, p], i) => `<path class="sc-shot" style="--i:${i}" d="M52 41L${x} 26"/>`
        + at(x, 23, 'sc-foe', foe(p), i)
        + at(x, 23, 'sc-burst', '<path d="M0 -15V-8M0 8V15M-15 0H-8M8 0H15M-10.6 -10.6L-5.7 -5.7M5.7 5.7L10.6 10.6M-10.6 10.6L-5.7 5.7M5.7 -5.7L10.6 -10.6"/>', i)).join('')
      + '<path class="sc-barrel" d="M52 45V37"/><ellipse class="sc-gold" cx="52" cy="46" rx="6.5" ry="4.6" transform="rotate(-18 52 46)"/>';
  },

  // リズム譜を線がなぞり、音符のところでパッドが光る
  tap: () => {
    const beats = [0, 1, 1.5, 2, 3]; // 4 分・8 分 2 つ・4 分・4 分
    const pad = [0, 1, 2, 0, 1]; // キック・スネア・ハイハット
    const x = (b) => 15 + b * 20;
    return '<path class="sc-staff" d="M0 20H104"/>'
      + `<path class="sc-stem" d="${beats.map((b) => `M${x(b) + 3.2} 19V5`).join('')}M${x(1) + 3.2} 5.6H${x(1.5) + 3.2}"/>`
      + beats.map((b) => at(x(b), 20, 'sc-hit sc-ink', HEAD, b)).join('')
      + [0, 1, 2].map((k) => `<rect class="sc-pad" x="${15 + k * 26}" y="31" width="22" height="15" rx="4"/>`).join('')
      + beats.map((b, i) => `<rect class="sc-pad-on" data-k="${pad[i]}" style="--i:${b}" x="${15 + pad[i] * 26}" y="31" width="22" height="15" rx="4"/>`).join('')
      + '<path class="sc-line sc-sweep" d="M15 3V27"/>';
  },

  // 塗った丸（ドン）と輪（カッ）が流れてきて、太鼓の面に重なると光る
  drum: () => '<path class="sc-lane" d="M0 13H104V39H0Z"/><circle class="sc-skin" cx="24" cy="26" r="17.5"/>'
    + `<g class="sc-flow">${[0, 1, 2, 3, 4, 5].map((k) => at(24 + k * 26, 26, '', k % 3 === 1 ? '<circle class="sc-loop" r="6"/>' : '<circle class="sc-tone" r="8"/>')).join('')}</g>`
    + [0, 1, 2].map((i) => at(24, 26, 'sc-ring3', '<circle class="sc-hoop" r="13"/>', i)).join(''),

  // 音が鳴る → 名前を当てる
  pitch: (name) => '<path class="sc-tone" d="M12 21H19L28 13V39L19 31H12Z"/>'
    + ['M33 20Q38 26 33 32', 'M39 16Q47 26 39 36', 'M45 12Q56 26 45 40'].map((d, i) => `<path class="sc-wave" style="--i:${i}" d="${d}"/>`).join('')
    + '<circle class="sc-key" cx="80" cy="26" r="16"/>'
    + `<g class="sc-ask">${word(80, 32.5, '？', 18)}</g><g class="sc-reply">${word(80, 32, name(7), 16)}</g>`,

  // 2 つの音が順に鳴る → 隔たりを答える（ファ → ド = 5 度）
  interval: () => staff() + clef() + at(42, y(2), 'sc-show sc-tone', HEAD, 0) + at(60, y(6), 'sc-show sc-tone', HEAD, 1)
    + '<g class="sc-show" style="--i:2"><path class="sc-arrow" d="M46.5 29L55 23.3M50.6 23.2L55.4 23L53.4 27.4"/></g>'
    + `<g class="sc-show" style="--i:3"><rect class="sc-key" x="71" y="14" width="29" height="24" rx="7"/>${word(85.5, 30.5, '5度', 12)}</g>`,

  // 3 つの音が重なって鳴る → 種類を答える（ミに♭が付くとマイナー）
  chord: () => {
    const top = 20;
    return staff(top) + clef(top) + `<path class="sc-staff sc-ledger" d="M45 ${y(10, top)}H61"/>`
      + [6, 8, 10].map((p, i) => at(53, y(p, top), 'sc-ring', `<circle class="sc-halo" r="6"/>${HEAD}`, i)).join('')
      + '<rect class="sc-key" x="70" y="13" width="30" height="26" rx="7"/>'
      + `<g class="sc-turn2" style="--i:0">${word(85, 31, 'C')}</g>`
      + `<g class="sc-turn2" style="--i:1"><path class="sc-tone" d="${glyphPath('accidentalFlat', 40, y(8, top), PT)}"/>${word(85, 31, 'Cm')}</g>`;
  },

  // 針が揺れて、真ん中に合うと緑になる
  tuner: () => {
    const tick = (deg, r1, r2) => { const a = (deg * Math.PI) / 180; return `M${(52 + r1 * Math.sin(a)).toFixed(1)} ${(47 - r1 * Math.cos(a)).toFixed(1)}L${(52 + r2 * Math.sin(a)).toFixed(1)} ${(47 - r2 * Math.cos(a)).toFixed(1)}`; };
    return `<path class="sc-ticks" d="${[-60, -45, -30, -15, 15, 30, 45, 60].map((d) => tick(d, 34, 39)).join('')}"/>`
      + `<path class="sc-mid" d="${tick(0, 32, 41)}"/><path class="sc-mid sc-ok" d="${tick(0, 32, 41)}"/>`
      + `<g transform="translate(52 47)"><g class="sc-needle"><path d="M0 0V-31"/></g><circle class="sc-tone" r="3.6"/></g>`;
  },

  // 流れる音の帯を、声の線がなぞる
  sing: () => [[5, 32, 24], [32, 21, 22], [57, 10, 20], [80, 21, 20]].map(([x, top, w]) => `<rect class="sc-lane" x="${x}" y="${top}" width="${w}" height="10" rx="5"/>`).join('')
    + '<path class="sc-voice" pathLength="100" d="M6 41C9 37 11 35 15 37S24 38 28 37S33 27 37 26S46 27 51 26S58 16 62 15S70 16 74 15S80 25 84 26S93 25 98 26"/>',
};

/** ゲーム id の絵（SVG の文字列）。naming = 音名の呼び方の設定 */
export function scene(id, naming) {
  const name = (pc) => chromaName(pc, naming);
  return `<svg viewBox="0 0 104 52" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${DRAW[id](name)}</svg>`;
}
