"""Direct Colab -> YouTube (4K + custom 1080p thumbnail) & Facebook Page (PUBLISHED=True) Publisher for AI 2026 4K Documentary."""
import json, os, subprocess, time, requests

WORK = "/content/ai2026"
OUT_DIR = os.path.join(WORK, "out")
CREDS_DIR = os.path.join(WORK, "creds")
DATA_DIR = os.path.join(WORK, "data")

VIDEO_PATH = os.path.join(OUT_DIR, "ai_2026_future_4K_master.mp4")
THUMB_PATH = os.path.join(OUT_DIR, "thumbnail_1_ai_2026.jpg")
TIMELINE = json.load(open(os.path.join(DATA_DIR, "ai-2026-word-timestamps.json"), encoding="utf-8"))

chapters_lines = []
for a in TIMELINE.get("acts", []):
    m, s = divmod(int(float(a["start"])), 60)
    chapters_lines.append(f"{m:02d}:{s:02d} {a['title']}")
CHAPTERS_TXT = "\n".join(chapters_lines)

TITLE = "2026: The Year AI Changed Everything (And What Happens Next) — 4K Documentary"
DESCRIPTION = (
    "In 2023, AI learned to talk. In 2024, it learned to see and hear. In 2025, it learned to think. And in 2026, artificial intelligence started acting on the world by itself.\n\n"
    "In this 4K science & technology documentary, we go beneath the hood of the 2026 AI revolution — from test-time reasoning scaling and autonomous multi-agent swarms to 24 FPS interactive world models, sim-to-real humanoid robots, AI-accelerated drug discovery and fusion control, the gigawatt datacenter race, and what 2027–2035 holds for humanity.\n\n"
    "CHAPTERS\n"
    f"{CHAPTERS_TXT}\n\n"
    "What AI breakthrough from 2026 surprised you most — autonomous agents, humanoid robotics, or AI for science? Share your prediction for 2027 in the comments!\n\n"
    "#AI2026 #ArtificialIntelligence #FutureOfAI #4KDocumentary #AIAgents #Robotics #WorldModels #Technology #Science"
)
TAGS = [
    "AI 2026", "Artificial Intelligence 2026", "Future of AI", "4K Documentary",
    "AI Agents", "Reasoning Models", "Humanoid Robots", "World Models",
    "AI Science", "AGI", "Technology Documentary", "2027 AI Predictions",
]

print("=== 1. Publishing 4K AI 2026 Master to YouTube ===", flush=True)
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
    with open(yt_token_path, "w", encoding="utf-8") as f: f.write(creds.to_json())

yt = build("youtube", "v3", credentials=creds)
media = MediaFileUpload(VIDEO_PATH, mimetype="video/mp4", chunksize=32 * 1024 * 1024, resumable=True)
req = yt.videos().insert(
    part="snippet,status",
    body={
        "snippet": {"title": TITLE, "description": DESCRIPTION, "categoryId": "28", "tags": TAGS},
        "status": {"privacyStatus": "public", "selfDeclaredMadeForKids": False},
    },
    media_body=media,
)
resp = None
while resp is None:
    st, resp = req.next_chunk()
    if st: print(f"  YouTube 4K upload: {st.progress()*100:5.1f}%", flush=True)
yt_id = resp["id"]
print(f"🎉 AI2026_YOUTUBE_PUBLISHED -> https://youtu.be/{yt_id}", flush=True)

if os.path.exists(THUMB_PATH):
    try:
        yt.thumbnails().set(videoId=yt_id, media_body=MediaFileUpload(THUMB_PATH, mimetype="image/jpeg")).execute()
        print("🖼️ YouTube custom 1080p thumbnail uploaded!", flush=True)
    except Exception as e:
        print(f"⚠️ Thumbnail upload note: {e}", flush=True)

print("\n=== 2. Publishing 4K AI 2026 Master to Facebook Page ===", flush=True)
vault = json.load(open(os.path.join(CREDS_DIR, "fb_credentials.json"), encoding="utf-8"))
pg = (vault.get("pages") or {}).get("default") or {}
PAGE_ID = str(pg.get("page_id") or "").strip()
TOKEN = str(pg.get("page_access_token") or "").strip()
GRAPH_VER = "v21.0"
ENDPOINT = f"https://graph-video.facebook.com/{GRAPH_VER}/{PAGE_ID}/videos"
sz = os.path.getsize(VIDEO_PATH)
print(f"Uploading {os.path.basename(VIDEO_PATH)} ({sz/1e6:.1f} MB) to Facebook Page {PAGE_ID}...", flush=True)

def fb_post(data, files=None, retries=5):
    for a in range(1, retries + 1):
        try:
            r = requests.post(ENDPOINT, data=data, files=files, timeout=300)
            j = r.json()
            if r.ok and "error" not in j: return j
            err = j.get("error", j)
            print(f"  [Attempt {a}/{retries}] FB API error: {err}", flush=True)
            if isinstance(err, dict) and err.get("code") in (190, 200, 10): raise RuntimeError(str(err))
        except RuntimeError: raise
        except Exception as e: print(f"  [Attempt {a}/{retries}] Network error: {e}", flush=True)
        if a == retries: raise RuntimeError("Facebook upload failed after retries.")
        time.sleep(3 * a)

s = fb_post({"access_token": TOKEN, "upload_phase": "start", "file_size": str(sz)})
sid, vid, off, end = s["upload_session_id"], s["video_id"], int(s["start_offset"]), int(s["end_offset"])
t0 = time.time()
with open(VIDEO_PATH, "rb") as fp:
    while off < sz:
        fp.seek(off); chunk = fp.read(end - off)
        r = fb_post(
            {"access_token": TOKEN, "upload_phase": "transfer", "upload_session_id": sid, "start_offset": str(off)},
            files={"video_file_chunk": ("chunk.mp4", chunk, "application/octet-stream")},
        )
        off, end = int(r["start_offset"]), int(r["end_offset"])
        mbps = (off / 1e6) / max(0.1, time.time() - t0)
        if int(off * 100 / sz) % 5 == 0:
            print(f"  FB upload: {off*100/sz:5.1f}% ({off/1e6:.1f}/{sz/1e6:.1f} MB) | {mbps:.1f} MB/s", flush=True)

fin = fb_post({
    "access_token": TOKEN,
    "upload_phase": "finish",
    "upload_session_id": sid,
    "title": TITLE,
    "description": DESCRIPTION,
    "published": "true",
})
print(f"🎉 AI2026_FACEBOOK_PUBLISHED -> https://www.facebook.com/{PAGE_ID}/videos/{vid}/", flush=True)
