<div align="center">

# Jet Engine

**A turbofan engine calculated, drawn, assembled and started in the browser.**
Every part is generated from code. There are no ready-made 3D models inside.

[**Open the live engine**](https://sponli.com/engine/) · [Watch the film](https://youtube.com/shorts/TDwtdeMAIOI) · [Русский](README.ru.md)

[![Running engine, cut open](docs/cover.jpg)](https://sponli.com/engine/)

</div>

It started with one sentence: "Design a jet engine". An AI did the rest: the calculation, the blueprint, 2547 blades, the assembly, the start, the film and its narration.

![Six scenes of the film: prompt, calculation, blueprint, parts, assembly, start](docs/scenes.jpg)

## What it does

- **Film.** 48 seconds from the typed sentence to full thrust, played live in the browser.
- **Free view.** Turn the engine around, take it apart, cut it open and start it.
- **One source of dimensions.** A cycle calculation sizes the engine, and both the blueprint and the 3D parts are built from the result.
- **Two languages.** The page is in English or Russian, depending on the browser.
- **Video export.** The same film is rendered frame by frame to 1080×1920 at 60 fps with motion blur.

## Quick start

Node.js 20.19+ or 22.12+ is required.

```bash
git clone https://github.com/oiv-an/jet-engine.git
cd jet-engine
npm install
npm run dev
```

Then open http://127.0.0.1:5199.

| Command              | Result                                                       |
| -------------------- | ------------------------------------------------------------ |
| `npm run dev`        | development server                                           |
| `npm run build`      | production build in `dist/`                                  |
| `npm run standalone` | `jet-engine.html`, a single file that opens without a server |

## How it works

1. [`cycle.js`](src/cycle.js) calculates a two-spool turbofan: temperatures and pressures along the engine, airflow, flow areas, shaft speeds and stage counts.
2. [`layout.js`](src/layout.js) turns the result into 40 blade rows and the contours of the engine.
3. [`geometry.js`](src/geometry.js), [`rows.js`](src/rows.js) and [`engine3d.js`](src/engine3d.js) build the parts, and [`blueprint.js`](src/blueprint.js) draws the section from the same profiles.
4. [`flow.js`](src/flow.js) adds the airflow, the flame and the exhaust.
5. [`timeline.js`](src/timeline.js) describes the film. The picture depends only on the time `t`, so the page and the video renderer show exactly the same thing.

| Set as the target         | Value  | Calculated       | Value      |
| ------------------------- | ------ | ---------------- | ---------- |
| Thrust                    | 120 kN | Airflow          | 342 kg/s   |
| Bypass ratio              | 5.5    | Fan diameter     | 1.54 m     |
| Overall pressure ratio    | 32     | Fan shaft        | 5348 rpm   |
| Turbine inlet temperature | 1650 K | Compressor shaft | 14,965 rpm |
|                           |        | Stages           | 20         |

To get a different engine, change `TARGET` in [`cycle.js`](src/cycle.js).

> [!NOTE]
> This is a demonstration, not a design for a real engine. The calculation is simplified, and the blade shapes and section lengths were chosen by eye.

<details>
<summary><b>Rendering the video</b></summary>

<br>

The render scripts are set up for macOS: they use the installed Google Chrome and the Metal backend. For another system, change the path and the flags in [`scripts/browser.mjs`](scripts/browser.mjs). `ffmpeg` must be installed.

```bash
node scripts/render.mjs --fresh
```

The result is `out/video/master.mp4`. If the script stops before the film is complete, run it again without `--fresh`: finished segments are kept.

The narration is in Russian and is made with ElevenLabs:

```bash
export ELEVENLABS_API_KEY=your_key
node scripts/voice.mjs brian

ffmpeg -i out/video/master.mp4 -i out/voice/brian/track.wav -map 0:v -map 1:a \
  -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac -b:a 192k \
  -movflags +faststart out/jet-engine.mp4
```

The lines and their timing are in [`scripts/narration.mjs`](scripts/narration.mjs). `ELEVENLABS_API_URL` sets another address if you use a compatible proxy.

</details>

## Author

Ivan Olyanskiy · [all projects](https://ivol.pro) · [Telegram channel](https://t.me/olyanskiy_tech)

## License

[MIT](LICENSE)
