using System.Collections.Generic;
using UnityEngine;

namespace Blackout
{
    /// <summary>효과음. 외부 음원 없이 코드로 합성한다(저작권 문제 없음). 음량은 설정을 따른다.</summary>
    public sealed class Sfx : MonoBehaviour
    {
        public static Sfx I { get; private set; }
        public float Volume = 0.9f, AmbientVolume = 0.6f, MusicVolume = 0.7f;
        public bool Haptics = true;
        AudioSource source, hum, musicA, musicB, ambient, rain;
        string track = "";
        float musicMix = 1f;        // 0 = musicA 가 들림, 1 = musicB 가 들림
        bool onB;
        float rainGoal;
        readonly Dictionary<string, AudioClip> clips = new Dictionary<string, AudioClip>();
        const int Rate = 44100;

        public static Sfx Create(Transform parent)
        {
            var go = new GameObject("Sfx");
            go.transform.SetParent(parent, false);
            I = go.AddComponent<Sfx>();
            I.source = go.AddComponent<AudioSource>();
            I.source.playOnAwake = false;
            I.hum = go.AddComponent<AudioSource>();
            I.hum.loop = true; I.hum.playOnAwake = false; I.hum.volume = 0f;
            I.musicA = I.Loop(go); I.musicB = I.Loop(go); I.ambient = I.Loop(go); I.rain = I.Loop(go);
            I.ambient.clip = Resources.Load<AudioClip>("Audio/amb_city");
            I.rain.clip = Resources.Load<AudioClip>("Audio/amb_rain");
            if (I.ambient.clip != null) I.ambient.Play();
            I.Build();
            return I;
        }

        AudioClip Make(string name, float seconds, System.Func<float, float, float> wave)
        {
            int n = (int)(seconds * Rate);
            var data = new float[n];
            for (int i = 0; i < n; i++)
            {
                float t = i / (float)Rate;
                data[i] = Mathf.Clamp(wave(t, t / seconds), -1f, 1f);
            }
            AudioClip clip = AudioClip.Create(name, n, 1, Rate, false);
            clip.SetData(data, 0);
            clips[name] = clip;
            return clip;
        }

        static float Sin(float f, float t) { return Mathf.Sin(2f * Mathf.PI * f * t); }

        void Build()
        {
            var rng = new System.Random(3);
            Make("click", 0.07f, (t, k) => Sin(1500f - 700f * k, t) * (1f - k) * 0.35f);
            Make("switch", 0.16f, (t, k) => (Sin(180f, t) * 0.6f + ((float)rng.NextDouble() - 0.5f) * 0.8f * (k < 0.15f ? 1f : 0f)) * Mathf.Exp(-k * 9f) * 0.8f);
            Make("connect", 0.22f, (t, k) => (Sin(660f, t) + 0.5f * Sin(990f, t)) * Mathf.Exp(-k * 5f) * 0.3f);
            Make("error", 0.28f, (t, k) => Mathf.Sign(Sin(150f, t)) * (1f - k) * 0.22f);
            Make("coin", 0.35f, (t, k) => (Sin(k < 0.3f ? 988f : 1319f, t)) * Mathf.Exp(-k * 4f) * 0.3f);
            Make("power", 1.8f, (t, k) => (Sin(60f + 340f * k * k, t) * 0.35f + Sin(120f + 680f * k * k, t) * 0.15f) * Mathf.Min(1f, k * 6f) * (1f - k * 0.3f));
            Make("success", 1.6f, (t, k) =>
            {
                float a = Sin(523.25f, t) * Mathf.Exp(-t * 2.2f);
                float b = t > 0.16f ? Sin(659.25f, t) * Mathf.Exp(-(t - 0.16f) * 2.2f) : 0f;
                float c = t > 0.32f ? Sin(783.99f, t) * Mathf.Exp(-(t - 0.32f) * 2.0f) : 0f;
                float d = t > 0.5f ? Sin(1046.5f, t) * Mathf.Exp(-(t - 0.5f) * 1.6f) : 0f;
                return (a + b + c + d) * 0.22f;
            });
            Make("fail", 0.8f, (t, k) => (Sin(220f - 90f * k, t) + 0.4f * Sin(110f, t)) * (1f - k) * 0.3f);
            hum.clip = Make("hum", 2f, (t, k) => (Sin(60f, t) * 0.5f + Sin(120f, t) * 0.3f + Sin(180f, t) * 0.12f) * 0.25f);
        }

        AudioSource Loop(GameObject go)
        {
            var a = go.AddComponent<AudioSource>();
            a.loop = true; a.playOnAwake = false; a.volume = 0f; a.spatialBlend = 0f;
            return a;
        }

        /// <summary>배경음악을 바꾼다("city", "puzzle", 빈 문자열 = 끔). 두 곡은 서서히 섞이며 바뀐다.</summary>
        public static void Music(string name)
        {
            if (I == null || I.track == name) return;
            I.track = name ?? "";
            AudioSource next = I.onB ? I.musicA : I.musicB;
            AudioClip clip = I.track.Length > 0 ? Resources.Load<AudioClip>("Audio/bgm_" + I.track) : null;
            next.clip = clip;
            if (clip != null) next.Play(); else next.Stop();
            I.onB = !I.onB;
        }

        /// <summary>비 소리를 켜고 끈다.</summary>
        public static void Rain(bool on) { if (I != null) I.rainGoal = on ? 1f : 0f; }

        void Update()
        {
            float dt = Time.unscaledDeltaTime;
            musicMix = Mathf.MoveTowards(musicMix, onB ? 1f : 0f, dt / 1.5f);
            float volume = MusicVolume * 0.55f;
            musicA.volume = (1f - musicMix) * volume;
            musicB.volume = musicMix * volume;
            if (musicA.volume <= 0.0005f && musicA.isPlaying && onB) musicA.Stop();
            if (musicB.volume <= 0.0005f && musicB.isPlaying && !onB) musicB.Stop();
            ambient.volume = AmbientVolume * 0.35f * (1f - rain.volume);
            rain.volume = Mathf.MoveTowards(rain.volume, rainGoal * AmbientVolume * 0.6f, dt * 0.5f);
            if (rain.clip != null && rain.volume > 0.001f && !rain.isPlaying) rain.Play();
            if (rain.volume <= 0.001f && rain.isPlaying && rainGoal <= 0f) rain.Stop();
        }

        public static void Play(string name, float gain = 1f)
        {
            if (I == null) return;
            AudioClip clip;
            if (I.clips.TryGetValue(name, out clip)) I.source.PlayOneShot(clip, I.Volume * gain);
        }

        /// <summary>변압기·전력 가동음. 전기가 들어온 정도만큼 들린다.</summary>
        public static void Hum(float amount)
        {
            if (I == null) return;
            I.hum.volume = amount * I.AmbientVolume * 0.25f;
            if (amount > 0.01f && !I.hum.isPlaying) I.hum.Play();
            if (amount <= 0.01f && I.hum.isPlaying) I.hum.Stop();
        }

        public static void Buzz()
        {
            if (I == null || !I.Haptics) return;
#if (UNITY_ANDROID || UNITY_IOS) && !UNITY_EDITOR
            Handheld.Vibrate();
#endif
        }
    }
}
