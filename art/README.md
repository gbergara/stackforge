# Art

Every picture of the office and the title screen is modelled in code here and rendered with Blender. Nothing is
downloaded or copied from other games.

| File | What it makes |
| --- | --- |
| `kit.py` | the models: furniture, computers by era, people in tintable layers, camera and lights |
| `atlas.py` | `src/ui/art/office.webp` + `office.json`: the sprites `src/ui/officeScene.ts` draws with PixiJS |
| `room.py` | `src/ui/art/room-night.webp` and `room-day.webp`: the title screen |

You need Blender (made with 5.x) and `cwebp` (`brew install webp`).

```bash
B=/Applications/Blender.app/Contents/MacOS/Blender
$B -b --factory-startup -P art/atlas.py                 # every sprite, about 20 minutes
$B -b --factory-startup -P art/atlas.py -- sofa window_ # only sprites whose names start with these
$B -b --factory-startup -P art/room.py -- night         # one title image, about 2 minutes
```

A partial run takes the other sprites from `src/ui/art/office.png`, which is not in git: run the full command once first.

`office.json` lists each sprite as `[x, y, width, height, anchorX, anchorY]` in atlas pixels, at 3 pixels per game pixel.
People are grey layers (skin, hair, shirt, trousers) that the game tints, so one render covers everyone.
`src/ui/officeLayout.test.ts` fails if a layout asks for a sprite that wasn't rendered.
