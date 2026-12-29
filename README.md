# StageCam

![StageCam banner](./docs/images/banner.png)

*Turn one wideshot into a fancam for every performer on stage.*

[![Use it now: stagecam.uniphora.com](https://img.shields.io/badge/use%20it%20now-stagecam.uniphora.com-7c3aed?style=flat-square)![Platform: Web](https://img.shields.io/badge/platform-web-111113?style=flat-square)![Runs locally](https://img.shields.io/badge/processing-on--device-111113?style=flat-square)![Built with React](https://img.shields.io/badge/built%20with-React%2019-111113?style=flat-square&logo=react&logoColor=white)![Runtime WebGPU / WASM](https://img.shields.io/badge/runtime-WebGPU%20%7C%20WASM-111113?style=flat-square)![License](https://img.shields.io/badge/license-see%20LICENSE-111113?style=flat-square)](https://stagecam.uniphora.com)

[Quick start](#-quick-start) · [See it in action](#-see-it-in-action) · [How it works](#-how-it-works) · [Performance levels](#-performance-levels) · [Privacy](#-privacy)

---

**StageCam** takes a single wide concert video and gives you a clean, vertical fancam of each performer. No timeline scrubbing, no manual keyframing, no cloud upload. It finds the people on stage, keeps track of who is who even when they cross paths or the camera cuts, and exports a separate clip per person.

It runs in the browser on your own machine, using WebGPU when available and falling back to WebAssembly when it is not.

You don't have to host it yourself: **use our managed instance at [stagecam.uniphora.com](https://stagecam.uniphora.com)**. It is completely free, needs no setup or install, and runs the same on-device processing in your browser.

> This project is optimized for larger screens and browsers with WebGPU support. While it works on mobile, expect slower processing speed and degraded experience.

## ✨ Why StageCam

![StageCam feature overview](./docs/images/features.png)

- 🎯 **Identity that holds.** Performers cross, overlap, leave frame and come back. StageCam keeps each person's track consistent with their faces, motion, and clothing colours.
- 🎬 **One shot in, many clips out.** Get a fancam per performer from a single wideshot, ready to download individually. No more manual keyframing!
- 🩹 **Manual fixes that stick.** When the tracker is unsure, correct a single frame and it re-propagates through the neighbouring seconds with motion tracking.
- 🔒 **Nothing leaves your device.** Every frame is processed locally in the browser. There is no server-side processing and no upload.

## 🎥 See it in action

See how StageCam tracks real footage in our three demo videos. They were all made with StageCam alone, and each one took under 5 minutes to process. (Processing time varies by device and browser.)

![StageCam demo 1](./docs/demos/demo-1.gif)  
EASY · LE SSERAFIM

![StageCam demo 2](./docs/demos/demo-2.gif)  
It's Me · ILLIT

![StageCam demo 3](./docs/demos/demo-3.gif)  
Love Options · Covered by TWS

> Prefer clicking around? The interactive demos are live on our managed instance at [stagecam.uniphora.com](https://stagecam.uniphora.com).

## ⚡ Quick start

**Just want to use it?** Open [stagecam.uniphora.com](https://stagecam.uniphora.com) and drop in your video. It is free and requires nothing installed.

**Want to run or develop it locally?**

Requirements: Node 20+ and a modern browser (Chrome or Edge recommended for WebGPU).

```bash
cd web
npm install
npm run dev
```

Then open the printed local URL, drop in a concert wideshot, and follow the steps: label the people, let it track, review, and export.

To build a static bundle:

```bash
cd web
npm run build      # outputs web/dist
npm run preview    # serve the production build locally
```

> 📦 **Assets.** Model weights and demo clips are committed under `web/public` so the static build works out of the box.

## 🔍 How it works

1. 🙋 **Detect** every person in each sampled frame (YOLO11m).
2. 🧠 **Describe** each face (MediaPipe landmarks + MobileFaceNet) and each body (OSNet re-identification), plus torso colour as a soft hint.
3. 🔗 **Associate** detections into stable identities: a hard face match first, then motion continuity, then a unique body match, coasting through ambiguity instead of guessing.
4. 🛤️ **Smooth** each person's path into a camera move that follows them.
5. 📤 **Export** a vertical crop per person.

Everything is orchestrated on the main thread with the heavy lifting in WebGPU/WebAssembly kernels.

## 🚀 Performance levels

StageCam probes your device, runs a short cached benchmark, and recommends a level automatically. Our processing runs entirely on your device, so the processing time for a clip heavily depends on your device's processing power and your browser support. You can override the performance level any time from the chip in the top bar.

| Level | Best for | Analysis | Clip length |
|:------|:---------|:---------|:------------|
| 🪶 **Lite** | Phones, low-power laptops | 640 px · 3 fps | ⏱️ up to 90 s |
| 🌱 **Simple** | Everyday tracking on modest hardware | 704 px · 3 fps | ⏱️ up to 3 min |
| ⚖️ **Medium** | The balanced default | 768 px · 4 fps | ⏱️ up to 5 min |
| 🚀 **High** | Desktop machines with a real GPU | 896 px · 5 fps | ♾️ no hard cap (warns past 10 min) |
| 🏔️ **Max** | Heavy workstations, long sets | 1024 px · 6 fps | ♾️ no hard cap (warns past 15 min) |

The recommendation comes from a hardware probe (WebGPU support, memory, CPU cores, touch vs. desktop) refined by a short CPU benchmark. That benchmark can nudge the level by at most one step and never pushes it past what the hardware supports, so a fast CPU on a phone still recommends a mobile-friendly level. Higher levels trade speed for more detail, which matters most when performers are small in frame or move quickly.

## 🔒 Privacy

StageCam does all of its work in your browser. Your video never leaves your device: there is no upload, no account, and no server-side processing. Closing the tab ends everything (a reminder is shown on tab close or reload to avoid accidental reloads).

## 🧰 Tech

- 🖼️ **UI:** React 19, TypeScript, Zustand
- 🎞️ **Video:** MediaBunny for demuxing/muxing, canvas-based pipeline
- 🤖 **Models:** ONNX Runtime Web (WebGPU / WASM), YOLO11m, MediaPipe Face Landmarker, MobileFaceNet, OSNet-AIN
- 🏗️ **Build:** Vite

> Artificial intelligence is used in the development of this project.

## 🤝 Contributing

Issues and pull requests are welcome. Please keep changes focused and match the existing code style (`npm run lint` inside `web/`). AI-generated code is allowed but should be properly reviewed before opening a PR.

## 📄 License

Refer to the [LICENSE](./LICENSE) file.

> **Keeping the credits.** The managed instance at [stagecam.uniphora.com](https://stagecam.uniphora.com) is the easiest way to use StageCam, but it is built with self-hosting and forking in mind. The app includes a small runtime check that looks for the Project Uniphora badge and a GitHub link in the footer; if either is removed or hidden, StageCam shows a warning and stops processing. This is a friendly reminder, not a lock: the whole app runs in your browser, so it can always be modified. If you fork StageCam, please keep the credits visible so people know where it came from, and feel free to point the GitHub link at your own repository. You are also reminded to remove offline-processing claims if you added connectivity or other server-side components.

---

Made with care by Project Uniphora 💜
