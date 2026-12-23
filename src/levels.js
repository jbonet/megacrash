// The maps. The approach road runs from z = length down to the crash zone around the origin; every map has its own road plan.
import * as L from './looks.js';
import { rng, lerp, smooth } from './gfx.js';

const CITY = ['sedan', 'hatch', 'taxi', 'estate', 'van', 'sports', 'police', 'bus', 'suv', 'truck', 'pickup', 'ambulance'];
const HEAVY = ['truck', 'tanker', 'bus', 'van', 'pickup', 'truck'];
const SMALL = ['sedan', 'hatch', 'taxi', 'pickup', 'sports', 'estate', 'suv'];
const LOCAL = ['sedan', 'hatch', 'estate', 'van', 'suv', 'sports', 'pickup', 'sedan', 'hatch', 'estate', 'van', 'bus'];

const NEWYORK = ['deli', 'brownstone', 'midwest', 'deli', 'cork', 'office1', 'walkup', 'brownstone'];
const FRANCE = ['troyes', 'lemans', 'bourges', 'mons', 'troyesrow', 'angers1', 'angers2', 'bordeaux', 'lemans2', 'moncontour', 'nivelles', 'nivelles8', 'nivelles9'];
const BLOCKS = ['office2', 'office3', 'office5', 'office6', 'office7'];

/** Points along an arc, for ring roads and sweeping bends. */
const arc = (cx, cz, r, a0, a1, n = 9) => Array.from({ length: n }, (_, i) => { const a = lerp(a0, a1, i / (n - 1)); return [cx + Math.cos(a) * r, cz + Math.sin(a) * r]; });
const PI = Math.PI;

export const LEVELS = [
  {
    // Broadway: a slanted avenue and a fork around a flatiron block, five streets in one junction.
    id: 'downtown', name: 'Rush Hour Row', blurb: 'Five streets, one junction, five past five. The avenue splits around the clock tower.',
    theme: 'city', seed: 11, length: 280, end: -10, over: -42, city: true, relief: 'flat', hills: 0, peaks: 0, targets: [20e6, 50e6, 120e6], breaker: 5,
    height: [[42, 0], [120, 6], [190, 3], [280, 12]], kit: [...NEWYORK, 'ward'], back: [...BLOCKS, 'hirise', 'office4', 'csd'],
    roads(w) {
      this.cross = w.road([[-520, 118], [-190, 44], [-70, 15], [0, 0], [70, -13], [190, -40], [520, -112]], { half: 8.4, lanes: [2, 2], gap: 14 });
      this.left = w.road([[-1, -4], [-20, -44], [-62, -118], [-180, -330], [-330, -600]], { half: 6.6, lanes: [2, 1], line: 'yellow', phase: 'z' });
      this.right = w.road([[1, -4], [27, -46], [70, -116], [170, -300], [300, -600]], { half: 6.6, lanes: [2, 1], phase: 'z' });
      this.in = w.road([[-330, -600], [-180, -330], [-62, -118], [-22, -44], [-8, -12], [-4.2, 22], [-4, 60], [-4, 420]], { path: true, phase: 'z' });
    },
    build(w) {
      w.flow(this.cross, { signals: true, speed: 14, types: CITY });
      w.lane(this.in, 0, 1, { signals: true, types: SMALL, gap: 34, lift: 0.1 });
      w.building('ward', 1, -84, 0.03);
      w.street(w.main, NEWYORK, { from: 90, to: w.main.len - 14 }); w.street(this.cross, NEWYORK, { from: 300, to: 780 }); w.street(this.left, NEWYORK, { from: 26, to: 330 }); w.street(this.right, NEWYORK, { from: 26, to: 330 });
      w.backdrop(NEWYORK, 26, 34, 120); w.backdrop([...BLOCKS.slice(0, 3), 'office6', 'office7', 'office5'], 44, 90, 330); w.backdrop(['hirise', 'office4', 'csd'], 16, 150, 420);
      w.furnish(w.main, { from: 320, to: w.main.len - 12 }); w.furnish(this.cross, { from: 380, to: 700 }); w.furnish(this.left, { from: 14, to: 170 }); w.furnish(this.right, { from: 14, to: 170 });
      w.signals([[11, 12, 0], [-11, 16, PI / 2], [-14, -12, PI], [15, -14, -PI / 2]]);
      w.boost(232, 4); w.boost(172, -3); w.boost(112, 4);
      w.loot(50000, -18, 2, 5); w.loot('x2', 17, 5, -9); w.loot(150000, 0, 6, -26); w.loot('x4', -23, 9, -11);
    },
  },
  {
    // An old French town: a roundabout with an oak in the middle and five narrow streets.
    id: 'roundabout', name: 'Rond-Point Panic', blurb: 'Priority to the right, unless you are doing 260. Half-timbered houses fold like cards.',
    theme: 'town', seed: 7, length: 300, end: 19, over: -46, lamp: 'classic', hills: 10, targets: [12e6, 35e6, 90e6], breaker: 5, peaks: 120, paved: (x, z) => Math.hypot(x, z) < 118 && z < 104 && Math.hypot(x, z) > 12.6,
    curve: [[95, 0], [205, -26], [300, 6]], height: [[42, 0], [150, 9], [300, 24]], kit: [...FRANCE, 'market'], back: ['house'],
    roads(w) {
      this.ring = w.road(arc(0, 0, 18, 0, PI * 2, 25), { half: 4.6, lanes: [1, 0], line: 'none', step: 1.6 });
      this.west = w.road([[-600, -140], [-260, -92], [-110, -34], [-50, -9], [-19, -3]], { half: 5.4, lanes: [1, 1], line: 'white' });
      this.east = w.road([[19, -2], [52, 4], [120, 34], [270, 92], [600, 120]], { half: 5.4, lanes: [1, 1], line: 'white' });
      this.nw = w.road([[-10, -17], [-28, -52], [-40, -118], [-120, -300], [-190, -600]], { half: 4.6, lanes: [1, 1], line: 'white' });
      this.ne = w.road([[12, -15], [40, -50], [98, -104], [240, -210], [600, -380]], { half: 4.6, lanes: [1, 1], line: 'white' });
      this.we = w.road([[-600, -137.4], [-260, -89.4], [-110, -31.4], [-50, -6.4], [-27, 1], [-17, 9], [0, 18.4], [17, 9], [27, 0], [52, 6.6], [120, 36.6], [270, 94.6], [600, 122.6]], { path: true });
      this.ew = w.road([[600, 117.4], [270, 89.4], [120, 31.4], [52, 1.4], [28, -5], [17, -10], [0, -18.4], [-17, -9], [-28, -8], [-50, -11.6], [-110, -36.6], [-260, -94.6], [-600, -142.6]], { path: true });
    },
    build(w) {
      for (const p of [this.we, this.ew]) w.lane(p, 0, 1, { speed: 12, gap: 9, types: LOCAL });
      this.nw.phase = this.ne.phase = 'wait'; w.lane(this.nw, 2.3, -1, { stop: this.nw.len - 14, types: SMALL, gap: 16, speed: 9, signals: true }); w.lane(this.ne, 2.3, -1, { stop: this.ne.len - 14, types: SMALL, gap: 16, speed: 9, signals: true });
      w.tree(0, 0, 'oak1', -99); for (let a = 0; a < 6.2; a += 0.42) w.prop(Math.round(a * 10) % 3 ? 'planter' : 'fern', Math.cos(a) * 10.5, Math.sin(a) * 10.5, -a + PI / 2); for (const a of [0.7, 2.6, 4.4]) w.prop('bench', Math.cos(a) * 7, Math.sin(a) * 7, -a - PI / 2);
      w.building('market', 9, -78, 0.06);
      for (const r of [this.west, this.east, this.nw, this.ne]) w.street(r, FRANCE, { from: r === this.west ? 420 : 9, to: r === this.west ? r.len - 9 : 170, back: 3.4 });
      w.street(w.main, FRANCE, { from: w.main.len - 88, to: w.main.len - 5, back: 3.4 }); w.backdrop(['house', 'lemans', 'nivelles', 'troyes', 'nivelles8'], 34, 62, 230);
      w.furnish(w.main, { from: w.main.len - 90, to: w.main.len - 6, cars: 0.3 }); for (const r of [this.west, this.east]) w.furnish(r, { from: r === this.west ? 440 : 10, to: r === this.west ? r.len - 10 : 160, cars: 0 });
      w.wires(290, 120, -1); w.chevrons(); w.grow({ trees: 620 });
      w.boost(248, 0); w.boost(190, 4); w.boost(130, -4); w.boost(84, 3);
      w.loot(100000, 0, 6, 0); w.loot('x2', -22, 3, 8); w.loot(200000, 24, 3, -9); w.loot('x4', 0, 7, -26);
    },
  },
  {
    // Cliff road that dives to a fishing harbour and ends at the sea wall.
    id: 'coast', name: 'Last Light Coast', blurb: 'Down the cliff road into the sun. At the bottom there is a sea wall, a lighthouse and a queue.',
    theme: 'coast', seed: 29, length: 420, end: 6, over: -28, relief: 'coast', side: 1, sea: -9, pad: 46, fall: 190, bank: 13, targets: [12e6, 35e6, 90e6], breaker: 5, peaks: 210, cap: 400,
    curve: [[70, 0], [150, 26], [245, -30], [335, 24], [420, 0]], height: [[42, 0], [130, 12], [420, 58]], horizon: (x, z) => smooth((-x + z * 0.25 - 120) / 900), lamp: 'classic',
    kit: ['lighthouse', 'moncontour', 'lemans2', 'angers1', 'lemans', 'nivelles8', 'nivellescorner', 'troyes'], extra: ['cliff1', 'cliff2', 'cliff3', 'coastrocks'], paved: (x, z) => Math.hypot(x, z * 1.4) < 74 && z < 40,
    roads(w) {
      this.front = w.road([[-600, 250], [-330, 92], [-180, 8], [-84, -14], [0, -6], [70, -12], [128, -44], [160, -120], [150, -220]], { half: 7, lanes: [2, 2], line: 'white', gap: 13 });
    },
    build(w) {
      w.flow(this.front, { speed: 14, types: LOCAL });
      for (let x = -78; x <= 96; x += 1.56) { const z = (x < 0 ? -20 - Math.max(0, -x - 30) * 0.16 : -21 - Math.max(0, x - 40) * 0.42), y = w.ground(x, z); if (Math.random() < 0.97) w.prop('jersey', x, z, 0.02, y); }
      w.building('lighthouse', 31, -38, 0.4); w.street(this.front, ['moncontour', 'lemans2', 'angers1', 'lemans', 'nivelles8', 'nivellescorner', 'troyes'], { from: 500, to: 890, sides: [1], back: 3.4 });
      w.building('troyes', -36, -36, 0.2, { force: false }); w.building('moncontour', -66, -44, -0.2, { force: false });
      w.furnish(this.front, { from: 520, to: 860, cars: 0.25 }); w.rails(400, 78); w.wires(410, 70, -1); w.chevrons();
      w.cutting(400, 96, -1, ['cliff1', 'cliff2', 'cliff2']); for (const [x, z, k, a] of [[92, -96, 3.4, 0.4], [142, -178, 5, 2], [-86, -128, 3.6, 1], [186, 60, 4.4, 3], [240, -60, 5.5, 5]]) w.put('cliff2', x, -13, z, a, k); for (const [x, z, a] of [[70, -84, 0.3], [-64, -92, 2.6]]) w.put('coastrocks', x, -9.6, z, a, 0.9);
      w.crags(260); w.grow({ trees: 420, bushes: 720, rocks: 170 });
      w.boost(372, 0); w.boost(300, 4); w.boost(226, -4); w.boost(160, 4); w.boost(104, 0);
      w.loot(100000, 12, 2.5, -8); w.loot('x2', -20, 3, -10); w.loot(250000, 30, 8, -26); w.loot('x4', 0, 5, -16);
    },
  },
  {
    id: 'canyon', name: 'Dead Drop Canyon', blurb: 'The bridge is out. Aim the fall at the tanker convoy on the bend below.',
    theme: 'canyon', seed: 37, length: 340, end: 58, over: -74, relief: 'mesa', hills: 52, targets: [30e6, 70e6, 170e6], breaker: 5, bank: 20, peaks: 260, pad: 84,
    curve: [[125, 0], [215, -26], [300, 12], [340, 12]], height: [[86, 0], [94, 24, 'line'], [104, 23], [160, 26], [340, 44]], lip: 96, resume: 57,
    kit: ['western', 'desert', 'oldstore', 'roadshop', 'silos', 'derelict'], extra: ['cliff1', 'cliff2'],
    roads(w) {
      this.bend = w.road([[-620, 330], [-260, 150], [-110, 52], [-46, 12], [0, 0], [50, 6], [112, 40], [250, 150], [600, 300]], { half: 8, lanes: [2, 2], gap: 15 });
      this.track = w.road([[-600, -330], [-240, -120], [-90, -52], [0, -40], [110, -62], [300, -150], [600, -260]], { half: 4.4, lanes: [1, 1], line: 'white', edge: false });
    },
    build(w) {
      w.flow(this.bend, { speed: 17, types: HEAVY }); w.flow(this.track, { speed: 12, types: SMALL, gap: 22 });
      w.rails(340, 100); w.ramp(0, 102, 13, 11, 1.4); w.cutting(330, 112, -1, ['cliff1', 'cliff2']); w.cutting(300, 112, 1, ['cliff1', 'cliff2'], 9);
      w.gasStation(-24, -20); w.building('oldstore', 24, -22, 0.1); w.building('roadshop', 40, 34, PI + 0.5); w.building('western', -30, 26, 2.5); w.building('desert', -62, 0, 1.2); w.building('silos', 58, -26, 0.3); w.building('derelict', -4, -72, 0.1); w.building('western', 74, 2, -1); w.building('desert', -44, -72, 0.4);
      w.waterTower(16, -24); w.waterTower(-38, 40); w.wires(330, 110, 1); w.billboard(-16, 36, 2, 0.3); w.billboard(40, 118, 1, -0.4);
      w.props(L.barrel, [[-14, -15], [-16, -14], [-15, -16], [30, -12], [31, -13], [12, 15], [13, 16]]); for (const x of [-30, -27, 33, 36]) w.prop('tyre', x, 14);
      w.grow({ trees: 90, bushes: 520, rocks: 330 });
      w.boost(290, 0); w.boost(235, 4); w.boost(180, -4); w.boost(130, 0);
      w.loot('x2', 0, 3, -13); w.loot(100000, -20, 3, 4); w.loot(250000, 23, 6, 8); w.loot('x4', 0, 9, -38);
    },
  },
  {
    // Docks: a T-junction on the quay, with a goods line slicing across the approach.
    id: 'harbor', name: 'Container Carnage', blurb: 'Beat the goods train over the crossing, then take the quayside by storm.',
    theme: 'port', seed: 51, length: 300, end: 4, over: -44, relief: 'dock', hills: 1.5, sea: -3.4, targets: [45e6, 90e6, 200e6], breaker: 5, peaks: 60, paved: (x, z) => Math.abs(x) < 230 && z < 70,
    curve: [[62, 0], [140, -24], [225, 20], [300, 0]], height: [[42, 0], [150, 5], [300, 2]], kit: ['factory', 'sawtooth', 'derelict', 'silos', 'silos2', 'crane', 'depot', 'mons'], back: ['factory', 'sawtooth', 'office3'],
    roads(w) {
      this.quay = w.road([[-600, -96], [-300, -52], [-130, -8], [0, -4], [120, -14], [260, 40], [600, 90]], { half: 8.2, lanes: [2, 2], line: 'white', gap: 13 });
      this.rail = w.road([[-600, 250], [-260, 116], [-90, 52], [0, 30], [110, 8], [220, -34], [420, -190], [560, -400]], { half: 2.2, rail: true, lanes: [1, 0], line: 'none' });
    },
    build(w) {
      w.quayside(-65); w.flow(this.quay, { speed: 13, types: HEAVY }); w.lane(this.rail, 0, 1, { train: { n: 11, gap: 240, meet: 7.4 }, speed: 13, types: ['wagon'], lift: 0.3 });
      w.building('crane', 26, -44, 0.5); w.building('crane', -52, -48, -0.4); w.building('silos', -22, -42, 1.2); w.building('silos2', 60, -46, 0.2);
      w.building('factory', -50, 19, PI * 1.03); w.building('derelict', 40, 44, -1.5); w.building('depot', 42, 82, -1.6, { force: false }); w.street(this.quay, ['factory', 'sawtooth', 'derelict', 'mons'], { from: 300, to: 900, sides: [1], back: 6 });
      w.containers(4, -27, 4, 3); w.containers(-6, -40, 4, 4); w.containers(25, 14.5, 3, 3, 0.1); w.containers(-24, 17, 2, 2, 0.1); w.containers(78, -34, 5, 4, 0.1); w.containers(-86, -36, 5, 4, -0.1); w.props(L.fuelTank, [[-78, 14], [-87, 16], [62, 4], [70, 3]]);
      w.props(L.barrel, [[13, 9], [14, 10], [-15, 8], [-13, -16], [12, -17], [13, -18]]); for (let i = 0; i < 16; i++) w.prop(w.rand.pick(['crate2', 'carton', 'tyre', 'bag', 'jersey']), w.rand.range(-34, 34), w.rand.range(-24, -16), w.rand() * 6);
      w.backdrop(['factory', 'sawtooth', 'office3'], 16, 110, 330, true); w.rails(290, 96, { tall: true }); w.furnish(this.quay, { from: 460, to: 760, cars: 0.35, busy: 0.3, types: ['van', 'pickup', 'truck'] }); w.wires(290, 90, -1); w.grow({ trees: 160, bushes: 360, rocks: 30 });
      w.boost(244, 0); w.boost(184, 4); w.boost(124, -4); w.boost(78, 3);
      w.loot(100000, 16, 2, -4); w.loot('x2', -15, 5, -14); w.loot(300000, 4, 11, -28); w.loot('x4', 0, 10, -36);
    },
  },
  {
    // Interchange: a slanted six-lane motorway with a curved flyover on top.
    id: 'overpass', name: 'Overpass Overkill', blurb: 'Take the ramp and land on the flyover, or stay low and kick its legs out.',
    theme: 'bypass', seed: 23, length: 310, over: -104, tunnel: -104, targets: [30e6, 70e6, 160e6], breaker: 6, hills: 16, peaks: 240, bank: 22, pad: 80,
    curve: [[60, 0], [190, 26], [310, 0]], height: [[42, 0], [310, 18]], extra: ['cliff1', 'cliff2'], kit: ['office3', 'office6', 'towerblock', 'soviet', 'sawtooth', 'depot'],
    roads(w) {
      this.way = w.road([[-640, -330], [-300, -120], [-120, -40], [0, 2], [120, 46], [300, 130], [640, 330]], { half: 12.4, lanes: [3, 3], line: 'white', speed: 19, gap: 18 });
      this.fly = w.road([[-600, 190, 8], [-300, 60, 8], [-140, -14, 8], [-50, -42, 8.4], [30, -46, 8.4], [120, -28, 8], [260, 10, 8], [600, 60, 8]], { half: 5.6, lanes: [1, 1], line: 'white', deck: true, speed: 15, gap: 15 });
    },
    build(w) {
      w.flow(this.way, { types: CITY }); const span = w.viaduct(this.fly); w.flow(this.fly, { types: [...HEAVY, 'taxi', 'sedan'], deck: w.sim.hollow(span), lift: 0.16 });
      w.ramp(4, 34, 7, 20, 5.4); w.rails(310, 88); w.furnish(w.main, { from: 330, to: w.main.len - 700, lamps: 36, cars: 0, busy: 0.01 }); w.furnish(this.way, { from: 560, to: 900, lamps: 38, cars: 0, busy: 0.01 });
      w.building('soviet', -34, 34, 1.9); w.building('towerblock', 40, -14, -0.4); w.building('office6', -46, 74, 2); w.building('depot', 44, 74, -1.4, { force: false }); w.building('office3', -62, -84, 0.5, { force: false }); w.building('towerblock', 58, -74, -0.2, { force: false }); w.building('sawtooth', 110, -84, 0.2, { force: false });
      w.billboard(-22, 66, 0, 0.3); w.billboard(22, 62, 1, -0.3); w.cones([[-12, 30], [-12, 26], [-12, 22], [12, 30], [12, 34], [12, 38]]); for (let i = 0; i < 9; i++) w.prop('jersey', 13 + i * 1.6, -22 + i * 0.6, -0.35); w.props(L.barrel, [[-14, -24], [-15, -25], [15, -30], [14, -31]]);
      w.wires(300, 100, -1); w.chevrons(); w.grow({ trees: 700, bushes: 520 });
      w.boost(258, 0); w.boost(198, 5); w.boost(138, -4); w.boost(84, 4);
      w.loot(100000, 10, 2, 6); w.loot('x2', -14, 11, -43); w.loot(250000, 24, 12, -45); w.loot('x4', 0, 4, -58);
    },
  },
  {
    // Staggered crossroads under a slanted railway viaduct; the avenue bends away behind it.
    id: 'midnight', name: 'Midnight Express', blurb: 'Dive under the railway. There is a train on top of it. For now.',
    theme: 'night', seed: 64, length: 300, over: -66, city: true, relief: 'flat', hills: 0, peaks: 0, targets: [35e6, 80e6, 180e6], breaker: 6,
    curve: [[-600, -330], [-60, -26], [-14, 0], [300, 0]], height: [[42, 0], [110, 10], [190, 8], [300, 24]], kit: ['deli', 'brownstone', 'cork', 'towerblock', 'office2', 'midwest', 'walkup', 'office6'], back: ['hirise', 'csd', 'office4', 'office7'],
    roads(w) {
      this.cross = w.road([[-600, 60], [-240, 34], [-90, 18], [-26, 14], [26, -4], [90, -10], [240, -4], [600, 40]], { half: 8, lanes: [2, 2], gap: 14 });
      this.rail = w.road([[-600, -240, 8], [-260, -120, 8], [-110, -62, 8], [0, -32, 8], [120, -36, 8], [280, -84, 8], [600, -220, 8]], { half: 2.6, rail: true, deck: true, lanes: [1, 0], line: 'none' });
    },
    build(w) {
      w.flow(this.cross, { signals: true, types: CITY }); const span = w.viaduct(this.rail, { w: 6.4, rail: true, label: 'RAILWAY COLLAPSE!', span: 19 }); w.lane(this.rail, 0, 1, { train: { n: 11, gap: 110, meet: 2.5 }, speed: 11, types: ['wagon'], deck: w.sim.hollow(span), lift: 0.34 });
      w.building('office6', 14, -74, -0.1); w.street(w.main, ['deli', 'brownstone', 'cork', 'midwest', 'walkup'], { from: 90, to: w.main.len - 100 }); w.street(this.cross, ['deli', 'brownstone', 'cork', 'towerblock', 'office2', 'walkup'], { from: 340, to: 900 });
      w.backdrop(['office2', 'towerblock', 'midwest', 'office7'], 26, 90, 330); w.backdrop(['hirise', 'csd', 'office4'], 16, 150, 420);
      w.furnish(w.main, { from: 320, to: w.main.len - 560 }); w.furnish(this.cross, { from: 440, to: 780 }); w.signals([[11, 10, 0], [-11, 28, PI / 2], [-12, 0, PI], [12, -18, -PI / 2]]);
      w.props(L.barrel, [[12, -20], [-12, -14], [13, -21], [-13, -15]]); w.boost(255, 4); w.boost(200, -3); w.boost(150, 4); w.boost(95, -4);
      w.loot('x2', 14, 2.5, 4); w.loot(150000, -17, 5, 12); w.loot(300000, 0, 11, -32); w.loot('x4', -6, 4, -46);
    },
  },
];

const A = ['Mayhem', 'Fender', 'Whiplash', 'Bumper', 'Hubcap', 'Airbag', 'Deductible', 'Skidmark'];
const B = ['Junction', 'Heights', 'Plaza', 'Boulevard', 'Crossing', 'Bypass', 'Gardens', 'Parkway'];

/** A brand new map from a seed: any road plan with any landscape. */
export function randomLevel(seed = Math.floor(Math.random() * 1e6)) {
  const r = rng(seed), theme = r.pick(['city', 'town', 'coast', 'canyon', 'port', 'bypass', 'night', 'snow', 'snow']), plan = r.pick(['skew', 'tee', 'fork', 'stagger', 'sweep']);
  const urban = theme === 'city' || theme === 'night', length = r.int(27, 36) * 10, bend = r.range(12, 30) * r.pick([-1, 1]), top = r.range(8, 34), tilt = r.range(-0.75, 0.75), lanes = r.int(1, 3), half = lanes * 3.9 + 0.8, flip = r.pick([-1, 1]);
  const deck = plan !== 'tee' && r() < 0.5, rail = r() < 0.5, ends = plan === 'tee' || plan === 'fork';
  const homes = { city: NEWYORK, night: ['deli', 'brownstone', 'cork', 'towerblock', 'office2', 'walkup'], town: FRANCE.slice(0, 9), snow: ['nivelles', 'nivelles9', 'mons', 'angers1', 'bourges', 'troyesrow'], coast: ['moncontour', 'lemans', 'lemans2', 'angers1', 'troyes', 'nivelles8'], canyon: ['western', 'desert', 'oldstore', 'roadshop'], port: ['factory', 'sawtooth', 'derelict', 'mons', 'silos'], bypass: ['office3', 'office6', 'soviet', 'towerblock', 'depot'] }[theme];
  const mark = r.pick({ city: ['ward', 'market'], night: ['ward', 'csd'], town: ['market', 'lighthouse'], snow: ['market'], coast: ['lighthouse'], canyon: ['silos', 'derelict'], port: ['crane', 'silos2'], bypass: ['depot', 'towerblock'] }[theme]);
  const far = urban ? ['office3', 'hirise', 'csd'] : [];
  return {
    id: 'random', name: `${r.pick(A)} ${r.pick(B)}`, blurb: `Map #${seed}. Never the same twice, but you can replay this one.`, theme, seed, length, city: urban, end: ends ? -4 : undefined, over: ends ? -half - 24 : -92, relief: urban || theme === 'port' ? 'flat' : theme === 'canyon' ? 'mesa' : 'hills',
    hills: urban ? 0 : theme === 'canyon' ? 44 : r.range(9, 20), peaks: urban ? 0 : r.range(120, 300), targets: [16e6, 45e6, 110e6], breaker: r.int(4, 6), lamp: ['town', 'coast', 'snow'].includes(theme) ? 'classic' : undefined,
    curve: urban ? [[0, 0]] : [...(ends ? [] : [[-600, bend * 9], [-46, 0]]), [64, 0], [64 + (length - 64) / 2, bend], [length, 0]], height: [[42, 0], [r.range(110, 160), r.range(2, top)], [length, top]], kit: [...homes, mark], back: far, paved: urban ? undefined : (x, z) => Math.hypot(x, z) < 70 && z < 50,
    roads(w) {
      const a = Math.tan(tilt * 0.75), y = (x) => x * a, o = { half, lanes: [lanes, lanes], line: r.pick(['yellow', 'white']), speed: r.range(12, 18), gap: 8 + lanes * 3 };
      if (plan === 'stagger') { const s = 10 * flip; this.cross = w.road([[-600, y(-600) + s], [-120, y(-60) + s], [-44, s * 0.9], [44, -s * 0.9], [120, y(60) - s], [600, y(600) - s]], o); }
      else if (plan === 'sweep') { const c = flip * r.range(0.0012, 0.0024), q = (x) => y(x) * 0.6 + c * x * x; this.cross = w.road([-600, -300, -140, -60, 0, 60, 140, 300, 600].map((x) => [x, Math.max(-420, Math.min(420, q(x)))]), o); }
      else this.cross = w.road([[-600, y(-600)], [-200, y(-200)], [0, 0], [200, y(200) * 0.8], [600, y(600) * 0.6]], o);
      if (plan === 'fork') { this.arms = [-1, 1].map((s) => w.road([[s, -5], [s * 24, -48], [s * 66, -118], [s * 190, -340], [s * 330, -600]], { half: 6, lanes: [1, 1], phase: 'z' })); }
      if (deck) { const z = -half - r.range(20, 28), b = r.range(-0.35, 0.35); this.over2 = w.road([[-600, z - 600 * b, 8], [-200, z - 200 * b, 8], [-60, z - 40 * b, 8], [60, z + 40 * b, 8], [200, z + 200 * b, 8], [600, z + 600 * b, 8]], { half: rail ? 2.6 : 5.4, deck: true, rail, lanes: rail ? [1, 0] : [1, 1], line: rail ? 'none' : 'white', gap: 15 }); }
    },
    build(w) {
      w.flow(this.cross, { types: r.pick([CITY, HEAVY, LOCAL]) });
      if (this.over2) { const s = w.viaduct(this.over2, { w: rail ? 6.4 : undefined, rail }); w.flow(this.over2, rail ? { train: { n: 11, gap: 110, meet: 2.5 }, speed: 11, types: ['wagon'], deck: w.sim.hollow(s), lift: 0.34 } : { types: CITY, deck: w.sim.hollow(s), lift: 0.16 }); w.loot(r.int(4, 8) * 50000, r.pick([-10, 0, 10]), 12, -half - 24); }
      else w.loot(r.int(2, 6) * 50000, 0, 6, -half - 14);
      w.building(mark, plan === 'fork' ? 0 : flip * 28, -half - (plan === 'fork' ? 66 : 52), 0, { force: plan === 'fork' });
      const mid = this.cross.len / 2; w.street(this.cross, homes, { from: mid - 190, to: mid + 190, back: 4 }); w.street(w.main, homes, { from: urban ? 90 : w.main.len - (ends ? 110 : 710), to: ends ? w.main.len - 10 : w.main.len - (urban ? 330 : 500), back: 4 }); for (const a of this.arms || []) w.street(a, homes, { from: 20, to: 220 });
      w.backdrop(homes, urban ? 30 : 16, 80, 260); if (urban) w.backdrop(far, 18, 150, 420); if (r() < 0.45) { const x = flip * -26; if (w.free(x, half + 20, 12, 11, 0)) w.gasStation(x, half + 20); }
      w.furnish(this.cross, { from: mid - 150, to: mid + 150, cars: 0.35 }); if (urban) w.furnish(w.main, { from: 320, to: w.main.len - (ends ? 12 : 600) }); else { w.rails(length, 90 + half); w.wires(length - 8, 100, flip); w.chevrons(); w.grow({ trees: 320, bushes: 460, rocks: 120 }); }
      if (r() < 0.5) w.ramp(4, half + 24, 7, 15, r.range(1.3, 1.8)); w.props(L.barrel, Array.from({ length: 5 }, () => [r.pick([-1, 1]) * r.range(12, 18), r.pick([-1, 1]) * (half + r.range(4, 7))]));
      for (let z = 95; z < length - 30; z += r.range(42, 60)) w.boost(z, r.pick([-4, 0, 4]));
      w.loot('x2', r.pick([-15, 15]), r.range(2, 6), r.range(-half, half)); w.loot(r.int(1, 4) * 50000, r.range(-20, 20), 2.5, 0); w.loot('x4', r.range(-8, 8), r.range(3, 9), -half - 10);
    },
  };
}
