"""배경음악·환경음을 직접 합성해 WAV 로 만든다(외부 음원 없음).

  python3 tools/audio/make_audio.py

만드는 파일
  Assets/Audio/BGM/Resources/Audio/bgm_city.ogg     도시 화면: 느린 패드와 드문드문한 음
  Assets/Audio/BGM/Resources/Audio/bgm_puzzle.ogg   퍼즐 화면: 조금 더 또렷한 아르페지오
  Assets/Audio/Ambient/Resources/Audio/amb_city.ogg 밤 도시의 바람 소리
  Assets/Audio/Ambient/Resources/Audio/amb_rain.ogg 비 소리
모든 파일은 끝과 처음이 이어지도록(반복 재생) 만든다.
"""
import os
import shutil
import subprocess
import wave

import numpy as np

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", ".."))
RATE = 32000
rng = np.random.default_rng(7)


def hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12.0)


def place(buf, start, sig):
    """반복 구간 안에 소리를 얹는다. 끝을 넘어가면 처음으로 돌아가 이어 붙인다."""
    n = buf.shape[0]
    idx = (np.arange(sig.shape[0]) + int(start * RATE)) % n
    np.add.at(buf, idx, sig)


def pad(freq, dur, attack=2.5, release=3.5, bright=0.5, detune=0.004):
    t = np.arange(int((dur + release) * RATE)) / RATE
    sig = np.zeros_like(t)
    for d in (-detune, 0.0, detune):
        f = freq * (1 + d)
        for h, a in ((1, 1.0), (2, 0.42 * bright), (3, 0.22 * bright), (4, 0.1 * bright), (5, 0.05 * bright)):
            sig += a * np.sin(2 * np.pi * f * h * t + rng.uniform(0, 6.28))
    env = np.minimum(1.0, t / attack) * np.where(t < dur, 1.0, np.exp(-(t - dur) / (release * 0.35)))
    trem = 1 + 0.06 * np.sin(2 * np.pi * 0.23 * t + rng.uniform(0, 6.28))
    return sig * env * trem / 3.0


def pluck(freq, dur=2.2, bright=0.6):
    t = np.arange(int(dur * RATE)) / RATE
    sig = np.sin(2 * np.pi * freq * t) + bright * 0.5 * np.sin(2 * np.pi * 2 * freq * t) * np.exp(-t * 6) + bright * 0.25 * np.sin(2 * np.pi * 3 * freq * t) * np.exp(-t * 10)
    env = (1 - np.exp(-t * 400)) * np.exp(-t * 2.2)
    return sig * env


def stereo(mono, width=0.0, delay=0.013):
    """오른쪽을 조금 늦춰 좌우 폭을 만든다(반복 구간이므로 끝에서 처음으로 돌려 보낸다)."""
    right = np.roll(mono, int(delay * RATE))
    left = mono
    mid, side = (left + right) / 2, (left - right) / 2
    return np.stack([mid + side * (1 + width), mid - side * (1 + width)], axis=1)


def reverb(buf, taps=((0.19, 0.32), (0.31, 0.24), (0.47, 0.18), (0.71, 0.12), (1.03, 0.08))):
    out = buf.copy()
    for sec, gain in taps:
        out += np.roll(buf, int(sec * RATE)) * gain
    return out


def finish(buf, peak=0.7):
    buf = buf - buf.mean(axis=0)
    buf = np.tanh(buf / np.abs(buf).max() * 1.6) / np.tanh(1.6)
    return buf / np.abs(buf).max() * peak


def save(path, data):
    """WAV 로 쓴 뒤 ffmpeg 가 있으면 OGG(Vorbis)로 바꿔 저장소 용량을 줄인다. 없으면 WAV 그대로 둔다."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    pcm = (np.clip(data, -1, 1) * 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(pcm.shape[1]); w.setsampwidth(2); w.setframerate(RATE)
        w.writeframes(pcm.tobytes())
    if shutil.which("ffmpeg"):
        ogg = path[:-4] + ".ogg"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", path, "-c:a", "libvorbis", "-q:a", "4", ogg], check=True)
        os.remove(path)
        path = ogg
    rms = float(np.sqrt((data ** 2).mean()))
    seam = float(np.abs(data[0] - data[-1]).max())
    print("%-14s %5.1fs  peak %.2f  rms %.3f  seam %.4f  %d KB" % (os.path.basename(path), data.shape[0] / RATE, np.abs(data).max(), rms, seam, os.path.getsize(path) // 1024))


def music(chords, bar, arp, arp_step, arp_gain, bright, bass_gain):
    total = bar * len(chords)
    buf = np.zeros(int(total * RATE))
    for i, chord in enumerate(chords):
        t0 = i * bar
        for note in chord:
            place(buf, t0, pad(hz(note), bar, bright=bright) * 0.5)
        place(buf, t0, pad(hz(chord[0] - 12), bar, attack=1.5, bright=0.15, detune=0.001) * bass_gain)
        steps = int(bar / arp_step)
        for s in range(steps):
            pattern = arp[s % len(arp)]
            if pattern is None:
                continue
            note = chord[pattern % len(chord)] + 12 * (1 + pattern // len(chord))
            place(buf, t0 + s * arp_step, pluck(hz(note), bright=bright) * arp_gain * (0.75 + 0.25 * ((s * 7) % 4) / 3))
    return finish(stereo(reverb(buf), 0.5))


def noise_loop(seconds, low, high, swell=0.25, gusts=3):
    n = int(seconds * RATE)
    spec = np.fft.rfft(rng.standard_normal(n))
    f = np.fft.rfftfreq(n, 1 / RATE)
    shape = 1 / (1 + (low / np.maximum(f, 1)) ** 4) / (1 + (f / high) ** 4)
    sig = np.fft.irfft(spec * shape, n)                    # 주기 신호라 끝과 처음이 저절로 이어진다
    t = np.arange(n) / RATE
    env = 1.0
    for k in range(1, gusts + 1):
        env = env + swell * np.sin(2 * np.pi * k * t / seconds + rng.uniform(0, 6.28)) / k
    return sig * env


def main():
    bgm = os.path.join(ROOT, "Assets", "Audio", "BGM", "Resources", "Audio")
    amb = os.path.join(ROOT, "Assets", "Audio", "Ambient", "Resources", "Audio")
    # 도시: A 단조. Am9 – Fmaj7 – Cmaj7 – Em7, 마디당 12초
    save(os.path.join(bgm, "bgm_city.wav"), music([(57, 60, 64, 71), (53, 57, 60, 64), (48, 52, 55, 59), (52, 55, 59, 62)], 12.0,
                                                   [0, None, None, 2, None, None, 3, None, 1, None, None, None], 1.0, 0.16, 0.45, 0.5))
    # 퍼즐: D 단조. Dm7 – Bbmaj7 – Fmaj7 – C, 마디당 8초, 8분음표 아르페지오
    save(os.path.join(bgm, "bgm_puzzle.wav"), music([(50, 53, 57, 60), (46, 50, 53, 57), (53, 57, 60, 64), (48, 52, 55, 60)], 8.0,
                                                     [0, 2, 1, 3, None, 2, 4, 1, 0, 3, None, 2, 5, None, 1, 3], 0.5, 0.2, 0.55, 0.4))
    wind = noise_loop(24.0, 90, 700, 0.3, 4) + 0.5 * noise_loop(24.0, 300, 2400, 0.45, 5)
    save(os.path.join(amb, "amb_city.wav"), finish(stereo(wind, 0.8, 0.021), 0.5))
    rain = noise_loop(12.0, 1200, 9000, 0.08, 3) + 0.35 * noise_loop(12.0, 200, 1200, 0.2, 3)
    save(os.path.join(amb, "amb_rain.wav"), finish(stereo(rain, 0.9, 0.009), 0.6))


if __name__ == "__main__":
    main()
