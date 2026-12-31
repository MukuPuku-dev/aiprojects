"""Direct Colab -> YouTube (4K + custom 1080p thumbnail) & Facebook Page (PUBLISHED=True) Publisher."""
import json, os, subprocess, time, requests

WORK = "/content/bh4k"
OUT_DIR = os.path.join(WORK, "out")
CREDS_DIR = os.path.join(WORK, "creds")
DATA_DIR = os.path.join(WORK, "data")

VIDEO_PATH = os.path.join(OUT_DIR, "black_holes_paradox_4K_master.mp4")
THUMB_PATH = os.path.join(OUT_DIR, "thumbnail_1_event_horizon.jpg")
TIMELINE = json.load(open(os.path.join(DATA_DIR, "black-holes-word-timestamps.json"), encoding="utf-8"))

chapters_lines = []
for a in TIMELINE.get("acts", []):
    m, s = divmod(int(float(a["start"])), 60)
    chapters_lines.append(f"{m:02d}:{s:02d} {a['title']}")
CHAPTERS_TXT = "\n".join(chapters_lines)

TITLE = "Black Holes: The Universe's Ultimate Paradox (4K Science Documentary)"
DESCRIPTION = (
    "Right now, 26,000 light-years from Earth, an invisible monster 4 million times heavier than our Sun is bending the fabric of space and time itself.\n\n"
    "Nothing can escape a black hole — not light, not radio signals, not even time as we know it. Yet Stephen Hawking discovered that black holes slowly evaporate into nothingness, threatening to shatter the deepest law of quantum physics: the conservation of information.\n\n"
    "In this true 4K science documentary, we fall straight past the photon sphere and across the event horizon using Einstein's real equations — exploring Schwarzschild radii, gravitational time dilation, rotating Kerr black holes, relativistic jets at 99.9% the speed of light, Hawking radiation, Bekenstein–Hawking entropy, the Holographic Principle, and the Page curve.\n\n"
    "CHAPTERS\n"
    f"{CHAPTERS_TXT}\n\n"
    "Which mystery of black holes fascinates you most — time dilation, the holographic universe, or what lies beyond the singularity? Let us know in the comments!\n\n"
    "#BlackHoles #Astrophysics #4KDocumentary #Space #GeneralRelativity #HawkingRadiation #QuantumGravity #Science #Physics"
)
TAGS = [
    "Black Holes", "Black Hole Documentary", "4K Science Documentary", "Hawking Radiation",
    "Event Horizon", "General Relativity", "Quantum Gravity", "Information Paradox",
    "Astrophysics", "Space 4K", "Sagittarius A*", "M87*", "TON 618", "Time Dilation",
]

# 1. YOUTUBE 4K RESUMABLE UPLOAD (32 MB chunks + custom thumbnail)
print("=== 1. Publishing 4K Master to YouTube ===", flush=True)
subprocess.run(["pip", "install", "-q", "google-api-python-client", "google-auth-oauthlib", "google-auth-httplib2"], check=True)
from google.oauth2.credentials import Credentials
from google.auth.transport.requests import Request
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload

SCOPES = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"]
yt_token_path = os.path.join(CREDS_DIR, "yt_token.json")
creds = Credentials.from_authorized_user_file(yt_token_path, SCOPES)
if not creds.valid and creds.expired and creds.refresh_token:
    creds.refresh(Request())
    with open(yt_token_path, "w", encoding="utf-8") as f:
        f.write(creds.to_json())

yt = build("youtube", "v3", credentials=creds)
media = MediaFileUpload(VIDEO_PATH, mimetype="video/mp4", chunksize=32 * 1024 * 1024, resumable=True)
req = yt.videos().insert(
    part="snippet,status",
    body={
        "snippet": {"title": TITLE, "description": DESCRIPTION, "categoryId": "27", "tags": TAGS},
        "status": {"privacyStatus": "public", "selfDeclaredMadeForKids": False},
    },
    media_body=media,
)
resp = None
while resp is None:
    st, resp = req.next_chunk()
    if st:
        print(f"  YouTube 4K upload: {st.progress()*100:5.1f}%", flush=True)
yt_id = resp["id"]
print(f"🎉 YOUTUBE_PUBLISHED -> https://youtu.be/{yt_id}", flush=True)

if os.path.exists(THUMB_PATH):
    try:
        yt.thumbnails().set(videoId=yt_id, media_body=MediaFileUpload(THUMB_PATH, mimetype="image/jpeg")).execute()
        print("🖼️ YouTube custom 1080p thumbnail uploaded!", flush=True)
    except Exception as e:
        print(f"⚠️ Thumbnail upload note: {e}", flush=True)

# 2. FACEBOOK PAGE RESUMABLE UPLOAD (Graph API v21.0, PUBLISHED=True)
print("\n=== 2. Publishing 4K Master to Facebook Page ===", flush=True)
vault = json.load(open(os.path.join(CREDS_DIR, "fb_credentials.json"), encoding="utf-8"))
pg = (vault.get("pages") or {}).get("default") or {}
PAGE_ID = str(pg.get("page_id") or "").strip()
TOKEN = str(pg.get("page_access_token") or "").strip()
assert PAGE_ID and TOKEN, "Missing default page credentials in fb_credentials.json"

GRAPH_VER = "v21.0"
ENDPOINT = f"https://graph-video.facebook.com/{GRAPH_VER}/{PAGE_ID}/videos"
sz = os.path.getsize(VIDEO_PATH)
print(f"Uploading {os.path.basename(VIDEO_PATH)} ({sz/1e6:.1f} MB) to Facebook Page {PAGE_ID}...", flush=True)

def fb_post(data, files=None, retries=5):
    for a in range(1, retries + 1):
        try:
            r = requests.post(ENDPOINT, data=data, files=files, timeout=300)
            j = r.json()
            if r.ok and "error" not in j:
                return j
            err = j.get("error", j)
            print(f"  [Attempt {a}/{retries}] FB API error: {err}", flush=True)
            if isinstance(err, dict) and err.get("code") in (190, 200, 10):
                raise RuntimeError(str(err))
        except RuntimeError:
            raise
        except Exception as e:
            print(f"  [Attempt {a}/{retries}] Network error: {e}", flush=True)
        if a == retries:
            raise RuntimeError("Facebook upload failed after retries.")
        time.sleep(3 * a)

s = fb_post({"access_token": TOKEN, "upload_phase": "start", "file_size": str(sz)})
sid, vid, off, end = s["upload_session_id"], s["video_id"], int(s["start_offset"]), int(s["end_offset"])
t0 = time.time()
with open(VIDEO_PATH, "rb") as fp:
    while off < sz:
        fp.seek(off)
        chunk = fp.read(end - off)
        r = fb_post(
            {"access_token": TOKEN, "upload_phase": "transfer", "upload_session_id": sid, "start_offset": str(off)},
            files={"video_file_chunk": ("chunk.mp4", chunk, "application/octet-stream")},
        )
        off, end = int(r["start_offset"]), int(r["end_offset"])
        mbps = (off / 1e6) / max(0.1, time.time() - t0)
        print(f"  FB upload: {off*100/sz:5.1f}% ({off/1e6:.1f}/{sz/1e6:.1f} MB) | {mbps:.1f} MB/s", flush=True)

fin = fb_post({
    "access_token": TOKEN,
    "upload_phase": "finish",
    "upload_session_id": sid,
    "title": TITLE,
    "description": DESCRIPTION,
    "published": "true",
})
print(f"🎉 FACEBOOK_PUBLISHED -> https://www.facebook.com/{PAGE_ID}/videos/{vid}/", flush=True)
for chk in range(1, 13):
    st = requests.get(f"https://graph.facebook.com/{GRAPH_VER}/{vid}", params={"fields": "status,published,permalink_url", "access_token": TOKEN}, timeout=30).json()
    vstat = st.get("status", {}).get("video_status", "unknown")
    print(f"  [FB Check {chk:02d}] status={vstat} | published={st.get('published')}", flush=True)
    if vstat in ("ready", "error"):
        if st.get("permalink_url"):
            print("  Permalink: https://www.facebook.com" + st["permalink_url"], flush=True)
        break
    time.sleep(10)
