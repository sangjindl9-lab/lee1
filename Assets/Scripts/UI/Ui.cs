using System;
using System.Collections.Generic;
using System.Globalization;
using Blackout.Localization;
using UnityEngine;
using UnityEngine.UIElements;

namespace Blackout.UI
{
    /// <summary>BLACKOUT UI 의 공통 규칙: 색, 글자, 모서리를 깎은 산업용 패널, 버튼, 전용 아이콘.</summary>
    public static class Ui
    {
        public static readonly Color Navy = Hex("#081421"), Charcoal = Hex("#101923"), Cyan = Hex("#28D7FF"), Amber = Hex("#FFB52E");
        public static readonly Color Green = Hex("#35D69B"), Red = Hex("#FF5353"), White = Hex("#EDF4FA"), Dim = Hex("#8FA3B5"), Line = Hex("#24384B");
        public static bool Rtl;
        public static Action ClickSound;

        /// <summary>
        /// 숫자와 단위("2,010 kW", "0 / 9,000")처럼 항상 왼쪽→오른쪽으로 읽어야 하는 조각을 감싼다.
        /// 아랍어 같은 오른쪽→왼쪽 문장 안에서 순서가 뒤바뀌지 않게 방향 격리 문자(LRI…PDI)를 쓴다.
        /// </summary>
        public static string Ltr(string text)
        {
            return Rtl && UiRoot.AdvancedText ? "\u2066" + text + "\u2069" : text;
        }

        public static Color Hex(string hex)
        {
            Color c;
            return ColorUtility.TryParseHtmlString(hex, out c) ? c : Color.magenta;
        }

        public static Color Alpha(Color c, float a) { return new Color(c.r, c.g, c.b, a); }

        public static VisualElement Row(float gap = 0f)
        {
            var e = new VisualElement();
            e.style.flexDirection = Rtl ? FlexDirection.RowReverse : FlexDirection.Row;
            e.style.alignItems = Align.Center;
            e.pickingMode = PickingMode.Ignore;
            return e;
        }

        public static VisualElement Col()
        {
            var e = new VisualElement();
            e.style.flexDirection = FlexDirection.Column;
            e.pickingMode = PickingMode.Ignore;
            return e;
        }

        public static VisualElement Gap(float size)
        {
            var e = new VisualElement();
            e.style.width = size; e.style.height = size; e.style.flexShrink = 0;
            e.pickingMode = PickingMode.Ignore;
            return e;
        }

        public static VisualElement Grow()
        {
            var e = new VisualElement();
            e.style.flexGrow = 1;
            e.pickingMode = PickingMode.Ignore;
            return e;
        }

        public static Label Text(string text, float size, Color color, bool display = false)
        {
            var l = new Label(text);
            l.style.fontSize = size;
            l.style.color = color;
            l.style.marginLeft = 0; l.style.marginRight = 0; l.style.marginTop = 0; l.style.marginBottom = 0;
            l.style.paddingLeft = 0; l.style.paddingRight = 0; l.style.paddingTop = 0; l.style.paddingBottom = 0;
            l.style.whiteSpace = WhiteSpace.Normal;
            l.style.unityTextAlign = Rtl ? TextAnchor.UpperRight : TextAnchor.UpperLeft;
            if (display) l.style.unityFontDefinition = new StyleFontDefinition(FontLibrary.Display);
            l.pickingMode = PickingMode.Ignore;
            return l;
        }

        /// <summary>좁은 자리에 들어가는 글자는 넘치면 크기를 줄인다(번역문이 길어도 잘리지 않게).</summary>
        public static Label Fit(Label label, float maxWidth, float baseSize, float minSize = 20f)
        {
            float em = Mathf.Max(0.1f, (float)LocaleAudit.Width(label.text));
            float size = Mathf.Clamp(maxWidth / em, minSize, baseSize);
            label.style.fontSize = size;
            label.style.whiteSpace = WhiteSpace.NoWrap;
            return label;
        }

        /// <summary>모서리를 비스듬히 깎은 판. 왼쪽 위와 오른쪽 아래를 깎아 산업용 명판 느낌을 낸다.</summary>
        public static VisualElement Plate(VisualElement e, Color fill, Color stroke, float cut = 18f, float strokeWidth = 2f, Color? accent = null)
        {
            e.generateVisualContent += ctx =>
            {
                float w = e.resolvedStyle.width, h = e.resolvedStyle.height;
                if (float.IsNaN(w) || float.IsNaN(h) || w < 2f || h < 2f) return;
                float c = Mathf.Min(cut, Mathf.Min(w, h) * 0.45f);
                Painter2D p = ctx.painter2D;
                p.BeginPath();
                p.MoveTo(new Vector2(c, 0)); p.LineTo(new Vector2(w, 0)); p.LineTo(new Vector2(w, h - c));
                p.LineTo(new Vector2(w - c, h)); p.LineTo(new Vector2(0, h)); p.LineTo(new Vector2(0, c));
                p.ClosePath();
                p.fillColor = fill;
                p.Fill();
                if (strokeWidth > 0f)
                {
                    p.strokeColor = stroke; p.lineWidth = strokeWidth;
                    p.Stroke();
                }
                if (accent.HasValue)
                {
                    p.BeginPath();
                    p.MoveTo(new Vector2(0, c + 6f)); p.LineTo(new Vector2(0, c)); p.LineTo(new Vector2(c, 0)); p.LineTo(new Vector2(c + 42f, 0));
                    p.strokeColor = accent.Value; p.lineWidth = 5f;
                    p.Stroke();
                }
            };
            return e;
        }

        public static VisualElement Panel(Color? accent = null, float pad = 28f)
        {
            var e = new VisualElement();
            e.style.paddingLeft = pad; e.style.paddingRight = pad; e.style.paddingTop = pad; e.style.paddingBottom = pad;
            Plate(e, Alpha(Charcoal, 0.94f), Line, 22f, 2f, accent ?? Cyan);
            return e;
        }

        /// <summary>버튼. 누르면 살짝 줄어들고 밝아지며 소리가 난다.</summary>
        public static Button Btn(string text, string icon, Action onClick, Color accent, float height = 104f, bool filled = false, float textWidth = 0f)
        {
            var b = new Button();
            b.AddToClassList("bo-btn");
            b.text = "";
            b.style.height = height;
            b.style.flexDirection = Rtl ? FlexDirection.RowReverse : FlexDirection.Row;
            b.style.alignItems = Align.Center;
            b.style.justifyContent = Justify.Center;
            b.style.paddingLeft = 26; b.style.paddingRight = 26;
            b.style.marginLeft = 0; b.style.marginRight = 0; b.style.marginTop = 0; b.style.marginBottom = 0;
            b.style.backgroundColor = Color.clear;
            b.style.borderLeftWidth = 0; b.style.borderRightWidth = 0; b.style.borderTopWidth = 0; b.style.borderBottomWidth = 0;
            bool down = false;
            b.RegisterCallback<PointerDownEvent>(e => { down = true; b.MarkDirtyRepaint(); }, TrickleDown.TrickleDown);
            b.RegisterCallback<PointerUpEvent>(e => { down = false; b.MarkDirtyRepaint(); }, TrickleDown.TrickleDown);
            b.RegisterCallback<PointerLeaveEvent>(e => { down = false; b.MarkDirtyRepaint(); });
            b.generateVisualContent += ctx =>
            {
                float w = b.resolvedStyle.width, h = b.resolvedStyle.height;
                if (float.IsNaN(w) || w < 2f) return;
                float c = Mathf.Min(16f, h * 0.3f);
                Painter2D p = ctx.painter2D;
                p.BeginPath();
                p.MoveTo(new Vector2(c, 0)); p.LineTo(new Vector2(w, 0)); p.LineTo(new Vector2(w, h - c));
                p.LineTo(new Vector2(w - c, h)); p.LineTo(new Vector2(0, h)); p.LineTo(new Vector2(0, c));
                p.ClosePath();
                p.fillColor = filled ? (down ? Color.Lerp(accent, Color.white, 0.35f) : accent) : (down ? Alpha(accent, 0.35f) : Alpha(Navy, 0.9f));
                p.Fill();
                p.strokeColor = accent; p.lineWidth = filled ? 0f : 2.5f;
                if (!filled) p.Stroke();
            };
            Color fg = filled ? Navy : White;
            if (icon != null)
            {
                b.Add(Icon(icon, height * 0.46f, filled ? Navy : accent));
                if (!string.IsNullOrEmpty(text)) b.Add(Gap(14));
            }
            if (!string.IsNullOrEmpty(text))
            {
                Label l = Text(text, height * 0.36f, fg);
                l.style.unityTextAlign = TextAnchor.MiddleCenter;
                l.style.unityFontStyleAndWeight = FontStyle.Bold;
                if (textWidth > 0f) Fit(l, textWidth, height * 0.36f);
                b.Add(l);
            }
            b.clicked += () => { if (ClickSound != null) ClickSound(); if (onClick != null) onClick(); };
            return b;
        }

        // ── 아이콘 ──────────────────────────────────────────────────────────────
        // 24×24 칸에 그린 전용 아이콘. "f:" 는 채우기, "s:" 는 선. M 이동, L 선, Z 닫기, O 원(cx cy r).
        static readonly Dictionary<string, string[]> IconPaths = new Dictionary<string, string[]>
        {
            { "bolt", new[] { "f:M13 2 L5 13 L11 13 L9 22 L19 10 L13 10 Z" } },
            { "coin", new[] { "s:O12 12 9", "f:M10.5 7.5 L13.5 7.5 L13.5 16.5 L10.5 16.5 Z" } },
            { "gem", new[] { "s:M6 4 L18 4 L22 10 L12 21 L2 10 Z", "s:M2 10 L22 10 M9 4 L7 10 L12 21 L17 10 L15 4" } },
            { "gear", new[] { "s:O12 12 3.4", "s:M12 2 L12 5 M12 19 L12 22 M2 12 L5 12 M19 12 L22 12 M4.9 4.9 L7 7 M17 17 L19.1 19.1 M4.9 19.1 L7 17 M17 7 L19.1 4.9", "s:O12 12 7.2" } },
            { "restore", new[] { "s:M9 2 L9 7 M15 2 L15 7", "f:M6 7 L18 7 L18 12 L15 16 L9 16 L6 12 Z", "s:M12 16 L12 22" } },
            { "company", new[] { "s:M4 21 L4 6 L13 3 L13 21 M13 9 L20 11 L20 21 M2 21 L22 21", "f:M6.5 8 L8.5 8 L8.5 10 L6.5 10 Z M6.5 12 L8.5 12 L8.5 14 L6.5 14 Z M6.5 16 L8.5 16 L8.5 18 L6.5 18 Z M15.5 13 L17.5 13 L17.5 15 L15.5 15 Z M15.5 17 L17.5 17 L17.5 19 L15.5 19 Z" } },
            { "undo", new[] { "s:M9 5 L4 10 L9 15 M4 10 L14 10 L17 11 L19.5 14 L19.5 17 L18 19.5" } },
            { "test", new[] { "f:M7 4 L20 12 L7 20 Z" } },
            { "hint", new[] { "s:O12 9.5 6", "s:M9.5 17 L14.5 17 M10 20 L14 20 M10 14.5 L10 17 M14 14.5 L14 17" } },
            { "close", new[] { "s:M5 5 L19 19 M19 5 L5 19" } },
            { "star", new[] { "f:M12 2 L15 9 L22.5 9.6 L16.8 14.5 L18.6 22 L12 18 L5.4 22 L7.2 14.5 L1.5 9.6 L9 9 Z" } },
            { "star0", new[] { "s:M12 3 L14.6 9.6 L21.4 10.1 L16.2 14.5 L17.8 21 L12 17.4 L6.2 21 L7.8 14.5 L2.6 10.1 L9.4 9.6 Z" } },
            { "lock", new[] { "f:M5 10.5 L19 10.5 L19 21 L5 21 Z", "s:M8 10.5 L8 7 L10 4.2 L14 4.2 L16 7 L16 10.5" } },
            { "check", new[] { "s:M4 12.5 L9.5 18 L20 6" } },
            { "warning", new[] { "s:M12 3 L22 20.5 L2 20.5 Z", "s:M12 9.5 L12 15", "f:O12 17.8 1.1" } },
            { "clock", new[] { "s:O12 12 9", "s:M12 6.5 L12 12 L16 14.5" } },
            { "home", new[] { "s:M3 11.5 L12 3.5 L21 11.5 M5.5 9.5 L5.5 20.5 L18.5 20.5 L18.5 9.5", "f:M10 14 L14 14 L14 20.5 L10 20.5 Z" } },
            { "mv", new[] { "s:M12 2 L7 22 M12 2 L17 22 M4 8 L20 8 M6 13 L18 13 M8.5 16 L17 22 M15.5 16 L7 22" } },
            { "transformer", new[] { "s:M6 8 L18 8 L18 20 L6 20 Z M9 8 L9 4 M15 8 L15 4 M6 12 L3 12 M6 16 L3 16 M18 12 L21 12 M18 16 L21 16" } },
            { "plus", new[] { "s:M12 4 L12 20 M4 12 L20 12" } },
            { "flag", new[] { "s:M6 21 L6 3.5", "f:M6 4 L19 7.5 L6 11 Z" } },
            { "people", new[] { "s:O9 8 3.2", "s:M3 20 L3 18 L6 14.5 L12 14.5 L15 18 L15 20", "s:O17.5 9.5 2.4", "s:M17 13.8 L19.2 13.8 L21.5 17 L21.5 20" } },
            { "truck", new[] { "s:M2 7 L13 7 L13 17 L2 17 Z", "s:M13 10 L18 10 L21.5 13.5 L21.5 17 L13 17", "s:O6.5 17.8 2", "s:O17 17.8 2" } },
            { "flask", new[] { "s:M9.5 3 L14.5 3 M10.5 3 L10.5 9.5 L4.5 19.5 L19.5 19.5 L13.5 9.5 L13.5 3", "s:M7.5 15 L16.5 15" } },
            { "trash", new[] { "s:M4 6.5 L20 6.5 M9 6.5 L9 3.5 L15 3.5 L15 6.5 M6 6.5 L7 21 L17 21 L18 6.5 M10 10 L10 17.5 M14 10 L14 17.5" } },
            { "switch", new[] { "s:M2 15 L8 15 L17 8 M16 15 L22 15", "f:O8 15 1.8", "f:O16 15 1.8" } },
            { "wrench", new[] { "s:M14.5 6 L18 2.5 L21.5 6 L18 9.5 L15.5 9.5 L5.5 19.5 L3.5 19.5 L3.5 17.5 L13.5 7.5 Z" } },
            { "back", new[] { "s:M14.5 4 L6.5 12 L14.5 20" } },
            { "next", new[] { "s:M9.5 4 L17.5 12 L9.5 20" } },
            { "globe", new[] { "s:O12 12 9", "s:M3 12 L21 12 M12 3 L8.5 7.5 L8.5 16.5 L12 21 M12 3 L15.5 7.5 L15.5 16.5 L12 21" } },
            { "sound", new[] { "f:M3 9.5 L8 9.5 L13 5 L13 19 L8 14.5 L3 14.5 Z", "s:M16.5 9 L18.5 12 L16.5 15 M19 6 L22 12 L19 18" } },
            { "vibrate", new[] { "s:M8 4 L16 4 L16 20 L8 20 Z M4 9 L4 15 M20 9 L20 15" } },
            { "save", new[] { "s:M4 4 L17 4 L20 7 L20 20 L4 20 Z M8 4 L8 9.5 L15 9.5 L15 4 M8 20 L8 14 L16 14 L16 20" } },
            { "info", new[] { "s:O12 12 9", "s:M12 11 L12 17", "f:O12 7.6 1.2" } },
            { "wire", new[] { "s:M2 8 L6 12.5 L12 15 L18 12.5 L22 8", "f:O2 8 1.6", "f:O22 8 1.6" } },
            { "pole", new[] { "s:M12 2 L12 22 M5 7 L19 7 M8 12 L16 12", "f:O5 5.6 1.3", "f:O12 4.6 1.3", "f:O19 5.6 1.3" } },
            { "generator", new[] { "s:M3 8 L21 8 L21 19 L3 19 Z M17 8 L17 4 M6.5 19 L6.5 21.5 M17.5 19 L17.5 21.5", "f:M12.8 9.8 L9 14 L11.6 14 L11 17.4 L15 13 L12.4 13 Z" } },
            { "list", new[] { "s:M8 6 L21 6 M8 12 L21 12 M8 18 L21 18", "f:O4 6 1.4", "f:O4 12 1.4", "f:O4 18 1.4" } },
            { "city", new[] { "s:M3 21 L3 10 L9 10 L9 21 M9 21 L9 4 L16 4 L16 21 M16 21 L16 13 L21 13 L21 21 M1.5 21 L22.5 21" } },
            { "retry", new[] { "s:M19.5 12 L18.5 15.8 L15.8 18.5 L12 19.5 L8.2 18.5 L5.5 15.8 L4.5 12 L5.5 8.2 L8.2 5.5 L12 4.5 L15.8 5.5 L18 7.5 M18.5 3.5 L18.5 8 L14 8" } },
            { "moon", new[] { "s:M20 14.5 L16.5 16 L12.5 15.5 L9.5 13 L8 9.5 L8.5 6 L10.5 3.5 L7 4.5 L4 7.5 L3 12 L4.5 16.5 L8 20 L12.5 21 L17 19.5 Z" } },
            { "camera", new[] { "s:M3 7 L8 7 L9.5 4.5 L14.5 4.5 L16 7 L21 7 L21 19 L3 19 Z", "s:O12 13 3.6" } },
            { "gift", new[] { "s:M3 9 L21 9 L21 13 L3 13 Z M5 13 L5 21 L19 21 L19 13 M12 9 L12 21 M12 9 L8.5 4 L6.5 5.5 L8 9 M12 9 L15.5 4 L17.5 5.5 L16 9" } },
            { "chart", new[] { "s:M3 3 L3 21 L21 21", "f:M6.5 13 L9.5 13 L9.5 19 L6.5 19 Z M11.5 8 L14.5 8 L14.5 19 L11.5 19 Z M16.5 11 L19.5 11 L19.5 19 L16.5 19 Z" } },
        };

        public static VisualElement Icon(string name, float size, Color color)
        {
            var e = new VisualElement();
            e.style.width = size; e.style.height = size; e.style.flexShrink = 0;
            e.pickingMode = PickingMode.Ignore;
            string[] paths;
            if (!IconPaths.TryGetValue(name ?? "", out paths)) paths = IconPaths["info"];
            e.generateVisualContent += ctx =>
            {
                Painter2D p = ctx.painter2D;
                float k = size / 24f;
                p.lineJoin = LineJoin.Round; p.lineCap = LineCap.Round;
                foreach (string path in paths)
                {
                    bool fill = path[0] == 'f';
                    string[] tok = path.Substring(2).Split(' ');
                    p.BeginPath();
                    int i = 0;
                    while (i < tok.Length)
                    {
                        string t = tok[i];
                        char cmd = t[0];
                        if (cmd == 'Z') { p.ClosePath(); i++; continue; }
                        float x = float.Parse(t.Substring(1), CultureInfo.InvariantCulture) * k;
                        float y = float.Parse(tok[i + 1], CultureInfo.InvariantCulture) * k;
                        if (cmd == 'M') p.MoveTo(new Vector2(x, y));
                        else if (cmd == 'L') p.LineTo(new Vector2(x, y));
                        else if (cmd == 'O')
                        {
                            float r = float.Parse(tok[i + 2], CultureInfo.InvariantCulture) * k;
                            p.MoveTo(new Vector2(x + r, y));
                            p.Arc(new Vector2(x, y), r, Angle.Degrees(0f), Angle.Degrees(180f));
                            p.Arc(new Vector2(x, y), r, Angle.Degrees(180f), Angle.Degrees(360f));
                            i++;
                        }
                        i += 2;
                    }
                    if (fill) { p.fillColor = color; p.Fill(); }
                    else { p.strokeColor = color; p.lineWidth = Mathf.Max(2f, size * 0.085f); p.Stroke(); }
                }
            };
            return e;
        }

        /// <summary>아이콘과 값이 나란한 작은 표시(자금·전력 등).</summary>
        public static VisualElement Chip(string icon, string value, Color color, float size = 34f)
        {
            VisualElement row = Row();
            row.style.paddingLeft = 14; row.style.paddingRight = 16; row.style.height = size * 1.7f;
            Plate(row, Alpha(Navy, 0.86f), Line, 10f, 1.5f);
            row.Add(Icon(icon, size, color));
            row.Add(Gap(8));
            Label l = Text(value, size * 0.95f, White);
            l.style.whiteSpace = WhiteSpace.NoWrap;
            l.name = "value";
            row.Add(l);
            return row;
        }
    }
}
