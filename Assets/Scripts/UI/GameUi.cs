using System;
using System.Collections.Generic;
using Blackout.Construction;
using Blackout.Economy;
using Blackout.Localization;
using Blackout.Missions;
using Blackout.PowerGrid;
using UnityEngine;
using UnityEngine.UIElements;

namespace Blackout.UI
{
    /// <summary>게임의 모든 화면. 3D 도시가 주인공이 되도록 가장자리에만 얇게 얹고, 자세한 내용은 아래에서 올라오는 판으로 보여 준다.</summary>
    public sealed class GameUi
    {
        readonly GameApp app;
        readonly VisualElement root, labels, hud, sheet, modal, toast;
        Localizer L { get { return app.Data.Loc; } }
        readonly Dictionary<string, VisualElement> labelPool = new Dictionary<string, VisualElement>();
        Label toastLabel;
        float toastUntil;
        Action rebuild;                 // 언어가 바뀌면 지금 화면을 다시 만든다
        Label budgetLabel, timerLabel, moneyLabel;
        public bool Hidden { get; private set; }

        public GameUi(GameApp app, VisualElement root)
        {
            this.app = app;
            this.root = root;
            labels = Layer(); hud = Layer(); sheet = Layer(); modal = Layer(); toast = Layer();
            L.Changed += OnLanguage;
            OnLanguage();
        }

        VisualElement Layer()
        {
            var e = new VisualElement();
            e.style.position = Position.Absolute;
            e.style.left = 0; e.style.right = 0; e.style.top = 0; e.style.bottom = 0;
            e.pickingMode = PickingMode.Ignore;
            root.Add(e);
            return e;
        }

        void OnLanguage()
        {
            Ui.Rtl = L.Rtl;
// 고급 텍스트 엔진이 꺼진 상태에서 RTL 을 주면 글자열을 통째로 뒤집어 숫자까지 거꾸로 나온다(실측). 엔진이 켜져 있을 때만 준다.
            root.languageDirection = L.Rtl && UiRoot.AdvancedText ? LanguageDirection.RTL : LanguageDirection.LTR;
            root.style.unityFontDefinition = new StyleFontDefinition(FontLibrary.Body(L.Code));
            if (rebuild != null) rebuild();
        }

        string T(string key) { return L.T(key); }
        string Money(long v) { return L.Number(v); }

        /// <summary>화면 가장자리 안전 영역만큼 안쪽으로 들인 상자.</summary>
        VisualElement Safe(VisualElement layer)
        {
            var e = new VisualElement();
            e.style.position = Position.Absolute;
            e.pickingMode = PickingMode.Ignore;
            Rect s = Screen.safeArea;
            float k = root.resolvedStyle.width > 1f ? root.resolvedStyle.width / Mathf.Max(1f, Screen.width) : 1080f / Mathf.Max(1f, Screen.width);
            e.style.left = s.xMin * k + 20f; e.style.right = (Screen.width - s.xMax) * k + 20f;
            e.style.top = (Screen.height - s.yMax) * k + 20f; e.style.bottom = s.yMin * k + 20f;
            layer.Add(e);
            return e;
        }

        public void Clear()
        {
            hud.Clear(); sheet.Clear(); modal.Clear();
            budgetLabel = timerLabel = moneyLabel = null;
            rebuild = null;
        }

        public void CloseSheet() { sheet.Clear(); }
        public bool SheetOpen { get { return sheet.childCount > 0 || modal.childCount > 0; } }

        public void SetHidden(bool hidden)
        {
            Hidden = hidden;
            DisplayStyle d = hidden ? DisplayStyle.None : DisplayStyle.Flex;
            labels.style.display = d; hud.style.display = d; sheet.style.display = d;
        }

        // ── 알림 ────────────────────────────────────────────────────────────────
        public void Toast(string text, Color color)
        {
            toast.Clear();
            var box = new VisualElement();
            box.style.position = Position.Absolute;
            box.style.left = 60; box.style.right = 60; box.style.top = Length.Percent(24);
            box.style.paddingLeft = 28; box.style.paddingRight = 28; box.style.paddingTop = 20; box.style.paddingBottom = 20;
            box.pickingMode = PickingMode.Ignore;
            Ui.Plate(box, Ui.Alpha(Ui.Navy, 0.95f), color, 14f, 2.5f);
            toastLabel = Ui.Text(text, 38, Ui.White);
            toastLabel.style.unityTextAlign = TextAnchor.MiddleCenter;
            box.Add(toastLabel);
            toast.Add(box);
            toastUntil = Time.unscaledTime + 2.6f;
        }

        public void Tick()
        {
            if (toast.childCount > 0 && Time.unscaledTime > toastUntil) toast.Clear();
        }

        // ── 스튜디오 로고 · 타이틀 ──────────────────────────────────────────────
        public void ShowLogo()
        {
            Clear();
            var cover = new VisualElement();
            cover.style.position = Position.Absolute; cover.style.left = 0; cover.style.right = 0; cover.style.top = 0; cover.style.bottom = 0;
            cover.style.backgroundColor = Ui.Navy;
            cover.style.alignItems = Align.Center; cover.style.justifyContent = Justify.Center;
            cover.Add(Ui.Icon("bolt", 150, Ui.Cyan));
            Label name = Ui.Text("EUMSOFT", 96, Ui.White, true);
            name.style.letterSpacing = 18; name.style.marginTop = 24;
            cover.Add(name);
            Label sub = Ui.Text("GAMES", 40, Ui.Dim, true);
            sub.style.letterSpacing = 26;
            cover.Add(sub);
            modal.Add(cover);
        }

        VisualElement LogoBlock(float scale)
        {
            VisualElement col = Ui.Col();
            col.style.alignItems = Align.Center;
            Label a = Ui.Text("BLACKOUT", 168 * scale, Ui.White, true);
            a.style.letterSpacing = 6 * scale; a.style.unityTextAlign = TextAnchor.MiddleCenter; a.style.whiteSpace = WhiteSpace.NoWrap;
            VisualElement bar = Ui.Row();
            var lineL = new VisualElement(); lineL.style.width = 120 * scale; lineL.style.height = 4; lineL.style.backgroundColor = Ui.Cyan;
            var lineR = new VisualElement(); lineR.style.width = 120 * scale; lineR.style.height = 4; lineR.style.backgroundColor = Ui.Cyan;
            Label b = Ui.Text("POWER EMPIRE", 62 * scale, Ui.Cyan, true);
            b.style.letterSpacing = 14 * scale; b.style.marginLeft = 20; b.style.marginRight = 20;
            bar.Add(lineL); bar.Add(b); bar.Add(lineR);
            col.Add(a); col.Add(bar);
            return col;
        }

        public void ShowTitle()
        {
            Clear();
            rebuild = ShowTitle;
            VisualElement safe = Safe(hud);
            // 위아래를 어둡게 눌러 로고와 버튼이 도시 위에서 읽히게 한다
            var shadeTop = new VisualElement();
            shadeTop.style.position = Position.Absolute; shadeTop.style.left = -40; shadeTop.style.right = -40; shadeTop.style.top = -80; shadeTop.style.height = 720;
            shadeTop.style.backgroundColor = Ui.Alpha(Ui.Navy, 0.55f); shadeTop.pickingMode = PickingMode.Ignore;
            safe.Add(shadeTop);
            VisualElement top = Ui.Col();
            top.style.position = Position.Absolute; top.style.left = 0; top.style.right = 0; top.style.top = 150; top.style.alignItems = Align.Center;
            top.Add(LogoBlock(1f));
            Label tag = Ui.Text(T("app.subtitle"), 44, Ui.White);
            tag.style.marginTop = 34; tag.style.unityTextAlign = TextAnchor.MiddleCenter;
            top.Add(tag);
            safe.Add(top);

            VisualElement menu = Ui.Col();
            menu.style.position = Position.Absolute; menu.style.left = 120; menu.style.right = 120; menu.style.bottom = 130;
            bool has = app.Data.HasSave && app.Data.State.Progress.Stages.Count > 0;
            if (has) { menu.Add(Ui.Btn(T("title.continue"), "test", app.ContinueGame, Ui.Cyan, 124, true, 620)); menu.Add(Ui.Gap(22)); }
            menu.Add(Ui.Btn(T("title.new"), "bolt", () => { if (has) Confirm(T("settings.delete_confirm"), app.NewGame); else app.NewGame(); }, has ? Ui.White : Ui.Cyan, 124, !has, 620));
            menu.Add(Ui.Gap(22));
            VisualElement row = Ui.Row();
            Button lang = Ui.Btn(app.Data.Loc.Current != null ? app.Data.Loc.Current.NativeName : "Language", "globe", () => ShowLanguageSelect(false), Ui.Dim, 104, false, 300);
            Button set = Ui.Btn(T("settings.title"), "gear", ShowSettings, Ui.Dim, 104, false, 300);
            lang.style.flexGrow = 1; set.style.flexGrow = 1; lang.style.flexBasis = 0; set.style.flexBasis = 0;
            row.Add(lang); row.Add(Ui.Gap(22)); row.Add(set);
            menu.Add(row);
            safe.Add(menu);
            Label ver = Ui.Text(L.T("settings.version", BuildInfo.Version), 26, Ui.Dim);
            ver.style.position = Position.Absolute; ver.style.bottom = 40; ver.style.left = 0; ver.style.right = 0; ver.style.unityTextAlign = TextAnchor.MiddleCenter;
            safe.Add(ver);
        }

        // ── 언어 선택 ───────────────────────────────────────────────────────────
        public void ShowLanguageSelect(bool first)
        {
            modal.Clear();
            var cover = new VisualElement();
            cover.style.position = Position.Absolute; cover.style.left = 0; cover.style.right = 0; cover.style.top = 0; cover.style.bottom = 0;
            cover.style.backgroundColor = Ui.Alpha(Ui.Navy, first ? 1f : 0.93f);
            modal.Add(cover);
            VisualElement safe = Safe(cover);
            safe.style.left = 50; safe.style.right = 50;
            VisualElement head = Ui.Row();
            head.style.marginTop = 40; head.style.marginBottom = 10;
            head.Add(Ui.Icon("globe", 64, Ui.Cyan)); head.Add(Ui.Gap(20));
            head.Add(Ui.Text(T("lang.title"), 60, Ui.White));
            head.Add(Ui.Grow());
            if (!first) head.Add(Ui.Btn("", "close", () => { modal.Clear(); if (rebuild != null) rebuild(); }, Ui.Dim, 92));
            safe.Add(head);
            safe.Add(Ui.Text(T("lang.hint"), 30, Ui.Dim));
            var scroll = new ScrollView(ScrollViewMode.Vertical);
            scroll.style.flexGrow = 1; scroll.style.marginTop = 26;
            VisualElement grid = new VisualElement();
            grid.style.flexDirection = Ui.Rtl ? FlexDirection.RowReverse : FlexDirection.Row; grid.style.flexWrap = Wrap.Wrap; grid.style.justifyContent = Justify.SpaceBetween;
            foreach (string code in Localizer.Supported)
            {
                LanguagePack pack;
                if (!app.Data.Packs.TryGetValue(code, out pack)) continue;
                string c = code;
                bool current = L.Code == code;
                Button b = Ui.Btn(pack.NativeName, current ? "check" : null, () =>
                {
                    app.Data.SetLanguage(c, true);
                    app.Data.Save();
                    if (first) { modal.Clear(); app.AfterLanguageChosen(); }
                    else ShowLanguageSelect(false);
                }, current ? Ui.Cyan : Ui.Dim, 112, current, 380);
                b.style.width = Length.Percent(48.5f); b.style.marginBottom = 18;
                grid.Add(b);
            }
            scroll.Add(grid);
            safe.Add(scroll);
        }

        // ── 메인 화면(도시) ─────────────────────────────────────────────────────
        VisualElement TopBar(VisualElement safe, bool showPower)
        {
            VisualElement bar = Ui.Row();
            bar.style.position = Position.Absolute; bar.style.left = 0; bar.style.right = 0; bar.style.top = 0;
            Company co = app.Data.State.Company;
            VisualElement logo = Ui.Row();
            logo.style.paddingLeft = 14; logo.style.paddingRight = 16; logo.style.height = 84;
            Ui.Plate(logo, Ui.Alpha(Ui.Navy, 0.9f), Ui.Cyan, 12f, 2f);
            logo.Add(Ui.Icon("bolt", 46, Ui.Cyan));
            Label lv = Ui.Text(L.T("hud.level", co.Level), 34, Ui.White, true);
            lv.style.marginLeft = 8; lv.style.whiteSpace = WhiteSpace.NoWrap;
            logo.Add(lv);
            bar.Add(logo); bar.Add(Ui.Gap(12));
            VisualElement money = Ui.Chip("coin", Money(co.Money), Ui.Amber, 38);
            moneyLabel = money.Q<Label>("value");
            bar.Add(money); bar.Add(Ui.Gap(12));
            bar.Add(Ui.Chip("gem", Money(co.Gems), Ui.Cyan, 38));
            bar.Add(Ui.Grow());
            bar.Add(Ui.Btn("", "gear", ShowSettings, Ui.Dim, 84));
            safe.Add(bar);
            if (showPower)
            {
                VisualElement row = Ui.Row();
                row.style.position = Position.Absolute; row.style.left = 0; row.style.top = 102;
                double gen = 0, use = 0;
                foreach (LevelDef level in app.Data.Levels)
                {
                    bool cleared = app.Data.State.Progress.Cleared(level.Id);
                    foreach (GridNode n in level.Nodes)
                    {
                        if (n.Kind == NodeKind.Source) gen += n.Capacity;
                        if (n.Kind == NodeKind.Load && cleared) use += n.Demand;
                    }
                }
                row.Add(Ui.Chip("bolt", T("hud.generation") + " " + Ui.Ltr(L.Number((long)gen) + " kW"), Ui.Cyan, 28)); row.Add(Ui.Gap(10));
                row.Add(Ui.Chip("home", T("hud.demand") + " " + Ui.Ltr(L.Number((long)use) + " kW"), Ui.Green, 28));
                safe.Add(row);
            }
            return bar;
        }

        public void ShowCityHud()
        {
            Clear();
            rebuild = ShowCityHud;
            VisualElement safe = Safe(hud);
            TopBar(safe, true);
            GameProgress progress = app.Data.State.Progress;
            int cleared = 0;
            foreach (LevelDef l in app.Data.Levels) if (progress.Cleared(l.Id)) cleared++;
            LevelDef next = app.Data.NextLevel();

            // 왼쪽: 현재 임무와 복구 진행률
            VisualElement card = Ui.Panel(Ui.Amber, 22);
            card.style.position = Position.Absolute; card.style.left = 0; card.style.top = 190; card.style.width = 520;
            card.Add(Ui.Text(T("mission.title"), 28, Ui.Amber));
            Label title = Ui.Text(next != null ? next.Index + ". " + T("stage." + next.Id + ".title") : T("mission.all_done"), 38, Ui.White);
            title.style.marginTop = 6;
            card.Add(title);
            VisualElement prog = Ui.Row();
            prog.style.marginTop = 12;
            prog.Add(Ui.Text(T("mission.progress"), 26, Ui.Dim)); prog.Add(Ui.Grow());
            prog.Add(Ui.Text(L.Percent(app.Data.Levels.Count > 0 ? cleared / (double)app.Data.Levels.Count : 0), 30, Ui.Cyan, true));
            card.Add(prog);
            var track = new VisualElement();
            track.style.height = 10; track.style.marginTop = 8; track.style.backgroundColor = Ui.Line;
            var fill = new VisualElement();
            fill.style.height = 10; fill.style.width = Length.Percent(app.Data.Levels.Count > 0 ? 100f * cleared / app.Data.Levels.Count : 0f); fill.style.backgroundColor = Ui.Cyan;
            track.Add(fill); card.Add(track);
            safe.Add(card);

            // 오른쪽: 카메라·시간·사진
            VisualElement tools = Ui.Col();
            tools.style.position = Position.Absolute; tools.style.right = 0; tools.style.top = 190;
            tools.Add(Ui.Btn("", "city", app.OverviewCamera, Ui.Dim, 92)); tools.Add(Ui.Gap(14));
            tools.Add(Ui.Btn("", "moon", app.CycleTime, Ui.Dim, 92)); tools.Add(Ui.Gap(14));
            tools.Add(Ui.Btn("", "camera", app.PhotoMode, Ui.Dim, 92)); tools.Add(Ui.Gap(14));
            if (progress.CanClaimDaily(GameData.Today)) tools.Add(Ui.Btn("", "gift", ShowDaily, Ui.Amber, 92));
            safe.Add(tools);

            // 아래: 주 메뉴
            VisualElement bottom = Ui.Row();
            bottom.style.position = Position.Absolute; bottom.style.left = 0; bottom.style.right = 0; bottom.style.bottom = 0;
            Button company = Ui.Btn(T("tab.company"), "company", ShowCompany, Ui.Dim, 124, false, 220);
            company.style.width = 330;
            Button restore = Ui.Btn(next != null ? T("tab.restore") : T("stage.select"), "restore", ShowStageSelect, Ui.Cyan, 124, true, 420);
            restore.style.flexGrow = 1;
            bottom.Add(company); bottom.Add(Ui.Gap(18)); bottom.Add(restore);
            safe.Add(bottom);
        }

        // ── 스테이지 선택 ───────────────────────────────────────────────────────
        VisualElement Sheet(string title, string icon, float heightPercent = 62f)
        {
            sheet.Clear();
            var dim = new VisualElement();
            dim.style.position = Position.Absolute; dim.style.left = 0; dim.style.right = 0; dim.style.top = 0; dim.style.bottom = 0;
            dim.style.backgroundColor = Ui.Alpha(Ui.Navy, 0.35f);
            dim.RegisterCallback<PointerDownEvent>(e => { if (e.target == dim) sheet.Clear(); });
            sheet.Add(dim);
            VisualElement panel = Ui.Panel(Ui.Cyan, 30);
            panel.style.position = Position.Absolute; panel.style.left = 16; panel.style.right = 16; panel.style.bottom = 16; panel.style.height = Length.Percent(heightPercent);
            VisualElement head = Ui.Row();
            head.Add(Ui.Icon(icon, 54, Ui.Cyan)); head.Add(Ui.Gap(16));
            head.Add(Ui.Text(title, 50, Ui.White)); head.Add(Ui.Grow());
            head.Add(Ui.Btn("", "close", () => sheet.Clear(), Ui.Dim, 84));
            panel.Add(head);
            var scroll = new ScrollView(ScrollViewMode.Vertical);
            scroll.style.flexGrow = 1; scroll.style.marginTop = 18;
            panel.Add(scroll);
            dim.Add(panel);
            return scroll;
        }

        VisualElement Stars(int count, float size)
        {
            VisualElement row = Ui.Row();
            for (int i = 0; i < 3; i++) { row.Add(Ui.Icon(i < count ? "star" : "star0", size, i < count ? Ui.Amber : Ui.Line)); row.Add(Ui.Gap(4)); }
            return row;
        }

        public void ShowStageSelect()
        {
            VisualElement list = Sheet(T("stage.select"), "restore", 70f);
            foreach (LevelDef level in app.Data.Levels)
            {
                LevelDef lv = level;
                bool unlocked = app.Data.Unlocked(level);
                int stars = app.Data.State.Progress.Stars(level.Id);
                var item = new Button();
                item.AddToClassList("bo-btn");
                item.text = "";
                item.style.flexDirection = Ui.Rtl ? FlexDirection.RowReverse : FlexDirection.Row; item.style.alignItems = Align.Center;
                item.style.paddingLeft = 22; item.style.paddingRight = 22; item.style.paddingTop = 18; item.style.paddingBottom = 18; item.style.marginBottom = 14;
                item.style.marginLeft = 0; item.style.marginRight = 0; item.style.marginTop = 0;
                item.style.backgroundColor = Color.clear;
                item.style.borderLeftWidth = 0; item.style.borderRightWidth = 0; item.style.borderTopWidth = 0; item.style.borderBottomWidth = 0;
                Ui.Plate(item, Ui.Alpha(Ui.Navy, 0.9f), unlocked ? (stars > 0 ? Ui.Green : Ui.Cyan) : Ui.Line, 14f, 2f);
                Label num = Ui.Text(level.Index.ToString("00"), 64, unlocked ? Ui.Cyan : Ui.Line, true);
                num.style.width = 96;
                item.Add(num);
                VisualElement col = Ui.Col();
                col.style.flexGrow = 1; col.style.flexShrink = 1; col.style.flexBasis = 0;
                col.Add(Ui.Text(T("stage." + level.Id + ".title"), 40, unlocked ? Ui.White : Ui.Dim));
                Label brief = Ui.Text(unlocked ? T("stage." + level.Id + ".brief") : T("stage.locked"), 27, Ui.Dim);
                brief.style.marginTop = 4;
                col.Add(brief);
                item.Add(col);
                item.Add(Ui.Gap(12));
                if (unlocked) item.Add(Stars(stars, 40)); else item.Add(Ui.Icon("lock", 44, Ui.Line));
                item.clicked += () =>
                {
                    if (Ui.ClickSound != null) Ui.ClickSound();
                    if (!app.Data.Unlocked(lv)) { Toast(T("stage.locked"), Ui.Amber); return; }
                    sheet.Clear();
                    app.StartStage(lv);
                };
                list.Add(item);
            }
        }

        // ── 퍼즐 화면 ───────────────────────────────────────────────────────────
        string GoalText(StarGoal g)
        {
            switch (g.Type)
            {
                case "budget": return L.T("goal.budget", Money((long)g.Max));
                case "wire": return L.T("goal.wire", L.Number((long)g.Max));
                case "optional": return T("goal.optional");
                case "maxUtil": return L.T("goal.maxUtil", L.Percent(g.Max));
                case "time": return L.T("goal.time", L.Number((long)g.Max));
                case "noRepair": return T("goal.noRepair");
                default: return g.Type;
            }
        }

        public void ShowPuzzleHud(PuzzleController pc, string hintKey)
        {
            Clear();
            rebuild = () => ShowPuzzleHud(pc, hintKey);
            VisualElement safe = Safe(hud);
            LevelDef level = pc.Level;

            // 위: 나가기, 제목, 예산
            VisualElement top = Ui.Row();
            top.style.position = Position.Absolute; top.style.left = 0; top.style.right = 0; top.style.top = 0;
            top.Add(Ui.Btn("", "back", () => Confirm(T("puzzle.exit"), app.ExitStage), Ui.Dim, 88));
            top.Add(Ui.Gap(12));
            VisualElement titleBox = Ui.Col();
            titleBox.style.flexGrow = 1; titleBox.style.flexShrink = 1; titleBox.style.flexBasis = 0;
            titleBox.style.paddingLeft = 18; titleBox.style.paddingRight = 18; titleBox.style.paddingTop = 8; titleBox.style.paddingBottom = 8;
            Ui.Plate(titleBox, Ui.Alpha(Ui.Navy, 0.9f), Ui.Line, 12f, 1.5f, Ui.Cyan);
            titleBox.Add(Ui.Fit(Ui.Text(level.Index + ". " + T("stage." + level.Id + ".title"), 36, Ui.White), 520, 36));
            VisualElement budgetRow = Ui.Row();
            budgetRow.Add(Ui.Icon("coin", 30, Ui.Amber)); budgetRow.Add(Ui.Gap(6));
            budgetLabel = Ui.Text("", 30, Ui.White);
            budgetLabel.style.whiteSpace = WhiteSpace.NoWrap;
            budgetRow.Add(budgetLabel);
            if (level.TimeLimit > 0)
            {
                budgetRow.Add(Ui.Gap(20)); budgetRow.Add(Ui.Icon("clock", 30, Ui.Cyan)); budgetRow.Add(Ui.Gap(6));
                timerLabel = Ui.Text("", 30, Ui.White);
                budgetRow.Add(timerLabel);
            }
            titleBox.Add(budgetRow);
            top.Add(titleBox);
            top.Add(Ui.Gap(12));
            top.Add(Ui.Btn("", "gear", ShowSettings, Ui.Dim, 88));
            safe.Add(top);

            // 왼쪽: 목표(별 조건)
            VisualElement goals = Ui.Panel(Ui.Amber, 18);
            goals.style.position = Position.Absolute; goals.style.left = 0; goals.style.top = 118; goals.style.maxWidth = 560;
            StageOutcome o = pc.LastOutcome;
            bool tested = pc.View.Report != null && o != null;
            goals.Add(GoalRow(T("goal.required"), tested && o.Success, tested));
            if (level.Saving != null) goals.Add(GoalRow(GoalText(level.Saving), tested && o.Success && o.SavingMet, tested));
            for (int i = 0; i < level.Bonus.Count; i++) goals.Add(GoalRow(GoalText(level.Bonus[i]), tested && o.Success && o.BonusMet[i], tested));
            safe.Add(goals);

            // 힌트 또는 테스트 결과 안내
            string message = null;
            Color messageColor = Ui.Cyan;
            if (tested) { message = o.Success ? T("puzzle.ok") : FailureText(pc); messageColor = o.Success ? Ui.Green : Ui.Red; }
            else if (hintKey != null) message = T(hintKey);
            if (message != null)
            {
                VisualElement box = Ui.Row();
                box.style.position = Position.Absolute; box.style.left = 0; box.style.right = 0; box.style.bottom = 290;
                box.style.paddingLeft = 22; box.style.paddingRight = 22; box.style.paddingTop = 16; box.style.paddingBottom = 16;
                Ui.Plate(box, Ui.Alpha(Ui.Navy, 0.93f), messageColor, 12f, 2f);
                box.Add(Ui.Icon(tested ? (o.Success ? "check" : "warning") : "hint", 44, messageColor)); box.Add(Ui.Gap(14));
                Label msg = Ui.Text(message, 32, Ui.White);
                msg.style.flexGrow = 1; msg.style.flexShrink = 1; msg.style.flexBasis = 0;
                box.Add(msg);
                safe.Add(box);
            }

            // 아래: 전선 선택, 되돌리기, 힌트, 테스트·전력 투입
            VisualElement bottom = Ui.Col();
            bottom.style.position = Position.Absolute; bottom.style.left = 0; bottom.style.right = 0; bottom.style.bottom = 0;
            if (level.AllowedWires.Count > 1)
            {
                VisualElement wires = Ui.Row();
                wires.style.marginBottom = 14;
                foreach (string w in level.AllowedWires)
                {
                    string wire = w;
                    bool on = pc.Wire == w;
                    WireType type = app.Data.Catalog.Wires[w];
                    Button b = Ui.Btn(T("wire." + w), type.Level == VoltageLevel.MV ? "mv" : "wire", () => { pc.Wire = wire; ShowPuzzleHud(pc, hintKey); }, on ? Ui.Cyan : Ui.Dim, 92, on, 210);
                    b.style.flexGrow = 1; b.style.flexBasis = 0;
                    wires.Add(b); wires.Add(Ui.Gap(10));
                }
                bottom.Add(wires);
            }
            VisualElement actions = Ui.Row();
            actions.Add(Ui.Btn("", "undo", pc.Undo, Ui.Dim, 124));
            actions.Add(Ui.Gap(12));
            actions.Add(Ui.Btn("", "hint", () => app.NextHint(), Ui.Amber, 124));
            actions.Add(Ui.Gap(12));
            Button main;
            if (tested && o.Success) main = Ui.Btn(T("puzzle.restore"), "bolt", () => app.RestoreStage(false), Ui.Green, 124, true, 520);
            else main = Ui.Btn(T("puzzle.test"), "test", () => pc.Test(), Ui.Cyan, 124, true, 520);
            main.style.flexGrow = 1;
            actions.Add(main);
            bottom.Add(actions);
            safe.Add(bottom);
            UpdatePuzzle(pc);
        }

        VisualElement GoalRow(string text, bool met, bool tested)
        {
            VisualElement row = Ui.Row();
            row.style.marginBottom = 4;
            row.Add(Ui.Icon(met ? "star" : "star0", 32, met ? Ui.Amber : (tested ? Ui.Red : Ui.Dim))); row.Add(Ui.Gap(10));
            Label l = Ui.Text(text, 27, met ? Ui.White : Ui.Dim);
            l.style.flexShrink = 1;
            row.Add(l);
            return row;
        }

        string FailureText(PuzzleController pc)
        {
            GridReport r = pc.View.Report;
            int disconnected = 0, fault = 0, shortage = 0, overload = 0;
            foreach (GridNode n in pc.Session.Nodes)
            {
                if (n.Kind != NodeKind.Load || !n.Required) continue;
                switch (r.StatusOf(n.Id))
                {
                    case LoadStatus.Disconnected: disconnected++; break;
                    case LoadStatus.Fault: fault++; break;
                    case LoadStatus.Shortage: shortage++; break;
                    case LoadStatus.Overload: overload++; break;
                }
            }
            var parts = new List<string>();
            if (fault > 0) parts.Add(T("status.fault") + " " + fault);
            if (overload > 0) parts.Add(T("status.overload") + " " + overload);
            if (shortage > 0) parts.Add(T("status.shortage") + " " + shortage);
            if (disconnected > 0) parts.Add(T("status.disconnected") + " " + disconnected);
            return T("puzzle.fail") + "  ·  " + string.Join("  ·  ", parts.ToArray());
        }

        public void UpdatePuzzle(PuzzleController pc)
        {
            if (budgetLabel != null)
            {
                budgetLabel.text = Ui.Ltr(Money(pc.Session.Spent) + " / " + Money(pc.Level.Budget));
                budgetLabel.style.color = pc.Session.Remaining < pc.Level.Budget * 0.1f ? Ui.Red : Ui.White;
            }
            if (timerLabel != null)
            {
                double left = Math.Max(0, pc.Level.TimeLimit - pc.Seconds);
                timerLabel.text = ((int)left / 60) + ":" + ((int)left % 60).ToString("00");
                timerLabel.style.color = left < 20 ? Ui.Red : Ui.White;
            }
        }

        public void ShowSlotMenu(PuzzleController pc, string slotId)
        {
            GridNode slot = pc.Session.Node(slotId);
            if (slot == null) return;
            VisualElement list = Sheet(T("eq.install"), "plus", 46f);
            if (slot.Equip != null)
            {
                list.Add(Ui.Btn(T("eq." + slot.Equip) + " · " + T("eq.remove"), "trash", () => { sheet.Clear(); pc.Unequip(slotId); }, Ui.Red, 112, false, 760));
                return;
            }
            IList<string> options = pc.Level.AllowedEquips.Count > 0 ? (IList<string>)pc.Level.AllowedEquips : new List<string> { "pole", "tx50", "tx100" };
            foreach (string id in options)
            {
                string equip = id;
                EquipType type = app.Data.Catalog.Equips[id];
                string icon = type.Kind == NodeKind.Pole ? "pole" : type.Kind == NodeKind.Source ? "generator" : "transformer";
                string cap = type.Capacity > 0 ? "  " + Ui.Ltr(type.Capacity.ToString("0") + " kW") : "";
                Button b = Ui.Btn(T("eq." + id) + cap + "  ·  " + Money(type.Cost), icon, () => { sheet.Clear(); pc.Equip(slotId, equip); }, Ui.Cyan, 112, false, 780);
                b.style.marginBottom = 14;
                list.Add(b);
            }
        }

        public void ShowLineMenu(PuzzleController pc, string lineId)
        {
            GridLine line = pc.Session.Line(lineId);
            if (line == null) return;
            var actions = new List<Button>();
            if (line.State == LineState.Fault)
                actions.Add(Ui.Btn(L.T("line.repair", Money(app.Data.Catalog.RepairCost(line.Length))), "wrench", () => { sheet.Clear(); pc.Repair(lineId); }, Ui.Amber, 112, false, 760));
            if (line.Switch != SwitchState.None)
                actions.Add(Ui.Btn(T(line.Switch == SwitchState.Closed ? "line.open" : "line.close"), "switch", () => { sheet.Clear(); pc.ToggleSwitch(lineId); }, Ui.Cyan, 112, false, 760));
            if (!line.Fixed)
                actions.Add(Ui.Btn(T("line.remove"), "trash", () => { sheet.Clear(); pc.RemoveLine(lineId); }, Ui.Red, 112, false, 760));
            if (actions.Count == 0) return;
            VisualElement list = Sheet(T("wire." + line.Wire), "wire", 40f);
            foreach (Button b in actions) { b.style.marginBottom = 14; list.Add(b); }
        }

        // ── 결과 ────────────────────────────────────────────────────────────────
        public void ShowResult(PuzzleController pc, StageOutcome outcome, StageReward reward, bool hasNext)
        {
            Clear();
            rebuild = null;
            VisualElement safe = Safe(hud);
            VisualElement panel = Ui.Panel(outcome.Success ? Ui.Green : Ui.Red, 34);
            panel.style.position = Position.Absolute; panel.style.left = 20; panel.style.right = 20; panel.style.bottom = 40;
            panel.style.alignItems = Align.Center;
            Label head = Ui.Text(T(outcome.Success ? "result.success" : "result.fail"), 76, outcome.Success ? Ui.Green : Ui.Red);
            head.style.unityTextAlign = TextAnchor.MiddleCenter; head.style.unityFontStyleAndWeight = FontStyle.Bold;
            panel.Add(head);
            if (outcome.Success)
            {
                VisualElement stars = Stars(outcome.Stars, 110);
                stars.style.marginTop = 14; stars.style.marginBottom = 14;
                panel.Add(stars);
                int powered = pc.View.Report != null ? pc.View.Report.PoweredCount : 0;
                Label count = Ui.Text(L.Plural("result.buildings", powered), 34, Ui.White);
                count.style.unityTextAlign = TextAnchor.MiddleCenter;
                panel.Add(count);
                VisualElement row = Ui.Row();
                row.style.marginTop = 18; row.style.marginBottom = 8;
                row.Add(Ui.Chip("coin", T("result.spent") + " " + Money(outcome.Spent), Ui.Dim, 30)); row.Add(Ui.Gap(12));
                row.Add(Ui.Chip("coin", "+" + Money(reward.Money), Ui.Amber, 30)); row.Add(Ui.Gap(12));
                row.Add(Ui.Chip("star", "XP +" + reward.Xp, Ui.Cyan, 30));
                panel.Add(row);
                if (reward.FirstClear) panel.Add(Ui.Text(T("result.first"), 30, Ui.Amber));
            }
            else
            {
                Label why = Ui.Text(T(outcome.TimedOut ? "result.timeout" : "puzzle.fail"), 36, Ui.White);
                why.style.marginTop = 16; why.style.unityTextAlign = TextAnchor.MiddleCenter;
                panel.Add(why);
            }
            VisualElement buttons = Ui.Row();
            buttons.style.marginTop = 28; buttons.style.alignSelf = Align.Stretch;
            Button city = Ui.Btn(T("result.city"), "city", app.BackToCity, Ui.Dim, 120, false, 300);
            city.style.flexGrow = 1; city.style.flexBasis = 0;
            buttons.Add(city); buttons.Add(Ui.Gap(16));
            Button second = !outcome.Success ? Ui.Btn(T("result.retry"), "retry", app.RetryStage, Ui.Cyan, 120, true, 340)
                : hasNext ? Ui.Btn(T("result.next"), "next", app.NextStage, Ui.Cyan, 120, true, 340)
                : Ui.Btn(T("result.retry"), "retry", app.RetryStage, Ui.Cyan, 120, false, 340);
            second.style.flexGrow = 1; second.style.flexBasis = 0;
            buttons.Add(second);
            panel.Add(buttons);
            safe.Add(panel);
        }

        public void ShowSkip(Action onSkip)
        {
            Clear();
            VisualElement safe = Safe(hud);
            Button skip = Ui.Btn(T("puzzle.skip"), "next", onSkip, Ui.Dim, 92, false, 260);
            skip.style.position = Position.Absolute; skip.style.right = 0; skip.style.bottom = 0;
            safe.Add(skip);
        }

        // ── 설정 · 회사 · 출석 ──────────────────────────────────────────────────
        VisualElement SettingRow(string icon, string label, VisualElement control)
        {
            VisualElement row = Ui.Row();
            row.style.marginBottom = 16; row.style.minHeight = 96;
            row.Add(Ui.Icon(icon, 44, Ui.Cyan)); row.Add(Ui.Gap(16));
            Label l = Ui.Text(label, 34, Ui.White);
            l.style.flexGrow = 1; l.style.flexShrink = 1; l.style.flexBasis = 0;
            row.Add(l);
            row.Add(control);
            return row;
        }

        Button Toggle(bool on, Action<bool> set)
        {
            Button b = Ui.Btn(T(on ? "common.on" : "common.off"), null, () => { set(!on); app.ApplySettings(); ShowSettings(); }, on ? Ui.Green : Ui.Dim, 84, on, 150);
            b.style.width = 200;
            return b;
        }

        VisualElement Stepper(double value, Action<double> set)
        {
            VisualElement row = Ui.Row();
            row.Add(Ui.Btn("−", null, () => { set(Math.Max(0, Math.Round(value - 0.2, 1))); app.ApplySettings(); ShowSettings(); }, Ui.Dim, 84));
            Label v = Ui.Text(L.Percent(value), 32, Ui.White);
            v.style.width = 130; v.style.unityTextAlign = TextAnchor.MiddleCenter;
            row.Add(v);
            row.Add(Ui.Btn("+", null, () => { set(Math.Min(1, Math.Round(value + 0.2, 1))); app.ApplySettings(); ShowSettings(); }, Ui.Dim, 84));
            return row;
        }

        public void ShowSettings()
        {
            VisualElement list = Sheet(T("settings.title"), "gear", 78f);
            SaveSystem.Settings s = app.Data.State.Settings;
            Button lang = Ui.Btn(L.Current != null ? L.Current.NativeName : "-", null, () => { sheet.Clear(); ShowLanguageSelect(false); }, Ui.Cyan, 84, false, 260);
            lang.style.width = 320;
            list.Add(SettingRow("globe", T("settings.language"), lang));
            list.Add(SettingRow("sound", T("settings.sfx"), Stepper(s.Sfx, v => s.Sfx = v)));
            list.Add(SettingRow("sound", T("settings.ambient"), Stepper(s.Ambient, v => s.Ambient = v)));
            list.Add(SettingRow("vibrate", T("settings.haptics"), Toggle(s.Haptics, v => s.Haptics = v)));
            string[] gfx = { "auto", "low", "medium", "high", "ultra" };
            Button g = Ui.Btn(T("gfx." + s.Graphics), null, () => { s.Graphics = gfx[(Array.IndexOf(gfx, s.Graphics) + 1) % gfx.Length]; app.ApplySettings(); ShowSettings(); }, Ui.Cyan, 84, false, 260);
            g.style.width = 320;
            list.Add(SettingRow("chart", T("settings.graphics"), g));
            list.Add(SettingRow("info", T("settings.reduce_motion"), Toggle(s.ReduceMotion, v => s.ReduceMotion = v)));
            list.Add(SettingRow("camera", T("settings.rotate90"), Toggle(s.Rotate90, v => s.Rotate90 = v)));
            Button del = Ui.Btn(T("settings.delete"), "trash", () => Confirm(T("settings.delete_confirm"), app.DeleteSaveAndRestart), Ui.Red, 84, false, 300);
            list.Add(SettingRow("save", T("settings.save"), del));
            list.Add(SettingRow("info", T("settings.privacy"), Ui.Btn("", "next", () => ShowText(T("settings.privacy"), T("privacy.body")), Ui.Dim, 84)));
            list.Add(SettingRow("info", T("settings.support"), Ui.Btn("", "next", () => ShowText(T("settings.support"), L.T("support.body", BuildInfo.SupportEmail)), Ui.Dim, 84)));
            Label ver = Ui.Text(BuildInfo.Title + "  ·  " + L.T("settings.version", BuildInfo.Version), 26, Ui.Dim);
            ver.style.marginTop = 10;
            list.Add(ver);
        }

        void ShowText(string title, string body)
        {
            VisualElement list = Sheet(title, "info", 60f);
            list.Add(Ui.Text(body, 32, Ui.White));
        }

        public void ShowCompany()
        {
            VisualElement list = Sheet(T("company.title"), "company", 72f);
            Company co = app.Data.State.Company;
            GameProgress progress = app.Data.State.Progress;
            Label tier = Ui.Text(T("company.tier" + co.Tier), 44, Ui.Cyan);
            list.Add(tier);
            VisualElement row = Ui.Row();
            row.style.marginTop = 14; row.style.flexWrap = Wrap.Wrap;
            row.Add(Ui.Chip("bolt", L.T("hud.level", co.Level), Ui.Cyan, 32)); row.Add(Ui.Gap(10));
            row.Add(Ui.Chip("coin", Money(co.Money), Ui.Amber, 32)); row.Add(Ui.Gap(10));
            row.Add(Ui.Chip("star", Ui.Ltr(progress.TotalStars() + " / " + app.Data.Levels.Count * 3), Ui.Amber, 32));
            list.Add(row);
            Label income = Ui.Text(T("company.income") + "  " + Money(progress.IncomePerHour(app.Data.Levels)), 34, Ui.White);
            income.style.marginTop = 22;
            list.Add(income);
            Label ledger = Ui.Text(T("company.ledger"), 30, Ui.Dim);
            ledger.style.marginTop = 24; ledger.style.marginBottom = 8;
            list.Add(ledger);
            if (co.Ledger.Count == 0) list.Add(Ui.Text(T("company.empty"), 30, Ui.Dim));
            for (int i = co.Ledger.Count - 1; i >= 0 && i >= co.Ledger.Count - 12; i--)
            {
                LedgerEntry e = co.Ledger[i];
                VisualElement item = Ui.Row();
                item.style.marginBottom = 6;
                Label reason = Ui.Text(T(e.Reason), 30, Ui.White);
                reason.style.flexGrow = 1;
                item.Add(reason);
                item.Add(Ui.Text((e.Amount >= 0 ? "+" : "−") + Money(Math.Abs(e.Amount)), 30, e.Amount >= 0 ? Ui.Green : Ui.Red));
                list.Add(item);
            }
        }

        public void ShowDaily()
        {
            VisualElement list = Sheet(T("daily.title"), "gift", 50f);
            GameProgress progress = app.Data.State.Progress;
            VisualElement grid = new VisualElement();
            grid.style.flexDirection = Ui.Rtl ? FlexDirection.RowReverse : FlexDirection.Row; grid.style.flexWrap = Wrap.Wrap;
            for (int i = 0; i < GameProgress.DailyMoney.Length; i++)
            {
                bool done = i < progress.DailyDay, today = i == progress.DailyDay;
                VisualElement cell = Ui.Col();
                cell.style.width = Length.Percent(23.5f); cell.style.marginRight = Length.Percent(1.5f); cell.style.marginBottom = 14;
                cell.style.paddingTop = 14; cell.style.paddingBottom = 14; cell.style.alignItems = Align.Center;
                Ui.Plate(cell, Ui.Alpha(Ui.Navy, 0.9f), today ? Ui.Amber : (done ? Ui.Green : Ui.Line), 12f, today ? 3f : 1.5f);
                cell.Add(Ui.Text(L.T("daily.day", i + 1), 26, Ui.Dim));
                cell.Add(Ui.Icon(done ? "check" : "coin", 54, done ? Ui.Green : Ui.Amber));
                cell.Add(Ui.Text(Money(GameProgress.DailyMoney[i]), 30, Ui.White));
                grid.Add(cell);
            }
            list.Add(grid);
            bool can = progress.CanClaimDaily(GameData.Today);
            Button claim = Ui.Btn(T("daily.claim"), "gift", () => { app.ClaimDaily(); sheet.Clear(); }, can ? Ui.Amber : Ui.Line, 116, can, 500);
            claim.SetEnabled(can);
            list.Add(claim);
        }

        public void Confirm(string message, Action yes)
        {
            modal.Clear();
            var dim = new VisualElement();
            dim.style.position = Position.Absolute; dim.style.left = 0; dim.style.right = 0; dim.style.top = 0; dim.style.bottom = 0;
            dim.style.backgroundColor = Ui.Alpha(Ui.Navy, 0.7f);
            dim.style.alignItems = Align.Center; dim.style.justifyContent = Justify.Center;
            VisualElement panel = Ui.Panel(Ui.Amber, 34);
            panel.style.width = Length.Percent(86);
            Label msg = Ui.Text(message, 38, Ui.White);
            msg.style.unityTextAlign = TextAnchor.MiddleCenter;
            panel.Add(msg);
            VisualElement row = Ui.Row();
            row.style.marginTop = 30;
            Button no = Ui.Btn(T("common.cancel"), "close", () => modal.Clear(), Ui.Dim, 112, false, 300);
            Button ok = Ui.Btn(T("common.ok"), "check", () => { modal.Clear(); yes(); }, Ui.Cyan, 112, true, 300);
            no.style.flexGrow = 1; no.style.flexBasis = 0; ok.style.flexGrow = 1; ok.style.flexBasis = 0;
            row.Add(no); row.Add(Ui.Gap(16)); row.Add(ok);
            panel.Add(row);
            dim.Add(panel);
            modal.Add(dim);
        }

        public void ShowNotice(string title, string body, string icon, Color color)
        {
            modal.Clear();
            var dim = new VisualElement();
            dim.style.position = Position.Absolute; dim.style.left = 0; dim.style.right = 0; dim.style.top = 0; dim.style.bottom = 0;
            dim.style.backgroundColor = Ui.Alpha(Ui.Navy, 0.7f);
            dim.style.alignItems = Align.Center; dim.style.justifyContent = Justify.Center;
            VisualElement panel = Ui.Panel(color, 34);
            panel.style.width = Length.Percent(86); panel.style.alignItems = Align.Center;
            panel.Add(Ui.Icon(icon, 96, color));
            Label t = Ui.Text(title, 44, Ui.White);
            t.style.marginTop = 12; t.style.unityTextAlign = TextAnchor.MiddleCenter;
            panel.Add(t);
            Label b = Ui.Text(body, 36, color);
            b.style.marginTop = 10; b.style.marginBottom = 24; b.style.unityTextAlign = TextAnchor.MiddleCenter;
            panel.Add(b);
            Button ok = Ui.Btn(T("common.ok"), "check", () => modal.Clear(), Ui.Cyan, 112, true, 400);
            ok.style.alignSelf = Align.Stretch;
            panel.Add(ok);
            dim.Add(panel);
            modal.Add(dim);
        }

        // ── 설비 이름표(3D 위치를 따라다닌다) ───────────────────────────────────
        public void UpdateLabels(List<GridLabel> list, Camera cam)
        {
            var seen = new HashSet<string>();
            if (list != null && root.panel != null)
                foreach (GridLabel g in list)
                {
                    Vector3 vp = cam.WorldToViewportPoint(g.World);
                    if (vp.z <= 0f || vp.x < -0.1f || vp.x > 1.1f || vp.y < -0.1f || vp.y > 1.1f) continue;
                    seen.Add(g.Id);
                    VisualElement chip;
                    string sig = g.Text + "|" + g.Icon + "|" + g.Color;
                    if (!labelPool.TryGetValue(g.Id, out chip) || (string)chip.userData != sig)
                    {
                        if (chip != null) labels.Remove(chip);
                        chip = Ui.Row();
                        chip.style.position = Position.Absolute;
                        chip.style.paddingLeft = 8; chip.style.paddingRight = string.IsNullOrEmpty(g.Text) ? 8 : 12; chip.style.height = 46;
                        chip.style.flexDirection = FlexDirection.Row;
                        Ui.Plate(chip, Ui.Alpha(Ui.Navy, 0.88f), g.Color, 8f, 2f);
                        chip.Add(Ui.Icon(g.Icon, 30, g.Color));
                        if (!string.IsNullOrEmpty(g.Text))
                        {
                            Label t = Ui.Text(g.Text, 26, Ui.White);
                            t.style.marginLeft = 6; t.style.whiteSpace = WhiteSpace.NoWrap;
                            chip.Add(t);
                        }
                        chip.userData = sig;
                        labels.Add(chip);
                        labelPool[g.Id] = chip;
                    }
                    Vector2 p = RuntimePanelUtils.CameraTransformWorldToPanel(root.panel, g.World, cam);
                    float w = chip.resolvedStyle.width;
                    chip.style.left = p.x - (float.IsNaN(w) ? 40f : w * 0.5f);
                    chip.style.top = p.y - 46f;
                }
            var remove = new List<string>();
            foreach (KeyValuePair<string, VisualElement> kv in labelPool) if (!seen.Contains(kv.Key)) remove.Add(kv.Key);
            foreach (string id in remove) { labels.Remove(labelPool[id]); labelPool.Remove(id); }
        }

        public void RefreshMoney()
        {
            if (moneyLabel != null) moneyLabel.text = Money(app.Data.State.Company.Money);
        }
    }
}
