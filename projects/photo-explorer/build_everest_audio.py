"""
Synthesizes the Mount Everest Living 2.5D stereo soundscape for 10s, 15s, 20s, and 30s:
  - 0%..25%: Low, cold Himalayan mountain wind (stereo filtered noise + slow howling gusts)
  - 25%..76%: Emotional cinematic orchestral climb swell (warm D-minor -> F-major -> A-sus4 pad + cello drone)
  - 76%..100%: Music resolves & fades into hushed near-silence at the summit as "8,848.86 m" appears.
"""

import os
import wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(HERE, "assets", "everest-25d")
os.makedirs(OUT_DIR, exist_ok=True)

SR = 44100


def smoothstep(x):
    c = np.clip(x, 0.0, 1.0)
    return c * c * (3.0 - 2.0 * c)


def bandpass_fft(sig: np.ndarray, lo_hz: float, hi_hz: float, sr: int = SR) -> np.ndarray:
    n = len(sig)
    freqs = np.fft.rfftfreq(n, 1.0 / sr)
    spec = np.fft.rfft(sig)
    # Soft cosine-tapered band mask
    lo_mask = smoothstep((freqs - lo_hz * 0.6) / max(1.0, lo_hz * 0.5))
    hi_mask = 1.0 - smoothstep((freqs - hi_hz) / max(1.0, hi_hz * 0.45))
    return np.fft.irfft(spec * lo_mask * hi_mask, n=n)


def synthesize_everest_score(duration_sec: int, seed: int = 8848) -> np.ndarray:
    rng = np.random.default_rng(seed + duration_sec)
    n = int(SR * duration_sec)
    t = np.linspace(0.0, duration_sec, n, endpoint=False, dtype=np.float64)
    p = t / duration_sec  # normalized progress 0..1

    # --- 1. Stereo Himalayan Wind (low rumble + whistling high-altitude gusts) ---
    noise_l = rng.standard_normal(n)
    noise_r = rng.standard_normal(n)

    low_wind_l = bandpass_fft(noise_l, 45.0, 210.0)
    low_wind_r = bandpass_fft(noise_r, 45.0, 210.0)
    mid_wind_l = bandpass_fft(noise_l, 220.0, 680.0)
    mid_wind_r = bandpass_fft(noise_r, 240.0, 720.0)
    air_l = bandpass_fft(noise_l, 900.0, 2600.0)
    air_r = bandpass_fft(noise_r, 950.0, 2700.0)

    # Normalize bands
    for arr in (low_wind_l, low_wind_r, mid_wind_l, mid_wind_r, air_l, air_r):
        arr /= max(1e-6, np.std(arr))

    # Wind envelope: strong low wind at start, rises gently mid-climb, then drops to hushed whisper at summit!
    gust_l = 0.65 + 0.35 * np.sin(2 * np.pi * (0.14 * t + 0.1)) * np.sin(2 * np.pi * (0.06 * t + 0.4))
    gust_r = 0.65 + 0.35 * np.sin(2 * np.pi * (0.13 * t + 1.3)) * np.sin(2 * np.pi * (0.055 * t + 0.8))

    wind_intro = smoothstep(p / 0.08)
    wind_summit_hush = 1.0 - 0.84 * smoothstep((p - 0.72) / 0.18)  # drops to ~16% whisper at summit
    wind_outro = 1.0 - 0.55 * smoothstep((p - 0.93) / 0.07)
    wind_env = wind_intro * wind_summit_hush * wind_outro

    w_l = (0.24 * low_wind_l + 0.10 * mid_wind_l * gust_l + 0.025 * air_l) * wind_env
    w_r = (0.24 * low_wind_r + 0.10 * mid_wind_r * gust_r + 0.025 * air_r) * wind_env

    # --- 2. Cinematic Climb Music Swell (D minor -> Bb major -> F major -> D open fifth) ---
    # Rises from 18% -> peaks around 62-72% during the climb -> fades gracefully to near-silence by 86%!
    swell_in = smoothstep((p - 0.14) / 0.36)
    swell_peak = 1.0 + 0.35 * np.sin(np.pi * np.clip((p - 0.35) / 0.40, 0.0, 1.0))
    swell_out = 1.0 - smoothstep((p - 0.68) / 0.18)  # nearly silent by p=0.86 (summit reveal!)
    music_env = swell_in * swell_peak * swell_out

    # Deep cello / sub-bass drone (D2 = 73.42 Hz, A2 = 110.0 Hz)
    def warm_voice(freq, detune_hz=0.35, phase_off=0.0):
        # Rich string-like waveform (fundamental + 2nd + 3rd + soft 4th harmonic)
        w1 = 2 * np.pi * (freq + detune_hz) * t + phase_off
        w2 = 2 * np.pi * (freq - detune_hz) * t + phase_off * 1.3
        vib = 0.0025 * np.sin(2 * np.pi * 4.6 * t)
        s = (
            0.55 * np.sin(w1 + vib)
            + 0.45 * np.sin(w2 - vib)
            + 0.24 * np.sin(2 * w1)
            + 0.11 * np.sin(3 * w2)
            + 0.04 * np.sin(4 * w1)
        )
        return s

    # Chord progression weights across the climb
    c1 = 1.0 - smoothstep((p - 0.38) / 0.12)                        # Dm (D3, F3, A3)
    c2 = smoothstep((p - 0.34) / 0.12) * (1.0 - smoothstep((p - 0.56) / 0.12))  # Bbmaj7 (Bb2, D3, F3, A3)
    c3 = smoothstep((p - 0.52) / 0.12)                              # Fmaj / D5 triumphant summit chord (F3, A3, C4, D4)

    bass = 0.28 * warm_voice(73.42, 0.18, 0.0) + 0.18 * warm_voice(110.0, 0.22, 0.5)
    pad_dm_l = warm_voice(146.83, 0.28, 0.1) + 0.8 * warm_voice(174.61, 0.32, 0.7) + 0.75 * warm_voice(220.0, 0.36, 1.2)
    pad_dm_r = warm_voice(146.83, -0.31, 0.4) + 0.8 * warm_voice(174.61, -0.29, 1.1) + 0.75 * warm_voice(220.0, -0.35, 1.8)

    pad_bb_l = warm_voice(116.54, 0.25, 0.2) + 0.85 * warm_voice(146.83, 0.30, 0.9) + 0.8 * warm_voice(220.0, 0.35, 1.5)
    pad_bb_r = warm_voice(116.54, -0.27, 0.6) + 0.85 * warm_voice(146.83, -0.28, 1.3) + 0.8 * warm_voice(220.0, -0.33, 2.0)

    pad_f_l = warm_voice(174.61, 0.30, 0.3) + 0.85 * warm_voice(220.0, 0.35, 0.8) + 0.9 * warm_voice(293.66, 0.42, 1.4) + 0.55 * warm_voice(440.0, 0.55, 2.1)
    pad_f_r = warm_voice(174.61, -0.32, 0.5) + 0.85 * warm_voice(220.0, -0.34, 1.2) + 0.9 * warm_voice(293.66, -0.40, 1.9) + 0.55 * warm_voice(440.0, -0.52, 2.5)

    # Shimmering high alpine harmonic (A4 + D5) at peak of climb
    shimmer_env = smoothstep((p - 0.45) / 0.18) * (1.0 - smoothstep((p - 0.72) / 0.14))
    shimmer_l = 0.14 * shimmer_env * np.sin(2 * np.pi * 587.33 * t + 0.3 * np.sin(2 * np.pi * 0.4 * t))
    shimmer_r = 0.14 * shimmer_env * np.sin(2 * np.pi * 588.10 * t + 0.3 * np.sin(2 * np.pi * 0.37 * t))

    m_l = (bass + 0.19 * (c1 * pad_dm_l + c2 * pad_bb_l + c3 * pad_f_l) + shimmer_l) * music_env
    m_r = (bass + 0.19 * (c1 * pad_dm_r + c2 * pad_bb_r + c3 * pad_f_r) + shimmer_r) * music_env

    # Gentle low-pass warmth on music
    m_l = bandpass_fft(m_l, 32.0, 1800.0)
    m_r = bandpass_fft(m_r, 32.0, 1800.0)

    # Mix & soft-limit
    out_l = np.tanh((w_l + m_l) * 1.15) * 0.86
    out_r = np.tanh((w_r + m_r) * 1.15) * 0.86

    # Clean 30ms fade-in/out to prevent clicks
    fade_n = int(SR * 0.03)
    ramp = np.linspace(0.0, 1.0, fade_n)
    out_l[:fade_n] *= ramp
    out_r[:fade_n] *= ramp
    out_l[-fade_n:] *= ramp[::-1]
    out_r[-fade_n:] *= ramp[::-1]

    stereo = np.stack([out_l, out_r], axis=1)
    return np.clip(stereo * 32767.0, -32768, 32767).astype(np.int16)


def main():
    for dur in (10, 15, 20, 30):
        pcm = synthesize_everest_score(dur)
        out_path = os.path.join(OUT_DIR, f"everest-score-{dur}s.wav")
        with wave.open(out_path, "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(SR)
            wf.writeframes(pcm.tobytes())
        print(f"Generated {out_path} ({os.path.getsize(out_path):,} bytes)")


if __name__ == "__main__":
    main()
