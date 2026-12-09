import math
import os
import random
import struct
import subprocess
import tempfile
import wave

SR = 44100
OUT_DIR = r"d:\Game\SPLIT\public\audio"
FFMPEG = r"C:\Program Files\ffmpeg\ffmpeg.exe"
rng = random.Random(202612)


def pink_noise(n):
    b0 = b1 = b2 = 0.0
    out = [0.0] * n
    for i in range(n):
        w = rng.uniform(-1.0, 1.0)
        b0 = 0.99765 * b0 + w * 0.099046
        b1 = 0.96300 * b1 + w * 0.2965164
        b2 = 0.57000 * b2 + w * 1.0526913
        out[i] = (b0 + b1 + b2 + w * 0.1848) * 0.14
    return out


def biquad_lowpass(samples, cutoff, q=0.707):
    w0 = math.tau * cutoff / SR
    alpha = math.sin(w0) / (2.0 * q)
    cosw = math.cos(w0)
    b0 = (1.0 - cosw) / 2.0
    b1 = 1.0 - cosw
    b2 = (1.0 - cosw) / 2.0
    a0 = 1.0 + alpha
    a1 = -2.0 * cosw
    a2 = 1.0 - alpha
    return apply_biquad(samples, b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0)


def biquad_bandpass(samples, freq, q=1.2):
    w0 = math.tau * freq / SR
    alpha = math.sin(w0) / (2.0 * q)
    cosw = math.cos(w0)
    b0 = alpha
    b1 = 0.0
    b2 = -alpha
    a0 = 1.0 + alpha
    a1 = -2.0 * cosw
    a2 = 1.0 - alpha
    return apply_biquad(samples, b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0)


def apply_biquad(x, b0, b1, b2, a1, a2):
    y = [0.0] * len(x)
    x1 = x2 = y1 = y2 = 0.0
    for i, xn in enumerate(x):
        yn = b0 * xn + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        y[i] = yn
        x2, x1 = x1, xn
        y2, y1 = y1, yn
    return y


def normalize_and_fade(samples, peak_target=0.78, loop_xfade_sec=0.0):
    if loop_xfade_sec > 0.0:
        xf = min(int(loop_xfade_sec * SR), len(samples) // 4)
        if xf > 0:
            for i in range(xf):
                t = i / xf
                samples[i] = samples[i] * t + samples[len(samples) - xf + i] * (1.0 - t)
            samples = samples[: len(samples) - xf]
    else:
        fade_in = min(int(0.004 * SR), len(samples) // 8)
        fade_out = min(int(0.015 * SR), len(samples) // 4)
        for i in range(fade_in):
            samples[i] *= i / max(1, fade_in)
        for i in range(fade_out):
            samples[len(samples) - 1 - i] *= i / max(1, fade_out)

    mx = max((abs(s) for s in samples), default=1.0)
    if mx > 1e-6:
        scale = peak_target / mx
        samples = [max(-0.98, min(0.98, s * scale)) for s in samples]
    return samples


def write_mp3(rel_path, samples, peak_target=0.78, loop_xfade_sec=0.0):
    samples = normalize_and_fade(samples, peak_target=peak_target, loop_xfade_sec=loop_xfade_sec)
    out_mp3 = os.path.join(OUT_DIR, rel_path)
    os.makedirs(os.path.dirname(out_mp3), exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        wav_path = tf.name
    try:
        with wave.open(wav_path, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(SR)
            pcm = bytearray()
            for s in samples:
                pcm.extend(struct.pack("<h", int(max(-32767, min(32767, s * 32767.0)))))
            wf.writeframes(bytes(pcm))
        subprocess.run(
            [FFMPEG, "-y", "-loglevel", "error", "-i", wav_path, "-ar", "44100", "-ac", "1", "-b:a", "192k", out_mp3],
            check=True,
        )
        print(f"EXPORTED: {rel_path} ({os.path.getsize(out_mp3)} bytes)")
    finally:
        if os.path.exists(wav_path):
            os.remove(wav_path)


def add_bell_note(buf, start_sec, freq, dur_sec, amp, harmonic_ratio=0.12):
    i0 = int(start_sec * SR)
    n = int(dur_sec * SR)
    atk = int(0.05 * SR)
    for k in range(n):
        idx = i0 + k
        if idx >= len(buf):
            break
        t = k / SR
        env = (k / max(1, atk)) if k < atk else math.exp(-3.4 * (t - 0.05))
        s = math.sin(math.tau * freq * t) + harmonic_ratio * (2.0 * abs(2.0 * ((freq * 2.0 * t) % 1.0) - 1.0) - 1.0)
        buf[idx] += s * env * amp


def export_music():
    # Kalyani-inspired pentatonic motif (C4, D4, E4, G4, A4, B4, D5)
    notes = [261.63, 293.66, 329.63, 392.0, 440.0, 493.88, 587.33]
    prog = [[0, 2, 4, 5], [1, 3, 4, 6], [0, 2, 3, 4], [1, 2, 4, 5]]

    # 1. menu.mp3 (16s seamless loop + 1s crossfade tail)
    buf_menu = [0.0] * int(17.5 * SR)
    t_cur = 0.25
    for bar in prog:
        for ni, n_idx in enumerate(bar):
            add_bell_note(buf_menu, t_cur, notes[n_idx], 2.0, 0.42, 0.10)
            t_cur += 1.02 if ni < 3 else 1.35
    write_mp3("music/menu.mp3", buf_menu, peak_target=0.72, loop_xfade_sec=1.2)

    # 2. gameplay.mp3 (calmer, softer harmonic layer)
    buf_play = [0.0] * int(17.5 * SR)
    t_cur = 0.25
    for bar in prog:
        for ni, n_idx in enumerate(bar):
            add_bell_note(buf_play, t_cur, notes[n_idx] * 0.5, 2.2, 0.34, 0.05)
            add_bell_note(buf_play, t_cur, notes[n_idx], 1.8, 0.24, 0.04)
            t_cur += 1.05 if ni < 3 else 1.40
    buf_play = biquad_lowpass(buf_play, 2400)
    write_mp3("music/gameplay.mp3", buf_play, peak_target=0.62, loop_xfade_sec=1.2)

    # 3. victory.mp3
    buf_win = [0.0] * int(2.4 * SR)
    for i, f in enumerate([523.25, 659.25, 783.99, 987.77]):
        add_bell_note(buf_win, i * 0.14, f, 1.5, 0.45, 0.08)
    write_mp3("music/victory.mp3", buf_win, peak_target=0.80)

    # 4. defeat.mp3
    buf_loss = [0.0] * int(2.4 * SR)
    for i, f in enumerate([440.0, 392.0, 329.63]):
        add_bell_note(buf_loss, i * 0.22, f, 1.5, 0.42, 0.06)
    write_mp3("music/defeat.mp3", buf_loss, peak_target=0.75)

    # 5. sfx/draw.mp3
    buf_draw = [0.0] * int(2.4 * SR)
    for i, f in enumerate([293.66, 440.0, 329.63]):
        add_bell_note(buf_draw, i * 0.22, f, 1.5, 0.40, 0.06)
    write_mp3("sfx/draw.mp3", buf_draw, peak_target=0.72)


def export_ambience():
    # 1. classroom.mp3 (room tone)
    n1 = biquad_lowpass(pink_noise(int(9.0 * SR)), 380)
    write_mp3("ambience/classroom.mp3", n1, peak_target=0.45, loop_xfade_sec=1.0)

    # 2. classroom-chatter.mp3 (distant muffled chatter)
    n2 = biquad_bandpass(pink_noise(int(11.0 * SR)), 540, 1.6)
    for i in range(len(n2)):
        n2[i] *= 0.65 + 0.35 * math.sin(math.tau * 0.22 * (i / SR))
    write_mp3("ambience/classroom-chatter.mp3", n2, peak_target=0.42, loop_xfade_sec=1.0)

    # 3. ceiling-fan.mp3 (58Hz + 116Hz + 3.1Hz blade chop)
    n_fan = int(7.0 * SR)
    fan = [0.0] * n_fan
    for i in range(n_fan):
        t = i / SR
        chop = 0.72 + 0.28 * math.sin(math.tau * 3.1 * t)
        tri = 2.0 * abs(2.0 * ((116.0 * t) % 1.0) - 1.0) - 1.0
        fan[i] = (math.sin(math.tau * 58.0 * t) * 0.8 + tri * 0.25) * chop
    write_mp3("ambience/ceiling-fan.mp3", fan, peak_target=0.48, loop_xfade_sec=0.8)

    # 4. wind.mp3 (gentle breeze + leaf rustle)
    n3 = biquad_bandpass(pink_noise(int(11.0 * SR)), 780, 0.9)
    for i in range(len(n3)):
        n3[i] *= 0.6 + 0.4 * math.sin(math.tau * 0.14 * (i / SR))
    write_mp3("ambience/wind.mp3", n3, peak_target=0.46, loop_xfade_sec=1.0)

    # 5. birds.mp3 (tropical bird chirps over 12s loop)
    buf_birds = [0.0] * int(12.5 * SR)
    for start_s, base_f, chirps in [(1.2, 2150, 3), (4.8, 2380, 2), (8.4, 1980, 3)]:
        for c in range(chirps):
            t0 = start_s + c * 0.18
            i0 = int(t0 * SR)
            cn = int(0.11 * SR)
            for k in range(cn):
                if i0 + k >= len(buf_birds):
                    break
                t = k / SR
                f = base_f + 380 * math.sin(math.pi * (t / 0.11))
                env = math.sin(math.pi * (t / 0.11))
                buf_birds[i0 + k] += math.sin(math.tau * f * t) * env * 0.5
    write_mp3("ambience/birds.mp3", buf_birds, peak_target=0.58, loop_xfade_sec=0.5)

    # 6. school-bell.mp3 (distant traditional school bell)
    buf_bell = [0.0] * int(2.6 * SR)
    for i in range(len(buf_bell)):
        t = i / SR
        env = math.exp(-2.2 * t)
        s = math.sin(math.tau * 660.0 * t) + 0.45 * math.sin(math.tau * 1320.0 * t) + 0.25 * math.sin(math.tau * 1980.0 * t)
        buf_bell[i] = s * env
    write_mp3("ambience/school-bell.mp3", buf_bell, peak_target=0.65)


def export_sfx():
    # 1. attack.mp3 (flesh thump 145->62Hz + 1280Hz skin transient)
    n_atk = int(0.14 * SR)
    atk = [0.0] * n_atk
    ns = biquad_bandpass(pink_noise(n_atk), 1280, 1.3)
    phase = 0.0
    for i in range(n_atk):
        t = i / SR
        f = 145.0 * ((62.0 / 145.0) ** min(1.0, t / 0.055))
        phase += math.tau * f / SR
        env_osc = math.exp(-42.0 * t) if t < 0.08 else 0.0
        env_ns = math.exp(-85.0 * t) if t < 0.05 else 0.0
        atk[i] = math.sin(phase) * env_osc * 0.7 + ns[i] * env_ns * 1.4
    write_mp3("sfx/attack.mp3", atk, peak_target=0.84)

    # 2. split.mp3 (two-palm contact 122->52Hz + 980Hz transient)
    n_sp = int(0.18 * SR)
    sp = [0.0] * n_sp
    ns_sp = biquad_bandpass(pink_noise(n_sp), 980, 1.1)
    phase = 0.0
    for i in range(n_sp):
        t = i / SR
        f = 122.0 * ((52.0 / 122.0) ** min(1.0, t / 0.075))
        phase += math.tau * f / SR
        env_osc = math.exp(-32.0 * t) if t < 0.11 else 0.0
        env_ns = math.exp(-62.0 * t) if t < 0.07 else 0.0
        sp[i] = math.sin(phase) * env_osc * 0.72 + ns_sp[i] * env_ns * 1.5
    write_mp3("sfx/split.mp3", sp, peak_target=0.84)

    # 3. select.mp3 (920Hz soft sleeve/hand select)
    n_sel = int(0.08 * SR)
    sel = biquad_bandpass(pink_noise(n_sel), 950, 1.4)
    for i in range(n_sel):
        sel[i] *= math.sin(math.pi * (i / n_sel))
    write_mp3("sfx/select.mp3", sel, peak_target=0.65)

    # 4. button-click.mp3 (460->258Hz tactile click)
    n_clk = int(0.045 * SR)
    clk = [0.0] * n_clk
    phase = 0.0
    for i in range(n_clk):
        t = i / SR
        f = 460.0 * (0.56 ** min(1.0, t / 0.025))
        phase += math.tau * f / SR
        clk[i] = math.sin(phase) * math.exp(-90.0 * t)
    write_mp3("sfx/button-click.mp3", clk, peak_target=0.76)

    # 5. hand-eliminated.mp3 (98->48Hz triangle + 620Hz noise)
    n_el = int(0.14 * SR)
    el = [0.0] * n_el
    ns_el = biquad_bandpass(pink_noise(n_el), 620, 1.5)
    phase = 0.0
    for i in range(n_el):
        t = i / SR
        f = 98.0 * ((48.0 / 98.0) ** min(1.0, t / 0.09))
        phase += f / SR
        tri = 2.0 * abs(2.0 * (phase % 1.0) - 1.0) - 1.0
        el[i] = tri * math.exp(-26.0 * t) * 0.65 + ns_el[i] * math.exp(-38.0 * t) * 0.9
    write_mp3("sfx/hand-eliminated.mp3", el, peak_target=0.76)

    # 6. invalid-move.mp3 (170->130Hz soft thud)
    n_inv = int(0.075 * SR)
    inv = [0.0] * n_inv
    phase = 0.0
    for i in range(n_inv):
        t = i / SR
        f = 170.0 * ((130.0 / 170.0) ** min(1.0, t / 0.05))
        phase += math.tau * f / SR
        inv[i] = math.sin(phase) * math.exp(-52.0 * t)
    write_mp3("sfx/invalid-move.mp3", inv, peak_target=0.72)

    # 7. sleeve-move.mp3 (780Hz soft fabric brush)
    n_sl = int(0.15 * SR)
    sl = biquad_bandpass(pink_noise(n_sl), 780, 1.1)
    for i in range(n_sl):
        sl[i] *= math.sin(math.pi * (i / n_sl))
    write_mp3("sfx/sleeve-move.mp3", sl, peak_target=0.58)

    # 8. desk-contact.mp3 (200->95Hz wood settle)
    n_dk = int(0.07 * SR)
    dk = [0.0] * n_dk
    phase = 0.0
    for i in range(n_dk):
        t = i / SR
        f = 200.0 * ((95.0 / 200.0) ** min(1.0, t / 0.045))
        phase += math.tau * f / SR
        dk[i] = math.sin(phase) * math.exp(-58.0 * t)
    write_mp3("sfx/desk-contact.mp3", dk, peak_target=0.68)


if __name__ == "__main__":
    export_music()
    export_ambience()
    export_sfx()
    print("EXPORTED_ALL_AUDIO_MP3S")
