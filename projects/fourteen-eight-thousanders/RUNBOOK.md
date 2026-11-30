# 14 Eight-Thousanders — Colab L4 runbook
```
!pip -q install rasterio requests scipy numpy
!apt -q install -y ffmpeg fonts-dejavu-core xz-utils
!wget -q https://download.blender.org/release/Blender4.2/blender-4.2.3-linux-x64.tar.xz && tar xf blender-4.2.3-linux-x64.tar.xz
# upload: peaks.py fetch_terrain.py blender_scene.py repace_audio.py compose.py + your wav/json (+ optional music.mp3)
!python repace_audio.py narration.wav timestamps.json     # -> narration_edited.wav, timeline.json
!python fetch_terrain.py                                   # -> terrain/1..14.npz
```
Render each slot listed in schedule_<aspect>.json (compose.py writes it; run it once first or read timeline.json):
```
!./blender-4.2.3-linux-x64/blender -b -P blender_scene.py -- <rank> <seconds> 16x9 frames/<rank>
```
Hook = rank 1 scene rendered into frames/0 (rank 0 slot = timeline start to first card, ~36 s). Then `!python compose.py 16x9` and `!python compose.py 4x5`.
