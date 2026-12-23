// Destructible pieces. tough: impulse (tonne*m/s) needed to knock one loose; m: tonnes; usd: payout.
import { box, cyl, merge, flat, S, DARK } from './gfx.js';

const memo = new Map();
const once = (key, make) => { if (!memo.has(key)) memo.set(key, { key, ...make() }); return memo.get(key); };
const conc = (k = 1, o) => S('concrete', [.42 * k, .4 * k, .37 * k], o), tinted = (layer, k = 1) => S(layer, [k, k, k], { t: 1 });
const FRAME = flat([.05, .052, .056], .45, .3), GALV = flat([.36, .38, .4], .5, .8), YELLOW = S('metal', [.62, .36, .02], { r: .9 }), RED = S('metal', [.42, .03, .02], { r: .9 });

export const container = once('container', () => ({
  half: [1.4, 1.4, 3.4], m: 6, tough: 7, usd: 24000, shatter: 0,
  geo() {
    const p = [box(2.64, 2.6, 6.6, tinted('container'))], c = tinted('container', .8);
    for (const x of [-1, 1]) for (const y of [-1, 1]) p.push(box(.16, .16, 6.8, c, x * 1.32, y * 1.32, 0)); for (const x of [-1, 1]) for (const z of [-1, 1]) p.push(box(.18, 2.8, .18, c, x * 1.31, 0, z * 3.31)); for (const y of [-1, 1]) for (const z of [-1, 1]) p.push(box(2.8, .16, .16, c, 0, y * 1.32, z * 3.32));
    for (const x of [-.9, -.35, .35, .9]) p.push(cyl(.03, .03, 2.5, GALV, x, 0, 3.38, 'y', 6)); p.push(box(.03, 2.5, .03, DARK, 0, 0, 3.33));
    return merge(p);
  },
}));
export const barrel = once('barrel', () => ({ half: [.3, .45, .3], m: .2, tough: .6, usd: 4000, blast: [7, 9, .5], geo: () => merge([cyl(.29, .29, .88, RED, 0, 0, 0, 'y', 18), ...[-.44, -.15, .15, .44].map((y) => cyl(.305, .305, .025, RED, 0, y, 0, 'y', 18)), cyl(.26, .26, .02, GALV, 0, .44, 0, 'y', 18), box(.02, .24, .24, flat([.8, .5, .02], .6), .29, 0, 0, { rx: .78 })]) }));
export const fuelTank = once('fuelTank', () => ({
  half: [3.4, 3.4, 3.4], m: 60, tough: 14, usd: 320000, blast: [23, 20, 1.2],
  geo() {
    const p = [cyl(3.35, 3.35, 6.2, S('metal', [.62, .62, .6], { r: .9 }), 0, -.3, 0, 'y', 36), cyl(.5, 3.38, .6, S('metal', [.55, .55, .53], { r: 1 }), 0, 3.1, 0, 'y', 36), ...[-2.3, -.3, 1.7].map((y) => cyl(3.37, 3.37, .05, S('metal', [.4, .4, .39]), 0, y, 0, 'y', 36)), cyl(3.37, 3.37, .5, RED, 0, 1, 0, 'y', 36)];
    for (const s of [-.28, .28]) p.push(box(.05, 6.6, .05, YELLOW, 3.5, 0, s)); for (let i = 0; i < 16; i++) p.push(box(.04, .04, .56, YELLOW, 3.5, -3 + i * .4, 0));
    for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; p.push(cyl(.03, .03, 1, YELLOW, Math.cos(a) * 3.2, 3.3, Math.sin(a) * 3.2, 'y', 6)); }
    return merge(p);
  },
}));
export const pump = once('pump', () => ({ half: [.45, 1.0, .35], m: .4, tough: 1.5, usd: 40000, blast: [11, 12, .7], geo: () => merge([box(.85, 1.9, .55, flat([.62, .63, .64], .35)), box(.88, .4, .58, RED, 0, .72, 0), box(.5, .34, .6, flat([.02, .03, .04], .1), 0, .3, 0), box(.3, .5, .62, DARK, 0, -.25, 0), cyl(.025, .025, 1.1, DARK, .47, -.1, 0, 'y', 6), box(1.1, .12, .8, conc(1), 0, -.95, 0)]) }));
export const post = (h) => once(`post${h}`, () => ({ half: [.3, h / 2, .3], m: .9, tough: 3, usd: 5000, geo: () => merge([box(.1, h, .36, GALV), box(.36, h, .05, GALV, 0, 0, .17), box(.36, h, .05, GALV, 0, 0, -.17), box(.8, .3, .8, conc(1), 0, -h / 2 + .15, 0)]) }));
export const canopy = once('canopy', () => ({ half: [7, .5, 5], m: 7, tough: 14, usd: 60000, shatter: 0, geo: () => merge([box(14, .8, 10, flat([.68, .69, .7], .45)), box(14.06, .3, 10.06, RED, 0, .1, 0), box(13.6, .04, 9.6, S('metal', [.6, .6, .6]), 0, -.41, 0), ...[-4, 0, 4].flatMap((x) => [-2.4, 2.4].map((z) => box(1.4, .03, .6, flat([4, 4, 3.8]), x, -.44, z)))]) }));

export const lamp = (night) => once(`lamp${night}`, () => ({ half: [.12, 3.6, .12], m: .18, tough: .8, usd: 3000, geo: () => merge([cyl(.055, .1, 7.2, GALV, 0, 0, 0, 'y', 10), cyl(.14, .16, .5, GALV, 0, -3.4, 0, 'y', 10), cyl(.035, .05, 1.8, GALV, .85, 3.62, 0, 'x', 8), box(.75, .08, .26, FRAME, 1.75, 3.62, 0), box(.6, .02, .2, night ? flat([22, 16, 9]) : flat([.8, .8, .78], .2), 1.75, 3.57, 0)]) }));
export const signal = once('signal', () => ({
  half: [.15, 3, .15], m: .35, tough: .8, usd: 12000,
  geo: () => merge([cyl(.08, .12, 6, GALV, 0, 0, 0, 'y', 10), cyl(.05, .07, 4.4, GALV, -2.1, 2.8, 0, 'x', 8), ...[-3.9, -1.9].flatMap((x) => [box(.36, 1.05, .26, FRAME, x, 2.6, 0), ...[[5, .3, .15], [.12, .08, .01], [.01, .1, .03]].flatMap((c, i) => [cyl(.12, .12, .3, i ? flat(c, .3) : flat(c), x, 2.93 - i * .33, 0, 'z', 14)])])]),
}));

const ADS = ['MOTORWAY INSURANCE', 'SLOW DOWN', 'BRAKES & TYRES'];
export const adTexture = (n) => (c, w, h) => {
  const g = c.createLinearGradient(0, 0, w, h); [['#0d1b2a', '#1f4e79'], ['#8a1111', '#3a0505'], ['#d8a013', '#a86b00']][n % 3].forEach((q, i) => g.addColorStop(i, q)); c.fillStyle = g; c.fillRect(0, 0, w, h);
  c.fillStyle = '#ffffff18'; c.beginPath(); c.arc(w * .85, h * .3, h * .7, 0, 7); c.fill(); c.fillStyle = '#fff'; c.font = '700 84px "Barlow Condensed", sans-serif'; c.fillText(ADS[n % 3], 50, h * .52, w - 100); c.font = '500 40px "Barlow Condensed", sans-serif'; c.fillText(['We have seen worse.', 'Somebody has to.', 'Next exit.'][n % 3], 52, h * .72);
};
export const billboard = (n) => once(`billboard${n}`, () => ({
  half: [5, 2.8, .3], m: 2.4, tough: 5, usd: 35000, shatter: 0, ad: n % 3,
  geo: () => merge([box(10, 5.6, .3, GALV), box(10.1, .15, .45, FRAME, 0, 2.75, 0), box(10.1, .15, .45, FRAME, 0, -2.75, 0), box(10, .05, .8, GALV, 0, -2.95, .5), ...[-3, 0, 3].map((x) => box(.3, .12, .5, FRAME, x, -2.8, .9))]),
}));
export const waterTower = once('waterTower', () => ({ half: [3.2, 3, 3.2], m: 40, tough: 18, usd: 150000, shatter: .3, geo: () => merge([cyl(3.2, 3.2, 4.4, S('metal', [.5, .55, .56], { r: 1 }), 0, 0, 0, 'y', 32), cyl(.2, 3.4, 1.5, S('metal', [.4, .44, .45]), 0, 2.9, 0, 'y', 32), cyl(3.24, 3.24, .08, S('metal', [.3, .33, .34]), 0, .9, 0, 'y', 32), cyl(3.7, 3.7, .08, GALV, 0, -2.1, 0, 'y', 32), cyl(3.2, .8, 1.1, S('metal', [.42, .46, .47]), 0, -2.7, 0, 'y', 32)]) }));

export const cone = once('cone', () => ({ half: [.2, .37, .2], m: .006, tough: .02, usd: 60, geo: () => merge([box(.4, .04, .4, flat([.02, .02, .022], .8), 0, -.35, 0), cyl(.035, .15, .7, flat([.75, .12, .015], .6), 0, .01, 0, 'y', 18), cyl(.083, .108, .13, flat([.7, .7, .68], .35), 0, .06, 0, 'y', 18), cyl(.052, .07, .09, flat([.7, .7, .68], .35), 0, .23, 0, 'y', 18)]) }));
export const chevron = (d) => once(`chevron${d}`, () => ({ half: [.42, .95, .06], m: .05, tough: .2, usd: 350, geo: () => { const p = [box(.07, 1.9, .07, GALV, 0, 0, -.04), box(.84, .84, .03, flat([.85, .5, .015], .45), 0, .52, .01), box(.8, .8, .032, flat([.85, .5, .015], .45), 0, .52, .011)]; for (const s of [-1, 1]) p.push(box(.17, .5, .012, flat([.012, .012, .014], .5), 0, .52 + s * .165, .032, { rz: s * d * -.72 })); return merge(p); } }));
