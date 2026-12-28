"""Composes and synthesises the music of the film. Everything is computed here: no recordings, no samples,
so the music has no rights problem and ships under the project's own licence.

Run: python3 tools/music.py OUT.wav
90 beats a minute, 15 bars of four beats: exactly 40 seconds. The cuts of the film fall on the bar lines.
"""
import math
import random
import struct
import sys
import wave
from array import array

RATE = 44100
BPM = 90
BEAT = 60 / BPM
BAR = 4 * BEAT
BARS = 15
N = int(RATE * BAR * BARS)
TAU = 2 * math.pi

left, right = array("d", bytes(8 * N)), array("d", bytes(8 * N))
# What goes into the echo and the room.
send_l, send_r = array("d", bytes(8 * N)), array("d", bytes(8 * N))
noise = random.Random(7)


def hz(midi):
    return 440 * 2 ** ((midi - 69) / 12)


def add(start, samples, gain=1.0, pan=0.0, send=0.0):
    """Lays a sound into the mix. pan runs from -1 (left) to 1 (right)."""
    at = int(start * RATE)
    gl = gain * math.cos((pan + 1) * math.pi / 4)
    gr = gain * math.sin((pan + 1) * math.pi / 4)
    for i, v in enumerate(samples[: max(0, N - at)]):
        left[at + i] += v * gl
        right[at + i] += v * gr
        if send:
            send_l[at + i] += v * gl * send
            send_r[at + i] += v * gr * send


def envelope(i, n, attack, release):
    a, r = attack * RATE, release * RATE
    if i < a:
        return 0.5 - 0.5 * math.cos(math.pi * i / a)
    if i > n - r:
        return 0.5 - 0.5 * math.cos(math.pi * max(0, n - i) / r)
    return 1.0


def pad(midi, length, detune):
    """A warm held note: a few soft partials, two of them a little out of tune with each other."""
    n = int(length * RATE)
    f = hz(midi)
    a, b, c = TAU * f * (1 - detune) / RATE, TAU * f * (1 + detune) / RATE, TAU * f * 2 / RATE
    out = array("d", bytes(8 * n))
    for i in range(n):
        tone = math.sin(a * i) + math.sin(b * i + 1.3) + 0.22 * math.sin(c * i)
        out[i] = tone * envelope(i, n, 0.7, 0.9)
    return out


def keys(midi, length, bright=1.0):
    """An electric piano: a sine bent by another, which dies away faster than the note does."""
    n = int(length * RATE)
    f = TAU * hz(midi) / RATE
    out = array("d", bytes(8 * n))
    for i in range(n):
        t = i / RATE
        bend = bright * 1.5 * math.exp(-t * 7) * math.sin(f * i)
        body = math.sin(f * i + bend) + 0.12 * math.exp(-t * 9) * math.sin(f * 4 * i)
        out[i] = body * math.exp(-t * 2.6) * envelope(i, n, 0.006, 0.08)
    return out


def bass(midi, length):
    n = int(length * RATE)
    f = TAU * hz(midi) / RATE
    return array("d", ((math.sin(f * i) + 0.18 * math.sin(2 * f * i)) * envelope(i, n, 0.02, 0.18) for i in range(n)))


def kick():
    n = int(0.32 * RATE)
    out, phase = array("d", bytes(8 * n)), 0.0
    for i in range(n):
        t = i / RATE
        phase += TAU * (46 + 60 * math.exp(-t * 28)) / RATE
        out[i] = math.sin(phase) * math.exp(-t * 11) * min(1, i / 90)
    return out


def brush(length, decay, smooth):
    """A brushed cymbal: noise with its low part taken away."""
    n = int(length * RATE)
    out, low = array("d", bytes(8 * n)), 0.0
    for i in range(n):
        x = noise.uniform(-1, 1)
        low += smooth * (x - low)
        out[i] = (x - low) * math.exp(-i / RATE * decay) * min(1, i / 120)
    return out


def rim():
    n = int(0.12 * RATE)
    return array("d", (
        (0.6 * math.sin(TAU * 820 * i / RATE) + 0.4 * noise.uniform(-1, 1)) * math.exp(-i / RATE * 55) * min(1, i / 40)
        for i in range(n)))


# One chord a bar: the bass note, then the notes of the pad. F major seventh, E minor, D minor, C major.
F = (41, (57, 60, 64, 67))
E = (40, (55, 59, 62, 66))
D = (38, (53, 57, 60, 64))
C = (36, (52, 55, 59, 62))
G = (43, (55, 59, 62, 64))
SONG = [F, E, D, C, F, E, D, G, F, E, D, C, F, G, C]
# The tune: (beat in the bar, note), for two bars that answer each other.
ASK = [(0, 76), (1.5, 72), (2.5, 74), (3, 76)]
ANSWER = [(0.5, 74), (1.5, 71), (2.5, 67)]
ASK2 = [(0, 77), (1, 76), (1.5, 72), (3, 69)]
ANSWER2 = [(0, 71), (1.5, 72), (2, 76), (3.5, 74)]
TUNE = {2: ASK, 3: ANSWER, 4: ASK2, 5: ANSWER2, 6: ASK, 7: ANSWER2, 8: ASK2, 9: ANSWER, 10: ASK, 11: ANSWER2, 12: ASK2, 13: ANSWER}

for bar, (low, chord) in enumerate(SONG):
    at = bar * BAR
    last = bar == BARS - 1
    for k, note in enumerate(chord):
        add(at, pad(note, BAR if last else BAR + 0.45, 0.0022 + 0.0004 * k), 0.028, (-0.55, 0.3, -0.2, 0.55)[k], 0.35)
    # Broken chords in eighths, quiet, under the tune.
    order = (0, 2, 1, 3, 2, 1, 3, 2)
    if not last:
        for k, pick in enumerate(order):
            swing = 0.02 if k % 2 else 0
            add(at + k * BEAT / 2 + swing, keys(chord[pick] + 12, 0.7, 0.5), 0.045 if bar > 0 else 0.035 * k / 8, 0.4 if k % 2 else -0.4, 0.3)
    else:
        for k, note in enumerate((*chord, chord[0] + 24)):
            add(at + k * 0.09, keys(note + 12, BAR - k * 0.09, 0.8), 0.09, -0.5 + k * 0.25, 0.6)
    for beat, note in TUNE.get(bar, ()):
        add(at + beat * BEAT, keys(note, 1.3), 0.13, 0.1, 0.55)
    if bar >= 2:
        add(at, bass(low, BEAT * (1.6 if not last else 3.4)), 0.17)
        if not last:
            add(at + 2.5 * BEAT, bass(low + 12 if bar % 2 else low, BEAT * 1.2), 0.11)
    # Drums from the third bar, thinning out at the end.
    if 2 <= bar < 13:
        add(at, kick(), 0.34)
        add(at + 2.5 * BEAT, kick(), 0.2)
        for beat in (1, 3):
            add(at + beat * BEAT, rim(), 0.055, -0.15, 0.4)
        for k in range(8):
            add(at + k * BEAT / 2 + (0.02 if k % 2 else 0), brush(0.09, 60, 0.45), 0.05 if k % 2 else 0.03, 0.3)
    if bar in (13,):
        add(at, kick(), 0.24)
        add(at + 2 * BEAT, brush(1.2, 3, 0.25), 0.03, 0, 0.5)
    # A soft breath of noise that leads into a new part.
    if bar in (1, 5, 9, 13):
        swell = brush(BEAT * 2, 0, 0.12)
        for i in range(len(swell)):
            swell[i] *= (i / len(swell)) ** 2.5 * min(1, (len(swell) - i) / 600)
        add(at + 2 * BEAT, swell, 0.035, 0, 0.4)


def echo(source_l, source_r):
    """Echoes a dotted eighth apart, from one side to the other, each softer and duller."""
    step = int(0.75 * BEAT * RATE)
    out_l, out_r = array("d", bytes(8 * N)), array("d", bytes(8 * N))
    dull_l = dull_r = 0.0
    for i in range(step, N):
        dull_l += 0.35 * (source_r[i - step] + 0.34 * out_r[i - step] - dull_l)
        dull_r += 0.35 * (source_l[i - step] + 0.34 * out_l[i - step] - dull_r)
        out_l[i], out_r[i] = dull_l, dull_r
    return out_l, out_r


def room(source, offset):
    """A small room: four combs side by side, then two passes that smear them."""
    out = array("d", bytes(8 * N))
    for size in (1557, 1617, 1491, 1422):
        d = size + offset
        line, low, at = array("d", bytes(8 * d)), 0.0, 0
        for i in range(N):
            y = line[at]
            low += 0.6 * (y - low)
            line[at] = source[i] + 0.8 * low
            at = (at + 1) % d
            out[i] += y * 0.25
    for d in (225 + offset, 556 + offset):
        line, at = array("d", bytes(8 * d)), 0
        for i in range(N):
            y = line[at]
            x = out[i]
            line[at] = x + 0.5 * y
            out[i] = y - 0.5 * x
            at = (at + 1) % d
    return out


echo_l, echo_r = echo(send_l, send_r)
room_l, room_r = room(send_l, 0), room(send_r, 23)
for i in range(N):
    left[i] += 0.45 * echo_l[i] + 0.5 * room_l[i]
    right[i] += 0.45 * echo_r[i] + 0.5 * room_r[i]

# Fade in over the first second and out over the last three.
fade_in, fade_out = int(1.0 * RATE), int(3.0 * RATE)
for i in range(fade_in):
    k = i / fade_in
    left[i] *= k
    right[i] *= k
for i in range(fade_out):
    k = (i / fade_out) ** 1.6
    left[N - 1 - i] *= k
    right[N - 1 - i] *= k

# A gentle ceiling, then room to spare below full scale. The film tool sets the loudness.
peak = max(max(map(abs, left)), max(map(abs, right)))
frames = array("h", bytes(4 * N))
for i in range(N):
    frames[2 * i] = int(math.tanh(left[i] / peak * 1.3) / math.tanh(1.3) * 0.8 * 32767)
    frames[2 * i + 1] = int(math.tanh(right[i] / peak * 1.3) / math.tanh(1.3) * 0.8 * 32767)
if sys.byteorder == "big":
    frames.byteswap()
with wave.open(sys.argv[1], "wb") as out:
    out.setnchannels(2)
    out.setsampwidth(2)
    out.setframerate(RATE)
    out.writeframes(frames.tobytes())
print(f"{sys.argv[1]}: {N / RATE:.2f} s")
