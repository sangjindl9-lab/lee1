using System;
using System.Collections.Generic;
using System.Text;

namespace Blackout.Localization
{
    public sealed class LocaleIssue
    {
        public string Language;
        public string Kind;      // missing, extra, empty, placeholder, plural, overflow
        public string Key;
        public string Detail;
    }

    /// <summary>언어팩 자동 검사: 번역 누락, 남는 키, 빈 값, 자리표시자 불일치, 복수형 갈래 누락, 잘릴 위험.</summary>
    public static class LocaleAudit
    {
        /// <summary>좁은 자리에 들어가는 문구의 폭 한도(한글 한 글자 폭 = 1). 키 머리말로 구분한다.</summary>
        public static double WidthLimit(string key)
        {
            if (key.StartsWith("tab.", StringComparison.Ordinal)) return 7;
            if (key.StartsWith("btn.", StringComparison.Ordinal)) return 12;
            if (key.StartsWith("hud.", StringComparison.Ordinal)) return 9;
            if (key.StartsWith("chip.", StringComparison.Ordinal)) return 9;
            return 0;
        }

        /// <summary>글자 폭 추정. 한중일 글자는 1, 라틴 등은 0.55, 결합 부호는 0.</summary>
        public static double Width(string text)
        {
            double w = 0;
            foreach (char c in text)
            {
                if (c >= 0x0300 && c <= 0x036F) continue;                       // 결합 부호
                if (c >= 0x0E31 && c <= 0x0E3A && c != 0x0E32 && c != 0x0E33) continue;   // 태국어 위·아래 모음
                if (c >= 0x0E47 && c <= 0x0E4E) continue;                       // 태국어 성조
                if ((c >= 0x0900 && c <= 0x0903) || (c >= 0x093A && c <= 0x094F && c != 0x093D) || (c >= 0x0951 && c <= 0x0957)) { w += 0.25; continue; } // 데바나가리 모음 부호
                if (c >= 0x064B && c <= 0x065F) continue;                       // 아랍어 모음 부호
                bool wide = (c >= 0x1100 && c <= 0x11FF) || (c >= 0x2E80 && c <= 0x9FFF) || (c >= 0xAC00 && c <= 0xD7A3) || (c >= 0xF900 && c <= 0xFAFF) || (c >= 0xFF00 && c <= 0xFF60);
                w += wide ? 1.0 : (c == ' ' ? 0.3 : 0.55);
            }
            return w;
        }

        static List<string> Placeholders(string text)
        {
            var list = new List<string>();
            int i = 0;
            while ((i = text.IndexOf('{', i)) >= 0)
            {
                int close = text.IndexOf('}', i);
                if (close < 0) break;
                list.Add(text.Substring(i, close - i + 1));
                i = close + 1;
            }
            list.Sort(string.CompareOrdinal);
            return list;
        }

        public static List<LocaleIssue> Run(LanguagePack basePack, IEnumerable<LanguagePack> packs)
        {
            var issues = new List<LocaleIssue>();
            foreach (LanguagePack pack in packs)
            {
                foreach (KeyValuePair<string, string> kv in basePack.Strings)
                {
                    string value;
                    if (!pack.Strings.TryGetValue(kv.Key, out value)) { Add(issues, pack, "missing", kv.Key, ""); continue; }
                    if (value.Trim().Length == 0) { Add(issues, pack, "empty", kv.Key, ""); continue; }
                    string want = string.Join(" ", Placeholders(kv.Value).ToArray()), got = string.Join(" ", Placeholders(value).ToArray());
                    if (want != got) Add(issues, pack, "placeholder", kv.Key, "기준 [" + want + "] ≠ [" + got + "]");
                    double limit = WidthLimit(kv.Key);
                    if (limit > 0 && Width(value) > limit) Add(issues, pack, "overflow", kv.Key, "폭 " + Width(value).ToString("0.0") + " > " + limit + " : " + value);
                }
                foreach (KeyValuePair<string, Dictionary<string, string>> kv in basePack.Plurals)
                {
                    Dictionary<string, string> forms;
                    if (!pack.Plurals.TryGetValue(kv.Key, out forms)) { Add(issues, pack, "missing", kv.Key, "복수형"); continue; }
                    foreach (string category in PluralRules.Required(pack.Code))
                    {
                        string form;
                        if (!forms.TryGetValue(category, out form) || form.Trim().Length == 0) Add(issues, pack, "plural", kv.Key, "갈래 없음: " + category);
                    }
                }
                foreach (string key in pack.Strings.Keys)
                    if (!basePack.Strings.ContainsKey(key)) Add(issues, pack, "extra", key, "");
                foreach (string key in pack.Plurals.Keys)
                    if (!basePack.Plurals.ContainsKey(key)) Add(issues, pack, "extra", key, "복수형");
            }
            return issues;
        }

        static void Add(List<LocaleIssue> issues, LanguagePack pack, string kind, string key, string detail)
        {
            issues.Add(new LocaleIssue { Language = pack.Code, Kind = kind, Key = key, Detail = detail });
        }

        public static int Count(List<LocaleIssue> issues, string language, string kind)
        {
            int n = 0;
            foreach (LocaleIssue i in issues) if (i.Language == language && i.Kind == kind) n++;
            return n;
        }
    }
}
