import json
import os

OUT_DIR = r"c:/Users/ai genius/Documents/aiprojects/projects/colab-4k-documentary/the-solar-system"
FB_TMPL = r"c:/Users/ai genius/Documents/aiprojects/projects/colab-4k-documentary/world-wars-edge/Upload_to_Facebook_WorldWars.ipynb"
YT_TMPL = r"c:/Users/ai genius/Documents/aiprojects/projects/colab-4k-documentary/world-wars-edge/Upload_to_YouTube_WorldWars_4K.ipynb"

TITLE = "The Solar System: A 15-Billion-Kilometer Voyage Through Fire, Ice, and Silence (4K)"
DESC = (
    "Embark on a 15-billion-kilometer voyage across our Solar System in native 4K. "
    "From the boiling nuclear furnace of the Sun to the crushing greenhouse of Venus, "
    "Earth's invisible magnetic shield, the canyons of Mars, Jupiter's storms, Saturn's razor-thin icy rings, "
    "diamond rain inside Uranus and Neptune, Voyager crossing the Heliopause, and the spherical Oort Cloud stretching halfway to the next star.\n\n"
    "Every planet and scene is rendered procedurally in 4K using Three.js, custom GLSL shaders, and real NASA satellite textures.\n\n"
    "CHAPTERS\n"
    "0:00 The Gravitational Anchor\n"
    "2:07 The Scorched Inner Worlds\n"
    "4:04 The Pale Blue Oasis\n"
    "5:58 The Red Frontier & Asteroid Belt\n"
    "8:06 The Gas Giants — Kings of Gravity\n"
    "10:51 The Frozen Edge — Ice Giants\n"
    "13:01 Beyond Neptune — The Dark Frontier\n"
    "15:09 Pale Blue Dot & Cosmic Destiny\n\n"
    "#SolarSystem #SpaceDocumentary #Astronomy #4K #NASA #Universe"
)
TAGS = [
    "solar system documentary", "the solar system 4k", "space documentary",
    "planets of the solar system", "journey to the edge of the universe",
    "astronomy documentary", "jupiter", "saturn rings", "voyager 1",
    "oort cloud", "pale blue dot", "ice giants", "diamond rain neptune",
    "cosmos 4k", "science documentary",
]


def to_source_lines(src: str):
    lines = src.splitlines()
    if not lines:
        return []
    return [ln + "\n" for ln in lines[:-1]] + [lines[-1]]


# 1. Facebook Page 1 ('default') Uploader Notebook
fb = json.load(open(FB_TMPL, encoding="utf-8"))
for c in fb["cells"]:
    if c["cell_type"] == "code":
        c["outputs"] = []
        c["execution_count"] = None
        src = "".join(c["source"])
        if "MyDrive/Pythagorean4K" in src:
            src = src.replace(
                "'/content/drive/MyDrive/TheSun4K'",
                "'/content/drive/MyDrive/SolarSystem4K', '/content/drive/MyDrive/TheSun4K'",
            )
        if "PAGE_PROFILE" in src:
            out_lines = []
            for ln in src.splitlines():
                if ln.startswith("PAGE_PROFILE "):
                    out_lines.append("PAGE_PROFILE = 'default'      # Facebook Page 1")
                elif ln.startswith("MASTER_VIDEO_PATH "):
                    out_lines.append("MASTER_VIDEO_PATH = '/content/drive/MyDrive/SolarSystem4K/the_solar_system_3840x2160_master.mp4'")
                elif ln.startswith("FB_DELIVERY_PATH "):
                    out_lines.append("FB_DELIVERY_PATH  = f'/content/drive/MyDrive/SolarSystem4K/the_solar_system_{FB_MAX_HEIGHT}p_FB.mp4'")
                elif ln.startswith("THUMBNAIL_PATH "):
                    out_lines.append("THUMBNAIL_PATH    = '/content/drive/MyDrive/SolarSystem4K/thumbnail_1_solar_system.jpg'")
                elif ln.startswith("TITLE ="):
                    out_lines.append(f"TITLE = {json.dumps(TITLE)}")
                elif ln.startswith("DESCRIPTION ="):
                    out_lines.append(f"DESCRIPTION = {json.dumps(DESC)}")
                else:
                    out_lines.append(ln)
            src = "\n".join(out_lines)
        c["source"] = to_source_lines(src)

fb_out = os.path.join(OUT_DIR, "Upload_to_Facebook_SolarSystem_Page1.ipynb")
with open(fb_out, "w", encoding="utf-8") as f:
    json.dump(fb, f, ensure_ascii=False, indent=1)
    f.write("\n")
print("Built FB notebook:", fb_out, os.path.getsize(fb_out), "bytes")

# 2. YouTube 4K Uploader Notebook
yt = json.load(open(YT_TMPL, encoding="utf-8"))
for c in yt["cells"]:
    if c["cell_type"] == "code":
        c["outputs"] = []
        c["execution_count"] = None
        src = "".join(c["source"])
        if "MyDrive/Pythagorean4K" in src:
            src = src.replace(
                "'/content/drive/MyDrive/Pythagorean4K'",
                "'/content/drive/MyDrive/SolarSystem4K', '/content/drive/MyDrive/Pythagorean4K'",
            )
        if "VIDEO_PATH =" in src and "TITLE =" in src:
            out_lines = []
            for ln in src.splitlines():
                if ln.startswith("VIDEO_PATH ="):
                    out_lines.append("VIDEO_PATH = '/content/drive/MyDrive/SolarSystem4K/the_solar_system_3840x2160_master.mp4'")
                elif ln.startswith("THUMBNAIL_PATH ="):
                    out_lines.append("THUMBNAIL_PATH = '/content/drive/MyDrive/SolarSystem4K/thumbnail_1_solar_system.jpg'")
                elif ln.startswith("TITLE ="):
                    out_lines.append(f"TITLE = {json.dumps(TITLE)}")
                elif ln.startswith("DESCRIPTION ="):
                    out_lines.append(f"DESCRIPTION = {json.dumps(DESC)}")
                elif ln.startswith("TAGS ="):
                    out_lines.append(f"TAGS = {json.dumps(TAGS)}")
                else:
                    out_lines.append(ln)
            src = "\n".join(out_lines)
        c["source"] = to_source_lines(src)

yt_out = os.path.join(OUT_DIR, "Upload_to_YouTube_SolarSystem_4K.ipynb")
with open(yt_out, "w", encoding="utf-8") as f:
    json.dump(yt, f, ensure_ascii=False, indent=1)
    f.write("\n")
print("Built YT notebook:", yt_out, os.path.getsize(yt_out), "bytes")
