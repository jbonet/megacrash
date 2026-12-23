<img src="assets/icon.svg" width="64" height="64" alt="">

# Megacrash

A realistic 3D crash game for the browser, inspired by Burnout 3's Crash mode. Race down the approach road, grab speed bolts, plough into live traffic and run up the biggest repair bill you can.

**[Play it in your browser](https://jbonet.github.io/megacrash/)**

```sh
npm install
npm run dev      # play at the URL it prints
npm run build    # static site in dist/
```

It is built for a dedicated graphics card. Quality is chosen automatically and drops if the frame rate does; `G` or the button in the menu sets it by hand.

## How to play

| | Driving | After the crash |
|---|---|---|
| `WASD` / arrows | Steer, gas, brake | Push the wreck around |
| `Shift` | Boost | Slow motion with stronger steering |
| `Space` | Brake (so does `S`) | Crashbreaker explosion, once per run |

`R` retries, `Esc` returns to the maps, `M` toggles sound, `G` changes the graphics quality. After a crash the mouse (or `Q`/`E`, or dragging) looks around and the wheel zooms. **View the wreckage** on the results screen lets you fly around the scene. Touch and gamepad work too.

- A run opens with a look round the junction (any key skips it). Braking into a turn swings the car round faster.
- The road in is mostly open, with a car or two each way. Cars and vans get shunted aside and only cost you speed; the crash starts at the junction.
- Wrecks add time to the clock, a little less with every second that passes.
- No money is shown during the crash. When the wrecks have settled, the camera visits them and adds up the bill, then applies your multipliers.
- Cash and 2X coins appear on impact. The 4X coin appears after your Crashbreaker. Multipliers stack.
- Ram a building and it comes down across the nearest road. Bridges, cranes, gas stations and trains pay out too.

There are seven maps, each with its own road layout, plus a random one that is different every time.

## Code map

| File | Role |
|---|---|
| `src/levels.js` | The seven maps and the seeded random map generator. Start here to add a map. |
| `src/world.js` | Map builder: themes (sky, sun, haze, ground), buildings, bridges, plants, pickups |
| `src/roads.js`, `src/land.js` | Curved road network and tarmac; terrain, cliffs, grass, sea, mountains |
| `src/kit.js` | Buildings, trees, rocks and props: loading, materials, and cutting buildings into rubble |
| `src/vehicles.js` | Car models, paint, glass, and how bodywork crumples |
| `src/looks.js` | Simple breakable objects with their mass, toughness and dollar value |
| `src/sim.js` | Physics (Rapier), traffic, damage, collapse, explosions |
| `src/player.js` | Driving feel and steering of the wreck |
| `src/game.js` | Game flow, scoring, camera |
| `src/render.js`, `src/gfx.js`, `src/fx.js` | HDR picture pipeline, surface materials, smoke and sparks |
| `src/hud.js`, `src/audio.js`, `src/input.js` | Overlay, synthesised sound, controls |

`public/` holds the baked artwork. Geometry is packed into PNG files and textures are JPGs, so the game also runs where only images may be loaded. The scripts in `tools/` did the baking; they need the original downloads and extra packages (glTF-Transform, meshoptimizer, sharp), and are kept for reference.

## Licence

The code is under the [GPL-3.0](LICENSE). The artwork keeps its own licences, listed below.

## Credits

Cars and buildings are by artists on Sketchfab, shared under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). They were resized, simplified and made breakable for this game. The same list is in the game under **Credits**, and lives in `src/credits.json`. The licence requires it to stay with the game.

- **Daniel Zhabotinsky**: [Asti Stradale '89](https://sketchfab.com/3d-models/97b15b067111443ebe05840137b49c65), [Canyon '75 Taxi](https://sketchfab.com/3d-models/9e8f92a215784f3d8aaaaeab1bef54c4), [Conquer '89 Pickup](https://sketchfab.com/3d-models/6c48c94be8974dc7a5932f697c0ba68f), [Fairheaven LT '80 Cop Cruiser](https://sketchfab.com/3d-models/61766c1e6e1e4b2b803c174f33433a74), [Fairheaven SW '84](https://sketchfab.com/3d-models/aa0becb6e854422596cac6b21bf79787), [Kiri '10](https://sketchfab.com/3d-models/7fd6e15785fa4aa9bfd6e31eb7c97ba6), [LCT 3000 '95](https://sketchfab.com/3d-models/663a0953c038434a918cb85725c88ffa), [Milano '95](https://sketchfab.com/3d-models/122a22d210234596ad23623588d0d166), [Phoenix 455 '71](https://sketchfab.com/3d-models/955edc733c6d44fabc0ad7c246a15896), [Shvan '92](https://sketchfab.com/3d-models/09d718c9cf72401b8534d265a06a803f), [Shvan '92 Ambulance](https://sketchfab.com/3d-models/2856dd3c61f940909dced9a5c0379484), [Urban '10](https://sketchfab.com/3d-models/2866efdfa943484391ef8313768e074d)
- **ezbreneman**: [Tanker Truck](https://sketchfab.com/3d-models/0bfeafdb2eb94612ad89ea2e794cf249)
- **Lyskilde**: [Passenger Car(Rail)](https://sketchfab.com/3d-models/1ec9ef29c1604487a2f498df7e744c88)
- **own.guest**: [Generic Town Bus](https://sketchfab.com/3d-models/14fe03d792914d51b6c6250b393c44fd)
- **Lost Gecko**: [Angers Shop 1 \[France\]](https://sketchfab.com/3d-models/ec891e10fe26403aa072173bb89861bb), [Angers Shop 2 \[France\]](https://sketchfab.com/3d-models/bbed1d3fdae3493b8f1872c9a9e7e8d4), [Bordeaux Flat 1 corner \[France\]](https://sketchfab.com/3d-models/cde0ef76b4ab482bad79d29fe5fb7a88), [Bourges Corner Shop 1 \[France\]](https://sketchfab.com/3d-models/63b23c3e5cd2461f8e3426b35fec72d9), [Cork Corner Shop 1 \[Ireland\]](https://sketchfab.com/3d-models/21818eaa4c1c402a82baf9031ebaa93a), [Le Mans Corner House 1 b \[France\]](https://sketchfab.com/3d-models/356a9ae406084ea1b6ef6c5a75cd4b2c), [Le Mans House 2 \[France\]](https://sketchfab.com/3d-models/e4243d45b981443f9042a2a48e2f7040), [Moncontour House 1 \[France\]](https://sketchfab.com/3d-models/0589263b712f4d7d86161213bc38ac62), [Mons Shop 2 \[Belgium\]](https://sketchfab.com/3d-models/7397096856d3452fa15ae074f460ad36), [Nivelles Corner House 1 \[Belgium\]](https://sketchfab.com/3d-models/bc509592ce6442eb95239dc8fb40c0e7), [Nivelles House 2 \[Belgium\]](https://sketchfab.com/3d-models/65523e6f1e3c46d9930aa727a457cf0f), [Nivelles House 8 \[Belgium\]](https://sketchfab.com/3d-models/c833292dba6e4d41a750d03471ac52c3), [Nivelles House 9 \[Belgium\]](https://sketchfab.com/3d-models/9a6bbcb6da704592b368e29b87cac11d), [Troyes House 3 \[France\]](https://sketchfab.com/3d-models/0bbe8284b4db4c60970dd4ebb01ea6f2), [Troyes Shop 7 \[France\]](https://sketchfab.com/3d-models/8fb84880b9234a8a8cbc8b92b46e38a6)
- **aitortilla01**: [Low rise wall to wall office building](https://sketchfab.com/3d-models/be7583ca46f5411d8921ac85d8c33f3f), [Low rise wall to wall office building](https://sketchfab.com/3d-models/dcf171dca9174000a0fa8d44660253d0), [Low rise wall to wall office building](https://sketchfab.com/3d-models/1f341f8261af4fb6a0dc910c2aae37a6), [Low rise wall to wall office building](https://sketchfab.com/3d-models/2dd3bdd5e0724eb1b1025a922fa754cf), [Low rise wall to wall office building](https://sketchfab.com/3d-models/3461ee8c13184a6bb3942ee552059235), [Low rise wall to wall office building](https://sketchfab.com/3d-models/6488ad5edd1d454884b3fe030f5f04b1), [Mid rise wall to wall office building](https://sketchfab.com/3d-models/4d2c3f3450ef4e849056b88b49873ce2), [New York styled hi rise apartment building](https://sketchfab.com/3d-models/14e3d5743f7546d5bb7f3befc72c9057)
- **hamma085**: [Midwestern Apartment 1](https://sketchfab.com/3d-models/0774fde532ee4b479f5dcca139b31abb), [Milwaukee Road Depot](https://sketchfab.com/3d-models/9156c959180c4429a7f4bd16c8578ca3), [Montgomery Ward Tower Building](https://sketchfab.com/3d-models/8c753bdec75e41aeb1af609148735305), [West Side Market](https://sketchfab.com/3d-models/722028884dce45ce83cc3d387e07cf27)
- **Colin.Greenall**: [ASIAN TOWER BLOCK](https://sketchfab.com/3d-models/694adf5094fa41f99a245ed822293f47), [DERELICT FACTORY](https://sketchfab.com/3d-models/4e033f90eaaa4e68931af60f0309f537), [SOVIET APARTMENT BUILDING 8K](https://sketchfab.com/3d-models/05229ac1d1f94e6c8cacaad91110c602)
- **Kwon_Hyuk**: [old oil tank .1](https://sketchfab.com/3d-models/2771d6fa8d2d4582b3d8d551fd83dbcc), [old oil tank .2](https://sketchfab.com/3d-models/74a794f8ef52482e80f78c2f375edb6a)
- **novusod**: [CSD Building](https://sketchfab.com/3d-models/21c9b57e950a490ca84ddfe605402241), [Vaccume Tube Factory](https://sketchfab.com/3d-models/087912062d654bfdae1a4757ad94eeb7)
- **99.Miles**: [Warehouses](https://sketchfab.com/3d-models/e6e105d35b3f486292c42ffa52f363c0)
- **an anonymous gothamite**: [GOTHAM Brownstone Building](https://sketchfab.com/3d-models/a144f10a621740a286c29a4d9287b6f9)
- **bean(alwayshasbean)**: [Roadside shop and cafe (updated)](https://sketchfab.com/3d-models/43e6ea9ae2db43caaaa9fa8630d11ea9)
- **Chamod1999**: [Tower Crane](https://sketchfab.com/3d-models/49851dc7a51b43bda6aea06856c26a85)
- **Fearless Astro Star**: [Western Town House 1](https://sketchfab.com/3d-models/046e0e8b768b4d95a22dc482c100903a)
- **FenixST**: [Low-Poly Street house](https://sketchfab.com/3d-models/7eeaab60fcf24085b705937696d7a51b)
- **jimbogies**: [Small Brick House](https://sketchfab.com/3d-models/c9ef0a360eff405682015c8813eee41d)
- **Lora**: [lighthouse](https://sketchfab.com/3d-models/dab98033118949728804bfc5f4076b8f)
- **LowlyPoly**: [Building Apartment 2](https://sketchfab.com/3d-models/305a61a885b24540af1c408b78a01b45)
- **Neo**: [City Apartment Building 2 In New York](https://sketchfab.com/3d-models/2bf2de4e86834d29a47d8c297056b58c)
- **YadroGames**: [Abandoned, Building, Shop, Old, House](https://sketchfab.com/3d-models/0ed14367314946b298d9a58db66da040)

Skies, ground scans, rocks, plants and street props come from [Poly Haven](https://polyhaven.com) (CC0). Trees were grown with [ez-tree](https://github.com/dgreenheck/ez-tree) (MIT). The game runs on [three.js](https://threejs.org) and [Rapier](https://rapier.rs).
