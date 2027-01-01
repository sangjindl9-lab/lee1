using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace Blackout.Localization
{
    /// <summary>언어팩 하나. Assets/Localization/Languages 의 JSON 파일 하나에 해당한다.</summary>
    public sealed class LanguagePack
    {
        public string Code;
        public string NativeName;
        public string EnglishName;
        public bool Rtl;
        public string Review = "machine";   // native: 원어민 검수 완료, terms: 초안 + 핵심 용어 현지 자료 대조, machine: 기계번역 초안(검수 필요)
        public readonly Dictionary<string, string> Strings = new Dictionary<string, string>();
        public readonly Dictionary<string, Dictionary<string, string>> Plurals = new Dictionary<string, Dictionary<string, string>>();

        public static LanguagePack FromJson(string json)
        {
            Dictionary<string, object> o = Json.ParseObject(json);
            Dictionary<string, object> meta = o.Obj("meta");
            var pack = new LanguagePack
            {
                Code = meta.Str("code"),
                NativeName = meta.Str("name"),
                EnglishName = meta.Str("english"),
                Rtl = meta.Bool("rtl"),
                Review = meta.Str("review", "machine"),
            };
            if (string.IsNullOrEmpty(pack.Code)) throw new FormatException("언어팩에 code가 없습니다.");
            Dictionary<string, object> strings = o.Obj("strings");
            if (strings == null) throw new FormatException(pack.Code + ": strings가 없습니다.");
            foreach (KeyValuePair<string, object> kv in strings)
            {
                if (kv.Value is string) pack.Strings[kv.Key] = (string)kv.Value;
                else if (kv.Value is Dictionary<string, object>)
                {
                    var forms = new Dictionary<string, string>();
                    foreach (KeyValuePair<string, object> f in (Dictionary<string, object>)kv.Value) forms[f.Key] = f.Value as string ?? "";
                    pack.Plurals[kv.Key] = forms;
                }
                else throw new FormatException(pack.Code + ": " + kv.Key + " 값의 형식이 잘못됐습니다.");
            }
            return pack;
        }
    }

    /// <summary>복수형 규칙(CLDR 기준, 정수만 다룬다).</summary>
    public static class PluralRules
    {
        public static string Category(string language, long n)
        {
            if (n < 0) n = -n;
            long m10 = n % 10, m100 = n % 100;
            switch (language)
            {
                case "en": case "de": case "it": case "es": case "tr":
                    return n == 1 ? "one" : "other";
                case "fr": case "pt-BR": case "hi":
                    return n == 0 || n == 1 ? "one" : "other";
                case "fil":
                    return n == 1 || n == 2 || n == 3 || (m10 != 4 && m10 != 6 && m10 != 9) ? "one" : "other";
                case "ru":
                    if (m10 == 1 && m100 != 11) return "one";
                    if (m10 >= 2 && m10 <= 4 && !(m100 >= 12 && m100 <= 14)) return "few";
                    return "many";
                case "pl":
                    if (n == 1) return "one";
                    if (m10 >= 2 && m10 <= 4 && !(m100 >= 12 && m100 <= 14)) return "few";
                    return "many";
                case "ar":
                    if (n == 0) return "zero";
                    if (n == 1) return "one";
                    if (n == 2) return "two";
                    if (m100 >= 3 && m100 <= 10) return "few";
                    if (m100 >= 11) return "many";
                    return "other";
                default:
                    return "other";   // ko, ja, zh-Hans, zh-Hant, vi, th, id, ms
            }
        }

        /// <summary>이 언어의 복수형 문장이 갖춰야 하는 갈래.</summary>
        public static string[] Required(string language)
        {
            switch (language)
            {
                case "en": case "de": case "it": case "es": case "tr": case "fr": case "pt-BR": case "hi": case "fil":
                    return new[] { "one", "other" };
                case "ru": case "pl": return new[] { "one", "few", "many", "other" };
                case "ar": return new[] { "zero", "one", "two", "few", "many", "other" };
                default: return new[] { "other" };
            }
        }
    }

    /// <summary>현재 언어로 문장을 만들어 준다. 없는 키는 영어로, 영어에도 없으면 키 자체를 돌려주고 기록한다.</summary>
    public sealed class Localizer
    {
        public static readonly string[] Supported =
        {
            "ko", "en", "ja", "zh-Hans", "zh-Hant", "es", "fr", "de", "pt-BR", "it",
            "ru", "ar", "hi", "id", "vi", "th", "tr", "pl", "ms", "fil",
        };
        public const string FallbackCode = "en";

        public LanguagePack Current { get; private set; }
        public LanguagePack Fallback { get; private set; }
        public readonly HashSet<string> Missing = new HashSet<string>();
        public event Action Changed;

        public string Code { get { return Current != null ? Current.Code : FallbackCode; } }
        public bool Rtl { get { return Current != null && Current.Rtl; } }

        public void SetFallback(LanguagePack pack) { Fallback = pack; }

        public void SetLanguage(LanguagePack pack)
        {
            Current = pack;
            if (Changed != null) Changed();
        }

        /// <summary>기기 언어 표기(예: "pt-PT", "zh-TW", "tl")를 지원 언어 코드로 바꾼다. 지원하지 않으면 영어.</summary>
        public static string Match(string tag)
        {
            if (string.IsNullOrEmpty(tag)) return FallbackCode;
            string t = tag.Replace('_', '-');
            foreach (string code in Supported) if (string.Equals(code, t, StringComparison.OrdinalIgnoreCase)) return code;
            string[] parts = t.Split('-');
            string lang = parts[0].ToLowerInvariant();
            if (lang == "zh")
            {
                string rest = t.ToLowerInvariant();
                bool traditional = rest.Contains("hant") || rest.EndsWith("-tw") || rest.EndsWith("-hk") || rest.EndsWith("-mo");
                return traditional ? "zh-Hant" : "zh-Hans";
            }
            if (lang == "pt") return "pt-BR";
            if (lang == "tl") return "fil";
            if (lang == "in") return "id";
            foreach (string code in Supported) if (code == lang) return code;
            return FallbackCode;
        }

        string Lookup(string key)
        {
            string value;
            if (Current != null && Current.Strings.TryGetValue(key, out value)) return value;
            Missing.Add(Code + ":" + key);
            if (Fallback != null && Fallback.Strings.TryGetValue(key, out value)) return value;
            return key;
        }

        public bool Has(string key)
        {
            return Current != null && (Current.Strings.ContainsKey(key) || Current.Plurals.ContainsKey(key));
        }

        public string T(string key) { return Lookup(key); }

        /// <summary>{0}, {1} … 자리에 값을 넣는다.</summary>
        public string T(string key, params object[] args) { return Format(Lookup(key), null, args); }

        /// <summary>{name} 자리에 값을 넣는다.</summary>
        public string T(string key, IDictionary<string, string> named) { return Format(Lookup(key), named, null); }

        /// <summary>수에 맞는 복수형 문장을 고르고 {n} 자리에 현지화한 수를 넣는다.</summary>
        public string Plural(string key, long n, params object[] args)
        {
            string template = null;
            Dictionary<string, string> forms;
            string language = Code;
            if (Current == null || !Current.Plurals.TryGetValue(key, out forms))
            {
                Missing.Add(Code + ":" + key);
                language = FallbackCode;
                if (Fallback == null || !Fallback.Plurals.TryGetValue(key, out forms)) return key;
            }
            if (!forms.TryGetValue(PluralRules.Category(language, n), out template) && !forms.TryGetValue("other", out template)) return key;
            var named = new Dictionary<string, string> { { "n", Number(n) } };
            return Format(template, named, args);
        }

        public static string Format(string template, IDictionary<string, string> named, object[] args)
        {
            if (template.IndexOf('{') < 0) return template;
            var sb = new StringBuilder();
            int i = 0;
            while (i < template.Length)
            {
                char c = template[i];
                int close = c == '{' ? template.IndexOf('}', i) : -1;
                if (close < 0) { sb.Append(c); i++; continue; }
                string name = template.Substring(i + 1, close - i - 1);
                int index;
                string value;
                if (int.TryParse(name, NumberStyles.None, CultureInfo.InvariantCulture, out index) && args != null && index < args.Length)
                    sb.Append(Convert.ToString(args[index], CultureInfo.InvariantCulture));
                else if (named != null && named.TryGetValue(name, out value)) sb.Append(value);
                else sb.Append(template, i, close - i + 1);
                i = close + 1;
            }
            return sb.ToString();
        }

        // ── 숫자 표시 ───────────────────────────────────────────────────────────
        string GroupSeparator()
        {
            switch (Code)
            {
                case "de": case "es": case "it": case "id": case "tr": case "vi": case "pt-BR": return ".";
                case "fr": return "\u202F";
                case "ru": case "pl": return "\u00A0";
                default: return ",";
            }
        }

        string DecimalSeparator()
        {
            switch (Code)
            {
                case "de": case "es": case "it": case "id": case "tr": case "vi": case "pt-BR": case "fr": case "ru": case "pl": return ",";
                default: return ".";
            }
        }

        /// <summary>자릿수 구분을 넣은 정수. 힌디어는 인도식(12,34,567)으로 묶는다.</summary>
        public string Number(long n)
        {
            string digits = Math.Abs(n).ToString(CultureInfo.InvariantCulture);
            string sep = GroupSeparator();
            var sb = new StringBuilder();
            int len = digits.Length;
            for (int i = 0; i < len; i++)
            {
                int fromEnd = len - i;
                sb.Append(digits[i]);
                if (fromEnd <= 1) continue;
                bool boundary = Code == "hi" ? (fromEnd == 4 || (fromEnd > 4 && (fromEnd - 4) % 2 == 0)) : (fromEnd - 1) % 3 == 0;
                if (boundary) sb.Append(sep);
            }
            return (n < 0 ? "-" : "") + sb;
        }

        public string Decimal(double value, int digits)
        {
            double rounded = Math.Round(Math.Abs(value), digits, MidpointRounding.AwayFromZero);
            long whole = (long)Math.Floor(rounded);
            string result = Number(whole);
            if (digits > 0)
            {
                long frac = (long)Math.Round((rounded - whole) * Math.Pow(10, digits));
                result += DecimalSeparator() + frac.ToString(CultureInfo.InvariantCulture).PadLeft(digits, '0');
            }
            return (value < 0 && rounded > 0 ? "-" : "") + result;
        }

        /// <summary>큰 수를 줄여 쓴다. 한국어·일본어·중국어는 만·억 단위, 그 밖은 K·M·B.</summary>
        public string Compact(double value)
        {
            double a = Math.Abs(value);
            string sign = value < 0 ? "-" : "";
            string[] units;
            double step;
            switch (Code)
            {
                case "ko": units = new[] { "만", "억", "조" }; step = 1e4; break;
                case "ja": units = new[] { "万", "億", "兆" }; step = 1e4; break;
                case "zh-Hans": units = new[] { "万", "亿", "兆" }; step = 1e4; break;
                case "zh-Hant": units = new[] { "萬", "億", "兆" }; step = 1e4; break;
                default: units = new[] { "K", "M", "B" }; step = 1e3; break;
            }
            if (a < step * (step == 1e4 ? 1 : 10)) return sign + Number((long)Math.Round(a));
            int unit = 0;
            double scaled = a / step;
            while (scaled >= step && unit < units.Length - 1) { scaled /= step; unit++; }
            string num = scaled >= 100 ? Number((long)Math.Floor(scaled)) : Decimal(Math.Floor(scaled * 10) / 10, scaled == Math.Floor(scaled) ? 0 : 1);
            return sign + num + units[unit];
        }

        public string Percent(double ratio)
        {
            string n = Number((long)Math.Round(ratio * 100));
            switch (Code)
            {
                case "tr": return "%" + n;
                case "fr": case "de": case "ru": case "pl": case "es": return n + "\u00A0%";
                default: return n + "%";
            }
        }
    }
}
