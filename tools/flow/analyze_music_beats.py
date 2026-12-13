import json
import os
import subprocess
import sys
import numpy as np


def analyze_audio(audio_path: str, out_json: str, ffmpeg_bin: str = "ffmpeg") -> None:
    sr = 22050
    cmd = [
        ffmpeg_bin,
        "-v", "error",
        "-i", audio_path,
        "-ac", "1",
        "-ar", str(sr),
        "-f", "f32le",
        "-",
    ]
    creationflags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=creationflags)
    if proc.returncode != 0 or not proc.stdout:
        raise RuntimeError(f"FFmpeg decode failed: {proc.stderr.decode('utf-8', errors='replace')[:300]}")

    samples = np.frombuffer(proc.stdout, dtype=np.float32)
    if samples.size < sr // 4:
        raise RuntimeError("Audio file is too short to analyze.")

    duration_sec = float(samples.size) / sr
    analysis_fps = 100
    hop = max(1, int(round(sr / analysis_fps)))
    n_fft = 1024
    window = np.hanning(n_fft).astype(np.float32)
    freqs = np.fft.rfftfreq(n_fft, d=1.0 / sr)

    bass_mask = (freqs >= 25) & (freqs < 180)
    mid_mask = (freqs >= 180) & (freqs < 2000)
    high_mask = (freqs >= 2000) & (freqs <= 9000)

    n_frames = max(1, int(np.ceil(samples.size / hop)))
    bass = np.zeros(n_frames, dtype=np.float32)
    mid = np.zeros(n_frames, dtype=np.float32)
    high = np.zeros(n_frames, dtype=np.float32)
    energy = np.zeros(n_frames, dtype=np.float32)
    flux = np.zeros(n_frames, dtype=np.float32)

    prev_log_mag = None
    for i in range(n_frames):
        start = i * hop
        chunk = samples[start : start + n_fft]
        if chunk.size < n_fft:
            chunk = np.pad(chunk, (0, n_fft - chunk.size))
        energy[i] = float(np.sqrt(np.mean(chunk * chunk) + 1e-12))
        spec = np.abs(np.fft.rfft(chunk * window))
        bass[i] = float(np.mean(spec[bass_mask]))
        mid[i] = float(np.mean(spec[mid_mask]))
        high[i] = float(np.mean(spec[high_mask]))
        # Log-compressed spectral flux (standard MIR onset detector: catches fast piano/bell/melody notes cleanly!)
        log_mag = np.log1p(12.0 * spec)
        if prev_log_mag is not None:
            diff = log_mag - prev_log_mag
            flux[i] = float(np.sum(np.maximum(diff, 0.0)))
        prev_log_mag = log_mag

    def norm01(arr: np.ndarray) -> np.ndarray:
        hi = float(np.percentile(arr, 98)) if arr.size else 1.0
        if hi < 1e-9:
            return np.zeros_like(arr)
        return np.clip(arr / hi, 0.0, 1.0)

    bass_n = norm01(bass)
    mid_n = norm01(mid)
    high_n = norm01(high)
    energy_n = norm01(energy)
    flux_n = norm01(flux)

    # Fully auto-adaptive onset detection using robust MAD (Median Absolute Deviation) of local flux!
    # Automatically adapts to sparse piano/bell tracks vs loud compressed EDM/Phonk tracks.
    min_gap = max(1, int(round(0.075 * analysis_fps)))
    win_half = int(round(0.20 * analysis_fps))
    active_flux = flux_n[energy_n > 0.05]
    if active_flux.size >= 20:
        med = float(np.median(active_flux))
        mad = float(np.median(np.abs(active_flux - med)))
        # Robust adaptive offset: clean & sensitive on sparse tracks, tight on busy loud tracks
        auto_delta = float(np.clip(mad * 1.45, 0.055, 0.145))
    else:
        auto_delta = 0.08

    onsets = []
    last_peak = -min_gap
    for i in range(1, n_frames - 1):
        if i - last_peak < min_gap:
            continue
        lo = max(0, i - win_half)
        hi = min(n_frames, i + win_half + 1)
        local_thresh = float(np.median(flux_n[lo:hi])) + auto_delta
        if flux_n[i] > local_thresh and flux_n[i] >= flux_n[i - 1] and flux_n[i] >= flux_n[i + 1] and energy_n[i] > 0.05:
            onsets.append(round(i / analysis_fps, 3))
            last_peak = i

    # Estimate BPM from median inter-onset interval (folded into 75–175 BPM)
    bpm = 120
    if len(onsets) >= 4:
        diffs = np.diff(np.array(onsets, dtype=np.float32))
        diffs = diffs[(diffs >= 0.22) & (diffs <= 1.2)]
        if diffs.size >= 3:
            med_ioi = float(np.median(diffs))
            est = 60.0 / max(0.1, med_ioi)
            while est < 75:
                est *= 2.0
            while est > 175:
                est /= 2.0
            bpm = int(round(est))

    payload = {
        "analysisVersion": 5,
        "autoThreshold": round(auto_delta, 4),
        "durationSec": round(duration_sec, 3),
        "analysisFps": analysis_fps,
        "bpm": bpm,
        "onsetCount": len(onsets),
        "onsets": onsets,
        "flux": [round(float(x), 3) for x in flux_n],
        "bass": [round(float(x), 3) for x in bass_n],
        "mid": [round(float(x), 3) for x in mid_n],
        "high": [round(float(x), 3) for x in high_n],
        "energy": [round(float(x), 3) for x in energy_n],
    }
    os.makedirs(os.path.dirname(os.path.abspath(out_json)), exist_ok=True)
    with open(out_json, "w", encoding="utf-8") as f:
        json.dump(payload, f)
    print(f"OK duration={payload['durationSec']}s bpm={bpm} onsets={len(onsets)} frames={n_frames}")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        raise SystemExit("Usage: analyze_music_beats.py <audio_path> <out_json> [ffmpeg_bin]")
    analyze_audio(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "ffmpeg")
