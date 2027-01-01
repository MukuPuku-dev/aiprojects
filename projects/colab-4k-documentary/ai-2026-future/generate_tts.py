"""Generate ~15-minute 8-Act (24-Scene) Gemini TTS narration + exact word-level timestamps + SRT
for '2026: The Year AI Changed Everything (And What Happens Next) — 4K Documentary'.
"""
import base64
import json
import os
import re
import subprocess
import time
from difflib import SequenceMatcher
import requests

OUT_DIR = os.path.dirname(os.path.abspath(__file__))
CH_DIR = os.path.join(OUT_DIR, "chunks_audio")
os.makedirs(CH_DIR, exist_ok=True)

GEMINI_TTS_URL = os.environ.get("GEMINI_TTS_URL", "https://mukeshpokharel-testing.hf.space/geminitts").strip()
VOICE = "Charon"
PAUSE_SEC = 0.70

# 8 Acts, 24 Scenes (~2,250 words -> ~14.5 to 15.5 minutes at measured documentary pace)
ACTS = [
    (
        "act1_turning_point",
        "Act I: The Year Everything Shifted",
        [
            (
                "s01_cold_open",
                "In twenty twenty-three, artificial intelligence learned how to talk. In twenty twenty-four, it learned how to see and hear. In twenty twenty-five, it learned how to pause and think. And in twenty twenty-six, something irreversible happened: artificial intelligence stopped waiting for human keystrokes and started acting on the world by itself. From writing entire production software systems overnight to discovering new molecules in wet labs and piloting humanoid robots on real factory floors, twenty twenty-six became the quiet inflection point where software turned into an autonomous digital workforce.",
            ),
            (
                "s02_hook_stakes",
                "Most people still think of AI as a clever chat box in a browser tab. That mental model is already obsolete. Right now, clusters of hundreds of thousands of specialized silicon chips are running around the clock, not just predicting the next word in a sentence, but planning multi-step strategies, verifying their own code, running live physics simulations, and coordinating fleets of specialized sub-agents. Today, we are going inside the breakthroughs of twenty twenty-six — how modern reasoning engines actually work, what changed beneath the hood, and what the next decade looks like when intelligence itself becomes abundant.",
            ),
            (
                "s03_timeline_leap",
                "Look at the pace of this curve. It took humanity sixty-six years to go from the Wright brothers' first flight to walking on the Moon. It took thirty years to go from the first web page to smartphones in five billion pockets. Yet in less than four years, frontier AI went from struggling to count the letters in a simple word to winning gold-medal-level scores in international mathematics and programming competitions. Twenty twenty-six did not just continue that trend — it unlocked a brand-new axis of scaling that nobody had fully tapped before.",
            ),
        ],
    ),
    (
        "act2_reasoning_scaling",
        "Act II: The Second Scaling Law — Test-Time Reasoning",
        [
            (
                "s04_pretraining_wall",
                "For years, AI progress followed one simple recipe called pre-training scaling: feed a massive neural network more internet text and more GPU compute, and it steadily gets smarter. By late twenty twenty-four, critics predicted a wall. Humanity was running out of high-quality public text on the open web. If you cannot scrape ten times more internet, how do you make AI ten times smarter? The answer that reshaped twenty twenty-six came from flipping the problem completely upside down.",
            ),
            (
                "s05_test_time_compute",
                "Instead of only spending compute while training the model once, frontier labs discovered test-time scaling — giving AI the freedom to think longer at the moment you ask a hard question. Using large-scale reinforcement learning over verifiable domains like mathematics, formal proofs, and real code execution, models learned how to branch hypotheses, catch their own mistakes, backtrack from dead ends, and self-verify answers before ever speaking a word. Just as a human grandmaster plays better chess when given ten minutes instead of ten seconds, a twenty twenty-six reasoning model grows dramatically sharper the longer it is allowed to deliberate.",
            ),
            (
                "s06_synthetic_selfplay",
                "And once an AI can verify whether its own proof compiles, whether its code passes every unit test, or whether its simulated bridge holds ten thousand tons, it no longer depends solely on human textbooks. It enters a self-play flywheel — generating millions of synthetic challenges, solving them, grading itself against ground truth, and distilling those breakthroughs into faster, cheaper models. That is why in twenty twenty-six, intelligence per dollar plunged by more than an order of magnitude even as peak reasoning soared.",
            ),
        ],
    ),
    (
        "act3_agentic_era",
        "Act III: From Chatbots to Autonomous Agent Swarms",
        [
            (
                "s07_tool_use_explosion",
                "The biggest shift regular users felt in twenty twenty-six was the transition from single-turn prompts to long-horizon autonomous agents. A chatbot answers a question and stops. An agent receives a goal, inspects your workspace, opens a terminal, queries live documentation, edits twenty files, runs the test suite, inspects visual screenshots in a real browser, diagnoses a failing shader, and ships a verified pull request — sometimes working reliably for hours without losing the thread.",
            ),
            (
                "s08_multi_agent_swarms",
                "Even more transformative was the rise of multi-agent orchestration. Rather than asking one giant generalist model to juggle an entire project in a single context window, twenty twenty-six agent platforms spin up coordinated teams: a planner breaks down the architecture, parallel researcher agents map the codebase, specialist builder agents edit isolated branches, and an independent verifier agent audits every diff before anything merges. Standardized protocols like the Model Context Protocol wired these agents directly into cloud GPUs, databases, design tools, email, and live browsers.",
            ),
            (
                "s09_software_factory",
                "This turned software engineering from typing syntax line by line into directing an orchestra of tireless junior and senior engineers. Solo creators in twenty twenty-six routinely built full-stack applications, animated four-K documentaries, and automated research pipelines that previously required a twenty-person studio. The bottleneck was no longer typing speed or boilerplate — it became taste, clear problem framing, and rigorous verification.",
            ),
        ],
    ),
    (
        "act4_world_models",
        "Act IV: World Models, Native Multimodality & Live Simulation",
        [
            (
                "s10_native_multimodal",
                "Earlier AI systems bolted vision and audio onto text models like clunky adapters. By twenty twenty-six, frontier models became natively multimodal from the ground up — ingesting video streams, spatial audio, documents, code, and live screen feeds inside one unified neural representation. You could point a camera at a broken circuit board or a live math notebook, speak naturally with zero awkward turn-taking delays, and watch an AI guide your hands in real time with sub-second latency.",
            ),
            (
                "s11_generative_video_cinema",
                "Creative media crossed an equally astonishing threshold. Generative video models stopped producing shimmering three-second fever dreams and began maintaining consistent lighting, character identity, camera physics, and synchronized foley audio across multi-shot scenes. Filmmakers and educators could direct virtual cameras, edit individual objects inside existing footage, and render cinema-grade visual effects from a laptop.",
            ),
            (
                "s12_interactive_world_models",
                "Beneath the surface lay an even deeper breakthrough: real-time interactive world models. Instead of passively predicting pixels in a pre-rendered clip, neural world simulators learned intuitive physics — gravity, collisions, fluid motion, object permanence — generating playable, steerable 3D environments at twenty-four frames per second directly from a prompt or a single photograph. These virtual worlds became infinite training gyms where robots and autonomous agents could practice millions of rare edge cases safely before ever touching physical hardware.",
            ),
        ],
    ),
    (
        "act5_embodied_robotics",
        "Act V: AI Enters the Physical World — Humanoid Robotics",
        [
            (
                "s13_vla_breakthrough",
                "For decades, robotics lagged far behind software because the real world is messy, slippery, and unpredictable. A robot arm programmed to weld one car door failed completely if a bolt shifted by three millimeters. In twenty twenty-six, vision-language-action models shattered that rigidity. By feeding raw camera streams and natural-language goals directly into unified neural policies, robots began generalizing to unfamiliar objects, folding wrinkled laundry, sorting irregular warehouse bins, and recovering gracefully when an item slipped from their grip.",
            ),
            (
                "s14_sim_to_real",
                "The secret sauce was simulation-to-reality transfer powered by GPU physics engines and neural world models. A humanoid robot can now practice ten thousand years of walking, balancing, and delicate two-handed manipulation inside accelerated GPU simulations over a single weekend — then download those trained weights into physical actuators on Monday morning and walk smoothly across uneven concrete.",
            ),
            (
                "s15_factories_and_homes",
                "By late twenty twenty-six, general-purpose humanoids moved out of staged demo videos into paid pilot fleets inside automotive factories, logistics centers, and semiconductor fabs. They are not yet folding every sock in every suburban living room — battery density, tactile fingertips, and unit cost still have hills to climb — yet the trajectory is unmistakable. Intelligence is no longer trapped behind glass screens; it is growing hands, eyes, and legs.",
            ),
        ],
    ),
    (
        "act6_ai_science",
        "Act VI: AI for Science — Medicine, Materials & Mathematics",
        [
            (
                "s16_biology_medicine",
                "While social media debated AI chatbots, the quietest and most profound revolution of twenty twenty-six unfolded inside biology and medicine. Next-generation biomolecular foundation models moved far beyond predicting static protein shapes to designing brand-new enzymes, targeted antibodies, and small-molecule binders from scratch — cutting early-stage drug discovery timelines from years of trial-and-error down to weeks of precision computation.",
            ),
            (
                "s17_materials_energy",
                "The same paradigm swept materials science and clean energy. Autonomous self-driving laboratories paired AI hypothesis generators with robotic synthesis benches to screen millions of candidate crystal structures for solid-state batteries, carbon-capture sorbents, and next-generation solar catalysts. In nuclear fusion reactors, real-time reinforcement learning controllers sculpted superheated plasma magnetic fields thousands of times per second, preventing instabilities faster than any human operator could blink.",
            ),
            (
                "s18_math_and_physics",
                "Even pure mathematics and theoretical computer science felt the tremor. AI proof assistants integrated directly with formal verification languages like Lean, helping mathematicians uncover hidden lemmas, close decades-old gaps in combinatorics, and verify thousand-page proofs with absolute logical certainty. For the first time in history, humanity gained an inexhaustible scientific collaborator that reads every paper ever published and never tires of checking one more conjecture.",
            ),
        ],
    ),
    (
        "act7_infrastructure_economy",
        "Act VII: The Gigawatt Race, Jobs & Global Governance",
        [
            (
                "s19_gigawatt_datacenters",
                "All of this digital intelligence carries a massive physical footprint. Twenty twenty-six ignited the largest infrastructure build-out since electrification and the interstate highway system. Tech giants raced to construct gigawatt-scale AI datacenters packed with liquid-cooled accelerators, driving surging demand for grid upgrades, geothermal plants, solar storage, and revived nuclear reactors. At the same time, dramatic advances in quantization, sparse mixture-of-experts architectures, and custom inference silicon brought shockingly capable models straight onto laptops and smartphones with zero cloud latency.",
            ),
            (
                "s20_workforce_shift",
                "Economically, twenty twenty-six forced every industry to confront a hard truth: AI does not replace entire professions overnight, yet it unbundles and transforms almost every knowledge workflow at breakneck speed. Routine coding, translation, customer triage, financial drafting, and basic design compressed from days into minutes. The sharpest divide opened not between humans and machines, but between people who learned to orchestrate AI systems with deep domain judgment and organizations that clung to pre-AI habits.",
            ),
            (
                "s21_safety_alignment",
                "With greater autonomy came urgent new stakes. As AI agents gained access to bank APIs, production servers, and scientific labs, cybersecurity, prompt-injection defense, watermarking, and mechanistic interpretability moved from academic sidelines to mission-critical engineering. Researchers began mapping internal neural circuits like neuroscientists studying a living brain — working to ensure that increasingly capable systems remain transparent, steerable, and aligned with human values.",
            ),
        ],
    ),
    (
        "act8_future_horizon",
        "Act VIII: 2027 to 2035 — The Next Frontier",
        [
            (
                "s22_recursive_research",
                "So where does this trajectory carry us from twenty twenty-seven to twenty thirty-five? The defining milestone ahead is recursive research acceleration: AI systems that help design faster chips, invent more efficient training algorithms, and compress a century of scientific discovery into a single decade. We are moving toward a world of continuous personal AI companions that remember your long-term goals, protect your attention, tutor every child one-on-one in any language on Earth, and bring specialist-level medical diagnostics to the remotest mountain village.",
            ),
            (
                "s23_human_edge",
                "Yet even in an era of abundant machine intelligence, one truth stands taller than ever. Algorithms can optimize an objective function at superhuman speed, but they do not live a human life. Curiosity, empathy, moral courage, artistic meaning, and deciding what future is actually worth building remain deeply, irreplaceably human responsibilities. Technology amplifies intent — it does not choose our values for us.",
            ),
            (
                "s24_outro",
                "Twenty twenty-six was the year artificial intelligence graduated from an impressive curiosity into the foundational engine of the twenty-first century. Whether the next ten years bring an unprecedented renaissance in medicine, energy, and human creativity depends on the choices engineers, leaders, and everyday citizens make right now. What breakthrough from twenty twenty-six surprised you most — autonomous AI agents, humanoid robots, or AI-accelerated science? Share your prediction for twenty twenty-seven in the comments, and subscribe for more four-K deep dives into the future of technology and science.",
            ),
        ],
    ),
]


def norm_tok(w):
    return re.sub(r"[^a-z0-9]+", "", str(w or "").lower())


def probe_dur(path):
    r = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", path],
        capture_output=True, text=True, check=True,
    )
    return float(r.stdout.strip())


def align_words(script_words, api_ts, total_dur):
    n_s = len(script_words)
    if n_s == 0:
        return []
    if api_ts and len(api_ts) >= 2:
        norm_s = [norm_tok(w) for w in script_words]
        norm_a = [norm_tok(it.get("word") or it.get("text") or "") for it in api_ts]
        assigned = [None] * n_s
        sm = SequenceMatcher(None, norm_s, norm_a, autojunk=False)
        for i_s, i_a, size in sm.get_matching_blocks():
            for k in range(size):
                it = api_ts[i_a + k]
                s = max(0.0, float(it.get("start", 0.0)))
                e = max(s + 0.05, float(it.get("end", s + 0.22)))
                assigned[i_s + k] = (s, e)
        t_min = max(0.0, float(api_ts[0].get("start", 0.0)))
        t_max = min(total_dur, max(t_min + 0.5, float(api_ts[-1].get("end", total_dur - 0.2))))
        idx = 0
        while idx < n_s:
            if assigned[idx] is not None:
                idx += 1
                continue
            j = idx
            while j < n_s and assigned[j] is None:
                j += 1
            t0 = assigned[idx - 1][1] if idx > 0 and assigned[idx - 1] is not None else t_min
            t1 = assigned[j][0] if j < n_s and assigned[j] is not None else t_max
            if t1 <= t0 + 0.04:
                t1 = min(total_dur, t0 + max(0.08 * (j - idx), 0.12))
            weights = [max(2.0, float(len(norm_tok(script_words[k])))) for k in range(idx, j)]
            tot_w = sum(weights) or 1.0
            cur = t0
            for off, wt in enumerate(weights):
                wd = (t1 - t0) * (wt / tot_w)
                assigned[idx + off] = (cur, max(cur + 0.05, cur + wd))
                cur += wd
            idx = j
        out, prev = [], 0.0
        for sw, pair in zip(script_words, assigned):
            s, e = pair if pair else (prev, prev + 0.25)
            out.append({"word": sw, "start": round(max(0.0, s), 3), "end": round(max(s + 0.05, e), 3)})
            prev = e
        return out
    weights = [max(2.0, float(len(norm_tok(w)))) for w in script_words]
    tot_w = sum(weights) or 1.0
    speech_dur = max(1.0, total_dur - 0.4)
    cur, out = 0.1, []
    for sw, wt in zip(script_words, weights):
        wd = speech_dur * (wt / tot_w)
        out.append({"word": sw, "start": round(cur, 3), "end": round(cur + wd, 3)})
        cur += wd
    return out


def synth_act(act_idx, act_id, act_title, scenes):
    wav_path = os.path.join(CH_DIR, f"act_{act_idx:02d}.wav")
    ts_path = os.path.join(CH_DIR, f"act_{act_idx:02d}.json")
    script_words = []
    scene_ranges = []
    for sid, txt in scenes:
        w0 = len(script_words)
        toks = txt.strip().split()
        script_words.extend(toks)
        scene_ranges.append((sid, w0, len(script_words)))

    if os.path.exists(wav_path) and os.path.exists(ts_path) and os.path.getsize(wav_path) > 40000:
        meta = json.load(open(ts_path, encoding="utf-8"))
        print(f"[CACHE] Act {act_idx} ({act_title}): {meta['duration']:.2f}s, {len(meta['words'])} words", flush=True)
        return wav_path, meta, scene_ranges

    full_text = " ".join(s[1].strip() for s in scenes)
    prompt = f"[Warm, clear, resonant documentary narrator at a steady natural pace, full voice] {full_text}"

    for attempt in range(1, 5):
        try:
            print(f"[TTS] Act {act_idx}/8 ({len(script_words)} words, attempt {attempt})...", flush=True)
            r = requests.post(
                GEMINI_TTS_URL,
                json={"prompt": prompt, "voice": VOICE, "timestamps": True, "language": "en"},
                timeout=240,
            )
            if r.status_code == 200:
                data = r.json()
                b64 = data.get("audioBase64") or data.get("audio")
                if b64:
                    mime = str(data.get("mimeType") or "audio/pcm;rate=24000").lower()
                    raw_bytes = base64.b64decode(b64)
                    if "pcm" in mime or "l16" in mime:
                        m = re.search(r"rate=(\d+)", mime)
                        rate = int(m.group(1)) if m else 24000
                        raw_pcm = os.path.join(CH_DIR, f"act_{act_idx:02d}_raw.pcm")
                        with open(raw_pcm, "wb") as f:
                            f.write(raw_bytes)
                        subprocess.run(
                            ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "s16le", "-ar", str(rate), "-ac", "1", "-i", raw_pcm, "-ar", "48000", "-ac", "2", wav_path],
                            check=True,
                        )
                    else:
                        ext = ".mp3" if ("mp3" in mime or "mpeg" in mime) else ".wav"
                        raw_p = os.path.join(CH_DIR, f"act_{act_idx:02d}_raw{ext}")
                        with open(raw_p, "wb") as f:
                            f.write(raw_bytes)
                        subprocess.run(
                            ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", raw_p, "-ar", "48000", "-ac", "2", wav_path],
                            check=True,
                        )
                    dur = probe_dur(wav_path)
                    raw_ts = data.get("timestamps") or data.get("wordTimestamps") or []
                    api_ts = [
                        {"word": str(it.get("word") or it.get("text") or "").strip(), "start": float(it.get("start", 0.0)), "end": float(it.get("end", 0.25))}
                        for it in raw_ts if str(it.get("word") or it.get("text") or "").strip()
                    ]
                    aligned = align_words(script_words, api_ts, dur)
                    meta = {"act_id": act_id, "act_title": act_title, "duration": round(dur, 3), "words": aligned, "exact_ts": bool(api_ts)}
                    with open(ts_path, "w", encoding="utf-8") as f:
                        json.dump(meta, f, ensure_ascii=False, indent=2)
                    print(f"  ✅ Act {act_idx} ready: {dur:.2f}s (exact_ts={bool(api_ts)})", flush=True)
                    return wav_path, meta, scene_ranges
            print(f"  ⚠️ HTTP {r.status_code}: {r.text[:200]}", flush=True)
        except Exception as exc:
            print(f"  ⚠️ Attempt {attempt} error: {exc}", flush=True)
        time.sleep(3 * attempt)
    raise RuntimeError(f"Failed TTS for Act {act_idx}")


def fmt_srt_time(sec):
    ms = int(round(max(0.0, sec) * 1000))
    h, rem = divmod(ms, 3600000)
    m, rem = divmod(rem, 60000)
    s, ms = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def main():
    all_words, all_scenes, all_acts, concat_parts = [], [], [], []
    silence_wav = os.path.join(CH_DIR, "silence_pause.wav")
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", f"{PAUSE_SEC:.3f}", silence_wav],
        check=True,
    )

    offset = 0.0
    for idx, (act_id, act_title, scenes) in enumerate(ACTS, start=1):
        wav_path, meta, scene_ranges = synth_act(idx, act_id, act_title, scenes)
        act_start = offset
        act_dur = float(meta["duration"])
        words = meta["words"]
        shifted_words = [
            {"word": w["word"], "start": round(w["start"] + offset, 3), "end": round(w["end"] + offset, 3)}
            for w in words
        ]
        all_words.extend(shifted_words)

        for si, (sid, w0, w1) in enumerate(scene_ranges):
            sw = shifted_words[w0:w1]
            s_start = act_start if si == 0 else all_scenes[-1]["end"]
            if si == len(scene_ranges) - 1:
                s_end = act_start + act_dur
            else:
                cur_e = sw[-1]["end"] if sw else s_start + 20.0
                nxt_s = shifted_words[scene_ranges[si + 1][1]]["start"] if scene_ranges[si + 1][1] < len(shifted_words) else cur_e
                s_end = 0.5 * (cur_e + nxt_s) if nxt_s > cur_e else cur_e
            all_scenes.append({
                "id": sid, "act": idx, "act_title": act_title,
                "start": round(s_start, 3), "end": round(s_end, 3), "duration": round(s_end - s_start, 3),
            })

        all_acts.append({"act": idx, "id": act_id, "title": act_title, "start": round(act_start, 3), "end": round(act_start + act_dur, 3)})
        concat_parts.append(wav_path)
        offset += act_dur
        if idx < len(ACTS):
            concat_parts.append(silence_wav)
            offset += PAUSE_SEC

    concat_txt = os.path.join(CH_DIR, "concat.txt")
    with open(concat_txt, "w", encoding="utf-8") as f:
        for p in concat_parts:
            f.write(f"file '{p.replace(chr(92), '/')}'\n")

    master_mp3 = os.path.join(OUT_DIR, "ai-2026-narration.mp3")
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", concat_txt, "-c:a", "libmp3lame", "-b:a", "192k", "-ar", "48000", "-ac", "2", master_mp3],
        check=True,
    )
    total_dur = probe_dur(master_mp3)

    ts_out = os.path.join(OUT_DIR, "ai-2026-word-timestamps.json")
    with open(ts_out, "w", encoding="utf-8") as f:
        json.dump({"duration": round(total_dur, 3), "acts": all_acts, "scenes": all_scenes, "words": all_words}, f, ensure_ascii=False, indent=2)

    srt_out = os.path.join(OUT_DIR, "ai-2026-captions.srt")
    lines, idx_c = [], 1
    for i in range(0, len(all_words), 7):
        chunk = all_words[i:i + 7]
        if not chunk:
            continue
        lines.append(f"{idx_c}\n{fmt_srt_time(chunk[0]['start'])} --> {fmt_srt_time(chunk[-1]['end'])}\n{' '.join(w['word'] for w in chunk)}\n")
        idx_c += 1
    with open(srt_out, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    print(f"\n🎉 AI 2026 MASTER NARRATION READY: {total_dur/60:.2f} min ({total_dur:.1f}s) | {len(all_words)} words | {len(all_scenes)} scenes")
    for a in all_acts:
        m, s = divmod(int(a["start"]), 60)
        print(f"  {m:02d}:{s:02d}  {a['title']}")


if __name__ == "__main__":
    main()
