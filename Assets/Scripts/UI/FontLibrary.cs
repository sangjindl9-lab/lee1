using System.Collections.Generic;
using UnityEngine;
using UnityEngine.TextCore.LowLevel;
using UnityEngine.TextCore.Text;

namespace Blackout.UI
{
    /// <summary>
    /// 20개 언어용 글꼴. 라틴·키릴 본문 글꼴 하나에 한국어·일본어·중국어·아랍어·힌디어·태국어 글꼴을 대체 글꼴로 잇는다.
    /// 한자는 언어마다 모양이 달라서(한·중·일) 언어에 맞는 글꼴이 먼저 오도록 순서를 바꾼 묶음을 따로 둔다.
    /// </summary>
    public static class FontLibrary
    {
        public static FontAsset Display { get; private set; }
        static readonly Dictionary<string, FontAsset> bodyByOrder = new Dictionary<string, FontAsset>();
        static readonly Dictionary<string, FontAsset> loaded = new Dictionary<string, FontAsset>();
        static Font latin;

        static FontAsset Load(string resource)
        {
            if (loaded.TryGetValue(resource, out FontAsset cached)) return cached;
            var font = Resources.Load<Font>("Fonts/" + resource);
            if (font == null) { Debug.LogError("[font] 글꼴 없음: " + resource); return null; }
            FontAsset asset = FontAsset.CreateFontAsset(font, 56, 6, GlyphRenderMode.SDFAA, 2048, 2048, AtlasPopulationMode.Dynamic, true);
            if (asset == null) { Debug.LogError("[font] 글꼴 에셋 생성 실패: " + resource); return null; }
            asset.name = resource;
            loaded[resource] = asset;
            return asset;
        }

        public static void Init()
        {
            latin = Resources.Load<Font>("Fonts/NotoSans-Medium");
            Display = Load("BarlowCondensed-SemiBold");
            if (Display != null) Display.fallbackFontAssetTable = new List<FontAsset> { Body("en") };
        }

        /// <summary>언어 코드에 맞는 본문 글꼴 묶음.</summary>
        public static FontAsset Body(string language)
        {
            string order = language == "ja" ? "JP,KR,SC,TC"
                : language == "zh-Hans" ? "SC,TC,JP,KR"
                : language == "zh-Hant" ? "TC,SC,JP,KR"
                : "KR,JP,SC,TC";
            if (bodyByOrder.TryGetValue(order, out FontAsset cached)) return cached;

            if (latin == null) latin = Resources.Load<Font>("Fonts/NotoSans-Medium");
            FontAsset body = FontAsset.CreateFontAsset(latin, 56, 6, GlyphRenderMode.SDFAA, 2048, 2048, AtlasPopulationMode.Dynamic, true);
            body.name = "Body-" + order;
            var fallbacks = new List<FontAsset>();
            foreach (string cjk in order.Split(',')) Add(fallbacks, Load("NotoSans" + cjk + "-Medium"));
            Add(fallbacks, Load("NotoSansArabic-Medium"));
            Add(fallbacks, Load("NotoSansDevanagari-Medium"));
            Add(fallbacks, Load("NotoSansThai-Medium"));
            body.fallbackFontAssetTable = fallbacks;
            bodyByOrder[order] = body;
            return body;
        }

        static void Add(List<FontAsset> list, FontAsset asset) { if (asset != null) list.Add(asset); }
    }
}
