"""Render test songs with sampled General-MIDI instruments and known chords.

Not part of the app: a harder, more realistic check than the JS synthesiser.
Needs `pip install pretty_midi numpy` and `pip install --no-deps tinysoundfont`
(pretty_midi only provides the TimGM6mb.sf2 soundfont file).

    python tools/render_gm.py OUT_DIR
writes OUT_DIR/<name>.wav (mono, 22050 Hz) and OUT_DIR/<name>.json (ground truth).
"""
import json
import os
import random
import sys
import wave

import numpy as np
import pretty_midi
import tinysoundfont

SR = 22050
LETTER = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
QUAL = {"": ("maj", [0, 4, 7]), "m": ("min", [0, 3, 7]), "7": ("7", [0, 4, 7, 10]),
        "maj7": ("maj7", [0, 4, 7, 11]), "m7": ("m7", [0, 3, 7, 10]), "sus4": ("sus4", [0, 5, 7]),
        "dim": ("dim", [0, 3, 6]), "aug": ("aug", [0, 4, 8])}


def parse(name):
    root = LETTER[name[0]]
    rest = name[1:]
    if rest[:1] in ("#", "b"):
        root += 1 if rest[0] == "#" else -1
        rest = rest[1:]
    q, iv = QUAL[rest]
    return root % 12, q, iv


SONGS = [
    # name, style, bpm, key tonic, minor?, progression (chord, beats), repeats
    ("ballad_piano_D", "piano", 72, 2, False, [("D", 4), ("A", 4), ("Bm", 4), ("G", 4), ("D", 4), ("G", 2), ("A", 2), ("D", 4)], 2),
    ("pop_band_G", "band", 118, 7, False, [("G", 4), ("D", 4), ("Em", 4), ("C", 4)], 3),
    ("worship_organ_E", "organ", 132, 4, False, [("E", 4), ("B", 4), ("C#m", 4), ("A", 4), ("E", 2), ("B", 2), ("A", 4)], 3),
    ("minor_band_Am", "band", 96, 9, True, [("Am", 4), ("F", 4), ("C", 4), ("G", 4), ("Am", 4), ("Dm", 4), ("E", 4), ("Am", 4)], 2),
    ("jazzy_epiano_F", "piano", 90, 5, False, [("Fmaj7", 4), ("Dm7", 4), ("Gm7", 4), ("C7", 4)], 3),
    ("fast_band_Bb", "band", 150, 10, False, [("Bb", 2), ("F", 2), ("Gm", 2), ("Eb", 2)], 5),
]


def scale(tonic, minor):
    steps = [0, 2, 3, 5, 7, 8, 10] if minor else [0, 2, 4, 5, 7, 9, 11]
    return [(tonic + s) % 12 for s in steps]


def near(pc, center):
    """MIDI note with pitch class pc closest to center."""
    base = center - ((center - pc) % 12)
    return base + 12 if center - base > 6 else base


def render(song, sf_path, out_dir):
    name, style, bpm, tonic, minor, prog, repeats = song
    rnd = random.Random(name)
    spb = 60.0 / bpm
    lead_in = 1.0
    events = []  # (time, kind, chan, key, vel)

    def note(t, chan, key, vel, dur):
        events.append((t, 1, chan, key, vel))
        events.append((t + dur, 0, chan, key, 0))

    # channels: 0 comp, 1 bass, 2 pad, 3 melody, 9 drums
    programs = {
        "piano": {0: 4 if "jazzy" in name else 0, 1: 32, 2: 48, 3: 73},
        "band": {0: 25, 1: 33, 2: 89, 3: 65},
        "organ": {0: 19, 1: 33, 2: 48, 3: 52},
    }[style]
    truth = [{"start": 0.0, "end": lead_in, "root": -1, "quality": "N"}]
    sc = scale(tonic, minor)
    t = lead_in
    mel = near(sc[0], 74)
    for _ in range(repeats):
        for chord, beats in prog:
            root, q, ivs = parse(chord)
            truth.append({"start": t, "end": t + beats * spb, "root": root, "quality": q})
            tones = [(root + i) % 12 for i in ivs]
            for b in range(beats):
                bt = t + b * spb
                # Comping
                if style == "piano":
                    if b % 2 == 0:
                        note(bt, 0, near(root, 43), 70, 2 * spb)
                    voicing = sorted(near(pc, 64 + rnd.randint(-3, 3)) for pc in tones)
                    for k, n in enumerate(voicing):  # broken chord
                        note(bt + k * spb / 4 if rnd.random() < 0.5 else bt, 0, n, 60 + rnd.randint(-8, 8), spb * 0.95)
                elif style == "band":
                    shape = sorted({near(root, 45), near(tones[-1 if len(tones) > 3 else 2], 52), near(root, 57), near(tones[1], 60), near(tones[2], 64)})
                    for half in (0, 0.5):
                        for k, n in enumerate(shape if half == 0 else reversed(shape)):
                            note(bt + half * spb + k * 0.012, 0, n, 75 if half == 0 else 55, spb * 0.5)
                else:  # organ: sustained chord each bar
                    if b == 0:
                        for pc in tones:
                            note(bt, 0, near(pc, 62), 65, beats * spb * 0.98)
                # Bass
                if style != "piano" or b % 2 == 1:
                    bn = near(root, 40) if (b % 2 == 0 or rnd.random() < 0.6) else near(tones[2], 40)
                    note(bt, 1, bn, 90, spb * 0.9)
                # Pad (quiet)
                if b == 0:
                    for pc in tones[:3]:
                        note(bt, 2, near(pc, 57), 35, beats * spb * 0.98)
                # Melody: stepwise around the scale, chord tones on strong beats
                for sub in (0, 0.5):
                    if rnd.random() < (0.85 if sub == 0 else 0.4):
                        if sub == 0 and rnd.random() < 0.7:
                            target = rnd.choice(tones)
                            mel = near(target, mel)
                        else:
                            idx = min(range(7), key=lambda i: abs(near(sc[i], mel) - mel))
                            mel = near(sc[(idx + rnd.choice([-1, 1])) % 7], mel + rnd.choice([-1, 1]))
                        mel = min(max(mel, 67), 84)
                        note(bt + sub * spb, 3, mel, 80 + rnd.randint(-10, 10), spb * (0.9 if sub == 0 else 0.45))
                # Drums
                if style != "piano":
                    pos = (b % 4)
                    if pos in (0, 2):
                        note(bt, 9, 36, 100, 0.1)
                    else:
                        note(bt, 9, 38, 95, 0.1)
                    note(bt, 9, 42, 60, 0.05)
                    note(bt + spb / 2, 9, 42, 50, 0.05)
            t += beats * spb
    end = t + 2.0
    truth.append({"start": t, "end": end, "root": -1, "quality": "N"})

    synth = tinysoundfont.Synth(samplerate=SR, gain=-6)
    sfid = synth.sfload(sf_path)
    for chan, prog_no in programs.items():
        synth.program_select(chan, sfid, 0, prog_no)
    synth.program_select(9, sfid, 128, 0, True)
    events.sort(key=lambda e: (e[0], e[1]))
    chunks = []
    now = 0.0
    for et, kind, chan, key, vel in events:
        n = int(round((et - now) * SR))
        if n > 0:
            chunks.append(np.frombuffer(synth.generate(n), dtype=np.float32).copy())
            now += n / SR
        if kind:
            synth.noteon(chan, key, vel)
        else:
            synth.noteoff(chan, key)
    n = int(round((end - now) * SR))
    if n > 0:
        chunks.append(np.frombuffer(synth.generate(n), dtype=np.float32).copy())
    stereo = np.concatenate(chunks).reshape(-1, 2)
    mono = stereo.mean(axis=1)
    mono = mono / (np.abs(mono).max() + 1e-9) * 0.9
    with wave.open(os.path.join(out_dir, name + ".wav"), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((mono * 32767).astype("<i2").tobytes())
    key = {"tonic": tonic, "mode": "minor" if minor else "major"}
    with open(os.path.join(out_dir, name + ".json"), "w") as f:
        json.dump({"bpm": bpm, "key": key, "truth": truth}, f)
    print(name, f"{end:.1f}s")


if __name__ == "__main__":
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    sf = os.path.join(os.path.dirname(pretty_midi.__file__), "TimGM6mb.sf2")
    for s in SONGS:
        render(s, sf, out)
