---
name: colab-4k-documentary
description: >-
  Best-practice playbook and engineering checklist for building cinematic 4K (and 1080p)
  Google Colab documentary, math/science explainer, and 3D animated movie notebooks
  using Three.js + GLSL, real NASA/archival footage, dual-canvas editorial HUDs,
  Gemini TTS word-level timestamps, procedural sidechain-ducked scores, and direct
  Google Drive -> YouTube / Facebook resumable publishing. Load this skill whenever
  creating, auditing, or upgrading a Colab video generation or publishing notebook.
---

# Colab 4K Documentary & Explainer Production Skill

Use this playbook whenever building a new Google Colab video documentary, science/math explainer, or 3D animated film in this workspace. It consolidates proven lessons from our Solar System 4K, The Sun 4K, Riemann Hypothesis 4K (Claude + Gemini 4 Neon best-of-both), and Tortoise & Hare 3D Movie pipelines.

---

## 1. Pick the Right Engine First (Engine Selection Matrix)

Never force one tool to do the whole video. Pick the right backbone for the topic — and mix in short 3–5s clips from another engine only when needed:

| Topic / Video Type | Best Backbone Engine | Why |
|---|---|---|
| **Geography, History, Rankings, Real-World Docs** *(e.g. 14 Peaks, Wars, Biographies)* | **PyTorch CUDA 2.5D + Real High-Res Photos + Esri Satellite** | Fastest in true 4K (~5 min on L4), real Wikimedia photography + `Depth-Anything-V2-Large` looks 10× more cinematic than raw 30m DEM meshes, effortless Vox/Johnny Harris HUD cards. |
| **Space, Physics, 3D Earth/Orbits, Shaders** *(e.g. The Sun, Solar System, Black Holes)* | **Three.js r160+ (WebGL + GLSL + Transparent 2D HUD)** | Volumetric stars, 3D planets, Fresnel atmospheres, and smooth orbital swoops render in real time on GPU. |
| **Pure Math, Algorithms, Equations, Proofs** *(e.g. Riemann Hypothesis, Pythagorean Proof)* | **Manim** *(or Three.js + 2D HUD)* | Purpose-built for morphing equations, geometric proofs, and 3Blue1Brown-style clarity. |
| **3D Animated Movies / Characters / Cutaways** *(e.g. Tortoise & Hare)* | **Blender (Cycles / EEVEE GPU)** | Real 3D character rigs, jaw/beak lip-sync, shot-reverse-shot camera cuts. *(NEVER use Blender Cycles for long terrain/photo documentaries — too slow and visually repetitive!)* |

- **Hybrid Golden Rule:** Use **PyTorch CUDA 2.5D** as the fast 4K backbone for real photos, data graphics, and captions, and drop in short 3–5s **Three.js** (3D globe/orbits) or **Manim** (equations) clips only for moments that genuinely need them.
- **Animated Movie / Character Story:** **NEVER** build a narrated Ken Burns slideshow when the user wants a *movie* — use multiple distinct Gemini character voices talking to each other (zero narrator) with word-level lip-sync.

---

## 2. Visual Craft & Editorial Polish (Veritasium / Quanta Standard)

1. **Always Load Real Designer Fonts Locally (Never Plain Linux System Fonts):**
   - Download Google Fonts into `/content/<proj>/fonts/` and serve via local HTTP:
     - **Cormorant Garamond** (prestige editorial serif titles & quotes)
     - **Inter** (clean modern documentary labels & callouts)
     - **JetBrains Mono** (math, code, timestamps, data badges)
2. **Real Science & Math Data Over Generic Metaphors:**
   - Use real datasets (e.g., first 100 Riemann zeta zeros + actual explicit formula; precomputed 16-bit scientific fields; real 4K NASA satellite maps for planets/stars) and multiple bespoke GLSL `ShaderMaterial`s (aim for 4–6+ custom shaders on hero 3D films).
3. **Documentary Editor Pacing, Max-GPU 4K Architecture & Zero Drawn Stick-Maps:**
   - **NEVER** hold a single static graphic or slow orbit for the first 20–40 seconds — viewers drop off within 5–20 seconds!
   - **First 15–40 seconds MUST have 5–10 visceral cuts:** Open with a rapid 3-shot flash montage (1s each) + sub-bass boom + kinetic title slam, followed by split-screen data comparisons (e.g. altitude vs. live plunging oxygen gauge), biometric/dramatic tension cuts, a **music dropout** on the key hook line, and a real satellite map zoom.
   - **NEVER draw crude 2D stick-line maps:** Always stitch real free **Esri World Imagery** satellite tiles (`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}`) + transparent **Esri World Boundaries & Places** overlay (`Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`) with exact Web Mercator GPS projection.
   - **True 4K (`3840×2160`, 30 FPS) Max-GPU Pipeline on Colab L4 (22.5 GB VRAM):**
     1. **GPU Asset Prep (~1 min):** Run `Swin2SR` (`caidas/swin2SR-classical-sr-x2-64`, FP16) on archival portraits & smaller photos, and batched **`Depth-Anything-V2-Large-hf`** (`FP16`, `B=4`) for crisp ridgeline depth maps.
     2. **VRAM-Resident Batched CUDA Rendering (`B=8` 4K / `B=16` 1080p):** Keep textures & depth maps in VRAM, warp batches via `torch.nn.functional.grid_sample()`, draw lightweight HUDs at 1080p RGBA and upscale/alpha-composite them on GPU (~0.3 ms).
     3. **On-GPU BT.709 `RGB → YUV420p` + Async Writer Thread:** Convert `RGB → YUV420p` directly on CUDA (cuts pipe bandwidth by **50%** and removes FFmpeg CPU `swscale` bottleneck!) and pipe via a 1-thread `queue.Queue` straight into `h264_nvenc` (achieves ~35–100+ FPS, zero PNG disk bloat!).
   - **Sculpted Audio & Smart Pacing:**
     - Cut or tighten TTS audio **when it genuinely helps pacing or relevance** (e.g., trimming long dead air or adding deliberate chapter breaths) with smooth crossfades — avoid harsh sentence-by-sentence chopping or jarring mixed `atempo` speed jumps that clip natural breaths.
     - Use **Music Dropouts** (drop music to ~3% for 1.5–3s on dramatic lines so dry voice hits alone), subtle sub-bass hook impacts & soft map whooshes, FFmpeg `sidechaincompress` ducking, `-14 LUFS` `loudnorm`, and crisp `libass` gold word-highlight captions.
4. **In-Canvas Native 4K Word-Highlight Captions:**
   - Render crisp word-by-word highlighted captions directly on the 2D HUD canvas (toggleable via `CAPTIONS = True/False` and `window.__noCaptions = true` so the thumbnail cell can shoot clean frames without captions!).
4. **Broadcast Color Accuracy:**
   - Tag NVENC/H.264 outputs with explicit **BT.709** color space (`scale=in_range=full:out_range=tv:out_color_matrix=bt709`, `-color_primaries bt709 -color_trc bt709 -colorspace bt709`) so YouTube does not shift gamma or crush blacks.

---

## 3. Narration, Timestamps & Cinematic Audio Mastering

1. **Gemini TTS Delivery Rules (`tools/flow/explainer-service.mjs`):**
   - Put **EXACTLY ONE** clean chapter-level delivery directive in `[brackets]` at the **very start** of each block. **NEVER** put long `[...]` tags in the middle of a paragraph — Gemini TTS will accidentally read mid-paragraph tags out loud!
   - **Avoid `"hushed"` or `"whisper"`** in documentary presets — it produces slow, breathy ASMR. Use clear, full-voice resonant documentary cues (e.g. `warm, clear, resonant documentary narrator at a steady natural pace, full voice`).
   - Use **Ink Explainer → Audio-First Mode → `🎭 AI Auto-Tone Script` → `🎙 Audio + SRT Only`** (plus `⬇ Export Audio (.mp3)`) to generate clean ~200-word chapter blocks instead of 25+ tiny fragments.
2. **Audit Timestamps JSON Before Rendering:**
   - Automatically strip stray Unicode Private Use Area (PUA) glyphs (`0xE000–0xF8FF`), fix zero-duration words, and check for duplicate false-start intros (`TRIM_DUPLICATE_INTRO`).
3. **Chapter-Evolving Score + True Sidechain Ducking:**
   - Prefer a **chapter-evolving procedural score** (distinct chord progressions per act + subtle transition SFX) or a clean BGM track mixed with FFmpeg **`sidechaincompress`** ducking + `-14 LUFS` `loudnorm` + `320k–384k` 48 kHz stereo AAC.

---

## 4. Colab GPU Engineering & Anti-Bug Checklist

Always verify every single item below before uploading a notebook to Google Drive:

- [ ] **NVIDIA EGL Unlocked (Ubuntu 24.04 / Modern Chromium Safe):** Search recursively (`glob.glob('/usr/**/libEGL_nvidia.so*', recursive=True)`) so `/usr/lib64-nvidia/libEGL_nvidia.so.0` is found on Colab, register `/usr/share/glvnd/egl_vendor.d/10_nvidia.json`, export `__EGL_VENDOR_LIBRARY_FILENAMES`, install Chromium deps via `playwright install-deps chromium` (avoid obsolete Ubuntu 22.04 names like `libasound2` or mixed-case `libGLESv2-2` that abort `apt-get` on Ubuntu 24.04 `t64`), and launch Chromium with `'--headless=new', '--use-gl=angle', '--use-angle=gl-egl', '--ozone-platform=headless'` (never legacy `--use-gl=egl` alone). Stream subprocess stdout+stderr live in Colab cells so tracebacks are never hidden.
- [ ] **Zero External CDN Hangs:** Cache Three.js r165 (`three.module.js` + postprocessing JSMs) and fonts locally in `/content/` and serve via local `ThreadingHTTPServer`.
- [ ] **Dynamic Free Port (`port=0`):** ALWAYS bind `ThreadingHTTPServer(('127.0.0.1', 0), Handler)` and pass `srv.server_address[1]` to workers — never hardcode a port like `8797`, which throws `OSError: [Errno 98] Address already in use` on re-runs!
- [ ] **Never Use Format Specifiers Inside `!shell` Magics:** Use `subprocess.run([...], check=True)` with Python f-strings instead of `!ffmpeg ... {val:.2f}` (IPython shell magics do NOT evaluate `:.2f`!).
- [ ] **Syntax-Validate Every Code Cell Locally (`ast.parse`):** Before uploading any `.ipynb`, parse every code cell with Python `ast.parse()` to catch nested triple quotes (`'''` inside `r'''...'''`) or unescaped JS/Python template variables.
- [ ] **Auto-Find or Upload Fallback in Cell 1:** Search `DRIVE_DIR` (and `/content/`), and if narration audio or timestamps JSON is missing, call `google.colab.files.upload()` and save the uploaded file straight into `DRIVE_DIR`.
- [ ] **Colab Playwright Async & Browser Error Logging:** Always use `playwright.async_api.async_playwright` with top-level `await` inside Colab cells (never `sync_playwright`, which crashes inside Jupyter's active asyncio loop!). Attach `page.on('pageerror')`, `page.on('console')`, and `page.on('response')` (status ≥ 400) so missing files or WebGL errors surface in 1 second instead of timing out.
- [ ] **Skip Redundant `pip` / `apt-get` in Cell 1:** Check if `transformers`, `cv2`, `PIL`, `scipy`, `requests`, and `ffmpeg` are already pre-installed on Colab before running `pip`/`apt-get` (prevents 5-minute dependency-resolve hangs), and always pass strict timeouts (`timeout=15`) on font/asset downloads.
- [ ] **FFmpeg 6.1 Leading-Zero Duration Syntax:** Always write `d=0.25` (never `d=.25`) in FFmpeg filter graphs — Ubuntu 24.04 FFmpeg 6.1 rejects durations without a leading zero.
- [ ] **Visual Preview Contact Sheet Before Full Render:** Render 4–10 hero stills across the hook and acts and inspect them inline in Colab before launching the full 4K render.
- [ ] **Config-Aware Resume Cache:** Save `cfg.json` and check each chunk/segment's packet count with `ffprobe` so re-runs safely skip completed segments.
- [ ] **Turnkey YouTube Packaging Cell:** Auto-render **3 clean 1920×1080 thumbnails** (bold high-CTR typography including the trending topic keyword + clean bottom-right for YouTube's duration badge), clean `.srt`, and `youtube_metadata.txt` (title options, description, timestamped chapters, tags).

---

## 5. Direct Google Drive → YouTube & Facebook Publishing (Free CPU Runtime)

- **Upload notebooks with proper Colab MIME type:**
  `gdrive mutate upload <file>.ipynb --mime-type "application/vnd.google.colaboratory" --parent <FOLDER_ID>`
- **YouTube (`Upload_to_YouTube_4K.ipynb`):**
  - Free CPU runtime, 32 MB resumable chunks via YouTube Data API v3 (`videos.insert` + `thumbnails.set`).
  - Cache `client_secret.json` and `yt_token.json` on Drive. Note: unaudited GCP projects are restricted to `private` uploads by YouTube; pick the target Brand Account during the one-time OAuth consent screen.
- **Facebook (`Upload_to_Facebook_4K.ipynb`):**
  - Free CPU runtime, Graph API v21.0 Resumable Upload (`graph-video.facebook.com/v21.0/{PAGE_ID}/videos`, up to 10 GB).
  - **ALWAYS set `PUBLISHED = True`** for Page posts — `published=false` enters Meta's hidden dark-post limbo and does NOT show up in Meta Business Suite Drafts!
  - Store multiple Page IDs & never-expiring Page Access Tokens in a multi-profile vault (`fb_credentials.json` on Drive, e.g. `'default'`, `'page2'`), and poll `GET /{video_id}?fields=status,published,permalink_url` after `finish` to confirm `video_status=ready`.
