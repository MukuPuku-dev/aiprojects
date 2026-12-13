"""Procedural Non-Verbal Audio Synthesizer for Human Evolution 3D Videos.

Generates a 48 kHz stereo 16-bit WAV track synchronized to exact era boundaries:
- Era-specific ambient soundscape beds (rain/wind, water stream, bronze percussion,
  classical harmonic shimmer, industrial mechanical rhythm, modern synth pad)
- Ascending harmonic "level-up" transition chime at every era boundary
- Crisp subtle metric ticks as the HUD efficiency bar fills up
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, lfilter


SAMPLE_RATE = 48000


def _lowpass(signal: np.ndarray, cutoff_hz: float, sr: int = SAMPLE_RATE, order: int = 3) -> np.ndarray:
    nyq = 0.5 * sr
    norm = max(1e-4, min(0.99, cutoff_hz / nyq))
    b, a = butter(order, norm, btype="low")
    return lfilter(b, a, signal)


def _bandpass(signal: np.ndarray, low_hz: float, high_hz: float, sr: int = SAMPLE_RATE, order: int = 2) -> np.ndarray:
    nyq = 0.5 * sr
    lo = max(1e-4, min(0.98, low_hz / nyq))
    hi = max(lo + 1e-3, min(0.99, high_hz / nyq))
    b, a = butter(order, [lo, hi], btype="band")
    return lfilter(b, a, signal)


def _brown_noise(rng: np.random.Generator, n: int) -> np.ndarray:
    white = rng.standard_normal(n)
    brown = np.cumsum(white)
    brown -= np.mean(brown)
    peak = np.max(np.abs(brown)) + 1e-8
    return brown / peak


def _synth_era_bed(profile: str, n: int, sr: int, seed: int) -> np.ndarray:
    """Return stereo (n, 2) float64 ambient bed for the given sfx_profile."""
    rng = np.random.default_rng(seed)
    t = np.arange(n, dtype=np.float64) / sr
    left = np.zeros(n, dtype=np.float64)
    right = np.zeros(n, dtype=np.float64)

    if profile == "primal_rain":
        n_l = _bandpass(rng.standard_normal(n), 350.0, 2400.0, sr)
        n_r = _bandpass(rng.standard_normal(n), 380.0, 2600.0, sr)
        swell = 0.72 + 0.28 * np.sin(2.0 * np.pi * 0.22 * t)
        rumble = _lowpass(_brown_noise(rng, n), 140.0, sr) * 0.35
        left = (n_l * 0.22 + rumble) * swell
        right = (n_r * 0.22 + rumble) * (0.72 + 0.28 * np.cos(2.0 * np.pi * 0.19 * t))
        # Soft water droplet plinks
        drop_count = max(4, int(n / sr * 2.5))
        for _ in range(drop_count):
            pos = int(rng.integers(0, max(1, n - int(0.12 * sr))))
            d_len = min(int(0.09 * sr), n - pos)
            dt = np.arange(d_len) / sr
            f0 = rng.uniform(520.0, 1280.0)
            chirp = np.sin(2.0 * np.pi * (f0 * dt + 650.0 * dt * dt)) * np.exp(-dt * 42.0) * 0.08
            pan = rng.uniform(0.25, 0.75)
            left[pos : pos + d_len] += chirp * (1.0 - pan)
            right[pos : pos + d_len] += chirp * pan

    elif profile == "primal_wind":
        b_l = _bandpass(_brown_noise(rng, n), 90.0, 620.0, sr)
        b_r = _bandpass(_brown_noise(rng, n), 100.0, 680.0, sr)
        lfo = 0.65 + 0.35 * np.sin(2.0 * np.pi * 0.18 * t)
        drone = np.sin(2.0 * np.pi * 65.41 * t) * 0.08
        left = b_l * 0.35 * lfo + drone
        right = b_r * 0.35 * (0.65 + 0.35 * np.sin(2.0 * np.pi * 0.18 * t + 0.9)) + drone

    elif profile == "water_stream":
        s_l = _bandpass(rng.standard_normal(n), 450.0, 3200.0, sr)
        s_r = _bandpass(rng.standard_normal(n), 420.0, 3000.0, sr)
        babble = 0.75 + 0.25 * np.sin(2.0 * np.pi * 0.7 * t) * np.sin(2.0 * np.pi * 0.23 * t)
        warm = np.sin(2.0 * np.pi * 110.0 * t) * 0.06 + np.sin(2.0 * np.pi * 165.0 * t) * 0.04
        left = s_l * 0.20 * babble + warm
        right = s_r * 0.20 * babble + warm

    elif profile == "bronze_wood":
        # Warm earthy drone + soft rhythmic wooden/marimba pulses
        drone = (
            np.sin(2.0 * np.pi * 98.0 * t) * 0.09
            + np.sin(2.0 * np.pi * 146.83 * t) * 0.06
            + np.sin(2.0 * np.pi * 196.0 * t) * 0.04
        )
        left = drone.copy()
        right = drone.copy()
        notes = [196.0, 220.0, 261.63, 293.66, 329.63]
        step = int(0.42 * sr)
        for idx, pos in enumerate(range(0, n - int(0.15 * sr), step)):
            d_len = min(int(0.22 * sr), n - pos)
            dt = np.arange(d_len) / sr
            freq = notes[idx % len(notes)]
            hit = (np.sin(2.0 * np.pi * freq * dt) + 0.3 * np.sin(2.0 * np.pi * 2.0 * freq * dt))
            hit *= np.exp(-dt * 16.0) * 0.09
            pan = 0.35 if idx % 2 == 0 else 0.65
            left[pos : pos + d_len] += hit * (1.0 - pan)
            right[pos : pos + d_len] += hit * pan

    elif profile == "classical_flow":
        # Airy fifths + gentle crystalline shimmer
        freqs = [130.81, 196.00, 261.63, 329.63, 392.00]
        pad_l = np.zeros(n, dtype=np.float64)
        pad_r = np.zeros(n, dtype=np.float64)
        for i, f in enumerate(freqs):
            amp = 0.065 / (1.0 + 0.35 * i)
            pad_l += np.sin(2.0 * np.pi * (f - 0.15 * i) * t) * amp
            pad_r += np.sin(2.0 * np.pi * (f + 0.15 * i) * t) * amp
        air = _bandpass(rng.standard_normal(n), 800.0, 3500.0, sr) * 0.04
        left = pad_l + air
        right = pad_r + air

    elif profile == "industrial_steam":
        # Rhythmic chugging low-pass pulse + metallic steam hiss
        pulse_hz = 2.5
        chug = 0.5 + 0.5 * np.maximum(0.0, np.sin(2.0 * np.pi * pulse_hz * t)) ** 2
        hiss_l = _bandpass(rng.standard_normal(n), 1200.0, 4800.0, sr) * chug * 0.11
        hiss_r = _bandpass(rng.standard_normal(n), 1100.0, 4600.0, sr) * chug * 0.11
        machinery = _lowpass(
            np.sin(2.0 * np.pi * 73.42 * t) * 0.14
            + np.sin(2.0 * np.pi * 110.0 * t) * 0.08
            + np.sign(np.sin(2.0 * np.pi * 36.71 * t)) * 0.05,
            260.0,
            sr,
        )
        left = machinery * (0.75 + 0.25 * chug) + hiss_l
        right = machinery * (0.75 + 0.25 * chug) + hiss_r

    else:  # modern_synth
        # Lush futuristic major-9th stereo pad + subtle crystalline arpeggio
        chord = [130.81, 196.00, 246.94, 293.66, 329.63, 392.00]
        pad_l = np.zeros(n, dtype=np.float64)
        pad_r = np.zeros(n, dtype=np.float64)
        for i, f in enumerate(chord):
            amp = 0.055 / (1.0 + 0.22 * i)
            detune = 0.35 + 0.1 * i
            pad_l += np.sin(2.0 * np.pi * (f - detune) * t) * amp
            pad_r += np.sin(2.0 * np.pi * (f + detune) * t) * amp
        shimmer = 0.8 + 0.2 * np.sin(2.0 * np.pi * 0.45 * t)
        left = pad_l * shimmer
        right = pad_r * shimmer
        arp = [523.25, 659.25, 783.99, 987.77, 1046.50]
        step = int(0.28 * sr)
        for idx, pos in enumerate(range(0, n - int(0.2 * sr), step)):
            d_len = min(int(0.25 * sr), n - pos)
            dt = np.arange(d_len) / sr
            f = arp[idx % len(arp)]
            ping = np.sin(2.0 * np.pi * f * dt) * np.exp(-dt * 12.0) * 0.045
            pan = 0.3 + 0.4 * ((idx % 3) / 2.0)
            left[pos : pos + d_len] += ping * (1.0 - pan)
            right[pos : pos + d_len] += ping * pan

    return np.stack([left, right], axis=1)


def _synth_level_up_chime(era_idx: int, sr: int = SAMPLE_RATE) -> np.ndarray:
    """Crisp ascending harmonic chime with soft tail for era transitions."""
    dur = 1.45
    n = int(dur * sr)
    t = np.arange(n, dtype=np.float64) / sr
    # Pitch rises subtly with each successive era
    root = 261.63 * (2.0 ** (era_idx * 2.0 / 12.0))
    ratios = [1.0, 1.25, 1.5, 2.0]
    out_l = np.zeros(n, dtype=np.float64)
    out_r = np.zeros(n, dtype=np.float64)

    for i, r in enumerate(ratios):
        onset = int(i * 0.065 * sr)
        if onset >= n:
            break
        seg_n = n - onset
        dt = np.arange(seg_n, dtype=np.float64) / sr
        f = root * r
        # Blend sine + soft triangle overtone
        tone = (
            0.72 * np.sin(2.0 * np.pi * f * dt)
            + 0.20 * np.sin(2.0 * np.pi * 2.0 * f * dt)
            + 0.08 * np.sin(2.0 * np.pi * 3.0 * f * dt)
        )
        attack = np.minimum(1.0, dt / 0.012)
        decay = np.exp(-dt * (2.6 + 0.35 * i))
        env = attack * decay * 0.14
        pan = 0.32 + 0.12 * i
        out_l[onset:] += tone * env * (1.0 - pan)
        out_r[onset:] += tone * env * pan

    # Subtle whoosh swell underneath
    whoosh_env = np.sin(np.pi * np.minimum(1.0, t / 0.55)) ** 2 * (t < 0.55)
    rng = np.random.default_rng(1000 + era_idx)
    whoosh = _bandpass(rng.standard_normal(n), 280.0, 1400.0, sr) * whoosh_env * 0.09
    out_l += whoosh
    out_r += whoosh
    return np.stack([out_l, out_r], axis=1)


def _synth_metric_tick(sr: int = SAMPLE_RATE) -> np.ndarray:
    """Ultra-subtle crisp tick for HUD progress bar motion."""
    n = int(0.025 * sr)
    dt = np.arange(n, dtype=np.float64) / sr
    tick = np.sin(2.0 * np.pi * 1680.0 * dt) * np.exp(-dt * 180.0) * 0.032
    return np.stack([tick, tick], axis=1)


def synthesize_episode_audio(
    episode: Dict[str, Any],
    duration_per_era: float,
    output_wav_path: str | Path,
    sr: int = SAMPLE_RATE,
) -> Path:
    """Generate a full synchronized stereo WAV track for an episode."""
    eras = episode["eras"]
    num_eras = len(eras)
    total_duration = float(num_eras) * float(duration_per_era)
    total_samples = int(round(total_duration * sr))
    mix = np.zeros((total_samples, 2), dtype=np.float64)

    fade_sec = min(0.75, duration_per_era * 0.18)
    fade_n = max(1, int(fade_sec * sr))

    for i, era in enumerate(eras):
        start_s = int(round(i * duration_per_era * sr))
        end_s = int(round((i + 1) * duration_per_era * sr)) if i < num_eras - 1 else total_samples
        # Overlap slightly for smooth crossfade
        pad_pre = fade_n // 2 if i > 0 else 0
        pad_post = fade_n // 2 if i < num_eras - 1 else 0
        seg_start = max(0, start_s - pad_pre)
        seg_end = min(total_samples, end_s + pad_post)
        seg_len = seg_end - seg_start
        if seg_len <= 0:
            continue

        bed = _synth_era_bed(era.get("sfx_profile", "modern_synth"), seg_len, sr, seed=episode["id"] * 100 + i)
        env = np.ones(seg_len, dtype=np.float64)
        fin = min(fade_n, seg_len // 3)
        fout = min(fade_n, seg_len // 3)
        if fin > 1:
            env[:fin] = np.linspace(0.0, 1.0, fin)
        if fout > 1:
            env[-fout:] = np.linspace(1.0, 0.0, fout)
        mix[seg_start:seg_end] += bed * env[:, None]

        # Era transition level-up chime
        if i > 0:
            chime = _synth_level_up_chime(i, sr)
            c_len = min(len(chime), total_samples - start_s)
            if c_len > 0:
                mix[start_s : start_s + c_len] += chime[:c_len]

        # Subtle metric ticks during the middle of each era as bar rises
        tick = _synth_metric_tick(sr)
        for k in range(3):
            t_pos = start_s + int((0.28 + 0.22 * k) * duration_per_era * sr)
            t_len = min(len(tick), total_samples - t_pos)
            if t_pos >= 0 and t_len > 0:
                mix[t_pos : t_pos + t_len] += tick[:t_len]

    # Gentle intro chime at 0.15s
    intro = _synth_level_up_chime(0, sr) * 0.75
    i_start = int(0.15 * sr)
    i_len = min(len(intro), total_samples - i_start)
    if i_len > 0:
        mix[i_start : i_start + i_len] += intro[:i_len]

    # Global 0.35s fade-in and 0.8s fade-out
    g_in = min(int(0.35 * sr), total_samples // 4)
    g_out = min(int(0.80 * sr), total_samples // 4)
    if g_in > 1:
        mix[:g_in] *= np.linspace(0.0, 1.0, g_in)[:, None]
    if g_out > 1:
        mix[-g_out:] *= np.linspace(1.0, 0.0, g_out)[:, None]

    # Soft limiter + -1 dBFS normalization
    mix = np.tanh(mix * 1.15)
    peak = float(np.max(np.abs(mix))) + 1e-8
    mix = mix * (0.89 / peak)

    out_path = Path(output_wav_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    pcm16 = np.clip(mix * 32767.0, -32768, 32767).astype(np.int16)
    wavfile.write(str(out_path), sr, pcm16)
    return out_path
