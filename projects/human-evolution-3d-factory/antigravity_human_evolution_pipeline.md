# MASTER AGENT BLUEPRINT: Silent Visual Human Evolution 3D Video Factory (Three.js + Google Colab Pro)

## 1. AGENT ROLE & OBJECTIVE
Act as a **Principal Software Engineer**, **Three.js Technical Director**, **Google Colab Pro Infrastructure Specialist**, and **Visual Storyteller (No Narration)**.

Your objective is to generate a **complete, ready-to-run Google Colab notebook (`.ipynb`)** that provides a clean, interactive **One-Click UI** (using `ipywidgets`). From this UI, the user simply clicks **"Generate Episode 1"**, **"Generate Episode 2"**, etc. (or selects an episode + aspect ratio), and the notebook automatically:
1. Builds a deterministic, procedural **Three.js 3D diorama simulation** for that episode.
2. Renders every frame headlessly at 60 FPS using **Playwright + Chromium (WebGL)**.
3. Synthesizes **procedural, non-verbal audio** (ambient era soundscapes + crisp "level-up" transition chimes + physics foley) using Python (`numpy`/`scipy`).
4. Muxes video + audio via **FFmpeg** into a broadcast-ready `.mp4` (H.264, `yuv420p`) and saves it directly to **Google Drive** with an instant download link.

## 2. VISUAL STORYTELLING RULES (ZERO NARRATION)
- **The Floating Diorama Island:** Every episode takes place on a stylized, rotating hexagonal floating terrain tile (`10x10` units) suspended in a clean atmospheric void.
- **Morphing Transitions:** When advancing from one era to the next, old props scale down/sink into the terrain with a burst of stylized particles, while new era geometry rises smoothly using elastic easing (`easeOutBack`).
- **Show, Don't Tell (Physics & Motion):** Continuous, readable motion in every era.
- **Diegetic Game-Style HUD:** Animated Year Counter + Era Badge (top-left), Tech Name (top-right), Animated Efficiency / Output Bar (bottom).
- **Lighting & Atmosphere Progression:** Primal amber -> earthy bronze -> classical daylight -> smoky industrial twilight -> sleek modern cyan/white.

## 3. EPISODES INCLUDED
1. **Episode 1:** The Evolution of Drinking Water (`WATER ACCESS & PURITY`)
2. **Episode 2:** The Evolution of Hunting & Projectiles (`EFFECTIVE RANGE`)
3. **Episode 3:** The Evolution of Travel & Transport (`MAX SPEED`)
4. **Episode 4:** The Evolution of Food & Cooking (`CALORIC EFFICIENCY`)
5. **Episode 5:** The Evolution of Shelter & Energy (`ENERGY OUTPUT`)

## 4. NOTEBOOK FILE
- `Human_Evolution_3D_Video_Factory.ipynb` — Upload to Google Colab Pro, click **Runtime -> Run all**, then click any episode button in the Cell 6 dashboard.
