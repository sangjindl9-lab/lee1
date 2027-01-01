using System;
using System.Collections.Generic;
using Blackout.City;
using Blackout.Economy;
using Blackout.Missions;
using Blackout.PowerGrid;
using Blackout.Services;
using UnityEngine;
using UnityEngine.UIElements;

namespace Blackout.UI
{
    /// <summary>경영·전력·임무·상점·세계지도 등 퍼즐 바깥의 화면.</summary>
    public sealed partial class GameUi
    {
        Action reopen;                      // 지금 열린 판을 다시 그리는 함수
        string sheetKey = "";
        readonly List<KeyValuePair<Label, Func<string>>> liveHud = new List<KeyValuePair<Label, Func<string>>>();
        readonly List<KeyValuePair<Label, Func<string>>> liveSheet = new List<KeyValuePair<Label, Func<string>>>();
        VisualElement coach, coachLayer;
        EmpireCatalog Bal { get { return app.Data.Balance; } }
        Empire Emp { get { return app.Data.State.Empire; } }
        Company Co { get { return app.Data.State.Company; } }
        long Now { get { return GameData.Now; } }

        // ── 공통 도우미 ─────────────────────────────────────────────────────────
        /// <summary>남은 시간을 1:05:09 또는 12:34 로 적는다.</summary>
        string Clock(long seconds)
        {
            if (seconds < 0) seconds = 0;
            long h = seconds / 3600, m = seconds / 60 % 60, s = seconds % 60;
            return Ui.Ltr(h > 0 ? h + ":" + m.ToString("00") + ":" + s.ToString("00") : m + ":" + s.ToString("00"));
        }

        /// <summary>판이 열려 있으면 같은 내용으로 다시 그린다(버튼을 눌러 상태가 바뀐 뒤).</summary>
        public void Reopen()
        {
            if (sheet.childCount > 0 && reopen != null) reopen();
            RefreshMoney();
        }

        /// <summary>1초마다 남은 시간·쌓인 수익 같은 숫자만 고쳐 적는다.</summary>
        public void RefreshLive()
        {
            foreach (KeyValuePair<Label, Func<string>> kv in liveHud) if (kv.Key.panel != null) kv.Key.text = kv.Value();
            foreach (KeyValuePair<Label, Func<string>> kv in liveSheet) if (kv.Key.panel != null) kv.Key.text = kv.Value();
            RefreshMoney();
        }

        Label Live(List<KeyValuePair<Label, Func<string>>> list, Label label, Func<string> text)
        {
            label.text = text();
            list.Add(new KeyValuePair<Label, Func<string>>(label, text));
            return label;
        }

        /// <summary>탭이 달린 판을 연다. 같은 판을 다시 그릴 때는 스크롤 위치를 유지한다.</summary>
        VisualElement TabSheet(string key, Action self, string title, string icon, float height, string[] tabs, int active, Action<int> onTab)
        {
            Vector2 offset = Vector2.zero;
            ScrollView old = sheet.Q<ScrollView>();
            if (old != null && sheetKey == key) offset = old.scrollOffset;
            VisualElement list = Sheet(title, icon, height);
            sheetKey = key;
            reopen = self;
            liveSheet.Clear();
            var scroll = (ScrollView)list;
            if (offset.y > 1f) scroll.schedule.Execute(() => scroll.scrollOffset = offset);
            if (tabs != null && tabs.Length > 1)
            {
                VisualElement strip = Ui.Row();
                strip.style.marginBottom = 18; strip.style.flexWrap = Wrap.Wrap;
                for (int i = 0; i < tabs.Length; i++)
                {
                    int index = i;
                    Button b = Ui.Btn(tabs[i], null, () => onTab(index), i == active ? Ui.Cyan : Ui.Dim, 84, i == active, 180);
                    b.style.flexGrow = 1; b.style.flexBasis = 0; b.style.minWidth = 150; b.style.marginRight = 8; b.style.marginBottom = 8;
                    b.style.paddingLeft = 10; b.style.paddingRight = 10;
                    strip.Add(b);
                }
                scroll.parent.Insert(scroll.parent.IndexOf(scroll), strip);
            }
            return list;
        }

        /// <summary>목록 한 줄: 아이콘, 제목, 설명, 오른쪽 조작부.</summary>
        VisualElement Card(string icon, Color color, string title, string desc, VisualElement right, Color? border = null)
        {
            VisualElement row = Ui.Row();
            row.style.marginBottom = 12; row.style.paddingLeft = 18; row.style.paddingRight = 14; row.style.paddingTop = 12; row.style.paddingBottom = 12; row.style.minHeight = 110;
            Ui.Plate(row, Ui.Alpha(Ui.Navy, 0.9f), border ?? Ui.Line, 12f, 1.5f);
            row.Add(Ui.Icon(icon, 56, color)); row.Add(Ui.Gap(16));
            VisualElement col = Ui.Col();
            col.style.flexGrow = 1; col.style.flexShrink = 1; col.style.flexBasis = 0;
            col.Add(Ui.Text(title, 34, Ui.White));
            if (!string.IsNullOrEmpty(desc)) { Label d = Ui.Text(desc, 26, Ui.Dim); d.style.marginTop = 4; col.Add(d); }
            row.Add(col);
            if (right != null) { row.Add(Ui.Gap(12)); row.Add(right); }
            return row;
        }

        Button Pay(long cost, bool enabled, Action onClick, string icon = "coin", Color? color = null)
        {
            Color c = enabled ? (color ?? Ui.Amber) : Ui.Line;
            Button b = Ui.Btn(Money(cost), icon, onClick, c, 88, enabled, 200);
            b.style.minWidth = 210;
            b.SetEnabled(enabled);
            return b;
        }

        Label Heading(string text)
        {
            Label l = Ui.Text(text, 30, Ui.Amber);
            l.style.marginTop = 10; l.style.marginBottom = 10;
            return l;
        }

        string Percent(double fraction) { return L.Percent(Math.Abs(fraction)); }

        /// <summary>효과 설명: "전선 비용 −2%" 처럼 적는다.</summary>
        string EffectText(string effect, double value)
        {
            if (effect == "offlineHours") return L.T("effect.offlineHours", value.ToString("0.#"));
            if (effect.StartsWith("unlock.")) return T("effect." + effect);
            return T("effect." + effect) + " " + Ui.Ltr((value < 0 ? "−" : "+") + Percent(value));
        }

        // ── 메인 화면 보강: 수익 받기, 재난 알림, 아래 메뉴 ─────────────────────
        void CityExtras(VisualElement safe, float top)
        {
            liveHud.Clear();
            // 쌓인 수익
            VisualElement income = Ui.Row();
            income.style.position = Position.Absolute; income.style.left = 0; income.style.top = top; income.style.width = 520;
            income.style.paddingLeft = 16; income.style.paddingRight = 10; income.style.height = 96;
            Ui.Plate(income, Ui.Alpha(Ui.Navy, 0.9f), Ui.Amber, 12f, 2f);
            income.Add(Ui.Icon("coin", 44, Ui.Amber)); income.Add(Ui.Gap(10));
            Label pending = Ui.Text("", 38, Ui.White, true);
            pending.style.flexGrow = 1; pending.style.whiteSpace = WhiteSpace.NoWrap;
            Live(liveHud, pending, () => "+" + Money(app.Data.PendingIncome()));
            income.Add(pending);
            if (app.Ads.Available && app.Data.PendingIncome() > 0)
            {
                Button twice = Ui.Btn("×2", "test", () => app.CollectIncome(true), Ui.Green, 72, false, 120);
                twice.name = "collect-x2";
                income.Add(twice); income.Add(Ui.Gap(8));
            }
            Button collect = Ui.Btn(T("income.collect"), null, () => app.CollectIncome(false), Ui.Amber, 72, true, 170);
            collect.name = "collect";
            income.Add(collect);
            safe.Add(income);

            // 재난
            if (Emp.Disaster != null)
            {
                VisualElement alert = Ui.Row();
                alert.style.position = Position.Absolute; alert.style.left = 0; alert.style.top = top + 108; alert.style.width = 520;
                alert.style.paddingLeft = 16; alert.style.paddingRight = 10; alert.style.minHeight = 96;
                Ui.Plate(alert, Ui.Alpha(Ui.Navy, 0.92f), Ui.Red, 12f, 2.5f);
                alert.Add(Ui.Icon("warning", 46, Ui.Red)); alert.Add(Ui.Gap(10));
                Label name = Ui.Text(T(Emp.Disaster.Type), 32, Ui.White);
                name.style.flexGrow = 1; name.style.flexShrink = 1; name.style.flexBasis = 0;
                alert.Add(name);
                Button go = Ui.Btn(T("disaster.open"), null, ShowDisaster, Ui.Red, 72, true, 200);
                go.name = "disaster-open";
                alert.Add(go);
                safe.Add(alert);
            }
        }

        /// <summary>아래쪽 메뉴 한 줄: 경영·전력·임무·상점·세계지도.</summary>
        VisualElement MenuRow()
        {
            VisualElement row = Ui.Row();
            row.style.marginTop = 14;
            var items = new[]
            {
                new KeyValuePair<string, Action>("company", () => ShowManage(0)),
                new KeyValuePair<string, Action>("bolt", () => ShowPower(0)),
                new KeyValuePair<string, Action>("flag", () => ShowGoals(0)),
                new KeyValuePair<string, Action>("gem", ShowShop),
                new KeyValuePair<string, Action>("globe", ShowWorld),
            };
            string[] labels = { T("tab.company"), T("tab.power"), T("tab.goals"), T("tab.shop"), T("tab.world") };
            bool[] badge = { Emp.Jobs.Exists(j => j.EndsAt <= Now), false, GoalsReady(), false, false };
            for (int i = 0; i < items.Length; i++)
            {
                Button b = Ui.Btn("", items[i].Key, items[i].Value, badge[i] ? Ui.Amber : Ui.Dim, 116);
                b.name = "menu-" + i;
                b.style.flexGrow = 1; b.style.flexBasis = 0; b.style.flexDirection = FlexDirection.Column; b.style.paddingLeft = 4; b.style.paddingRight = 4;
                if (i > 0) b.style.marginLeft = 10;
                Label l = Ui.Fit(Ui.Text(labels[i], 24, Ui.White), 180, 24, 16);
                l.style.unityTextAlign = TextAnchor.MiddleCenter; l.style.marginTop = 2;
                b.Add(l);
                row.Add(b);
            }
            return row;
        }

        bool GoalsReady()
        {
            foreach (GoalDef m in Emp.TodayMissions(Bal, GameData.Today)) if (!Emp.MissionClaimed.Contains(m.Id) && Emp.MissionProgress(m) >= m.Target) return true;
            foreach (GoalDef a in Bal.Achievements) if (Emp.AchievementReady(a)) return true;
            return false;
        }

        // ── 경영: 회사 · 직원 · 장비 · 연구 · 입찰 ──────────────────────────────
        public void ShowManage(int tab)
        {
            string[] tabs = { T("manage.company"), T("manage.staff"), T("manage.equip"), T("manage.research"), T("manage.bids") };
            VisualElement list = TabSheet("manage" + tab, () => ShowManage(tab), T("company.title"), "company", 80f, tabs, tab, ShowManage);
            if (tab == 0) CompanyTab(list);
            else if (tab == 1 || tab == 2) UpgradeTab(list, tab == 1 ? "staff" : "equip");
            else if (tab == 3) ResearchTab(list);
            else BidTab(list);
        }

        void CompanyTab(VisualElement list)
        {
            GameProgress progress = app.Data.State.Progress;
            list.Add(Ui.Text(T("company.tier" + Co.Tier), 44, Ui.Cyan));
            VisualElement row = Ui.Row();
            row.style.marginTop = 14; row.style.flexWrap = Wrap.Wrap;
            row.Add(Ui.Chip("bolt", L.T("hud.level", Co.Level), Ui.Cyan, 32)); row.Add(Ui.Gap(10));
            row.Add(Ui.Chip("coin", Money(Co.Money), Ui.Amber, 32)); row.Add(Ui.Gap(10));
            row.Add(Ui.Chip("star", Ui.Ltr(progress.TotalStars() + " / " + app.Data.AllLevels.Count * 3), Ui.Amber, 32)); row.Add(Ui.Gap(10));
            row.Add(Ui.Chip("flag", T("company.reputation") + " " + Emp.Reputation, Ui.Green, 32));
            list.Add(row);

            PowerFlow f = app.Data.Flow();
            list.Add(Heading(T("company.hourly")));
            list.Add(MoneyLine(T("flow.sales"), (long)f.Sales));
            if (f.ExportIncome > 0) list.Add(MoneyLine(T("flow.export"), (long)f.ExportIncome));
            if (f.ImportCost > 0) list.Add(MoneyLine(T("flow.import"), -(long)f.ImportCost));
            if (f.FuelCost > 0) list.Add(MoneyLine(T("flow.fuel"), -(long)f.FuelCost));
            if (f.Salaries > 0) list.Add(MoneyLine(T("flow.salary"), -(long)f.Salaries));
            VisualElement net = MoneyLine(T("flow.net"), f.Net);
            net.style.borderTopWidth = 2; net.style.borderTopColor = Ui.Line; net.style.paddingTop = 8; net.style.marginTop = 4;
            list.Add(net);

            list.Add(Heading(T("company.ledger")));
            if (Co.Ledger.Count == 0) list.Add(Ui.Text(T("company.empty"), 30, Ui.Dim));
            for (int i = Co.Ledger.Count - 1; i >= 0 && i >= Co.Ledger.Count - 12; i--)
                list.Add(MoneyLine(T(Co.Ledger[i].Reason), Co.Ledger[i].Amount));
        }

        VisualElement MoneyLine(string label, long amount)
        {
            VisualElement item = Ui.Row();
            item.style.marginBottom = 6;
            Label reason = Ui.Text(label, 30, Ui.White);
            reason.style.flexGrow = 1; reason.style.flexShrink = 1; reason.style.flexBasis = 0;
            item.Add(reason);
            item.Add(Ui.Text(Ui.Ltr((amount >= 0 ? "+" : "−") + Money(Math.Abs(amount))), 30, amount >= 0 ? Ui.Green : Ui.Red));
            return item;
        }

        void UpgradeTab(VisualElement list, string kind)
        {
            foreach (UpgradeDef def in Bal.Upgrades)
            {
                if (def.Kind != kind) continue;
                UpgradeDef u = def;
                int level = Emp.Level(u.Id);
                string desc = EffectText(u.Effect, u.Per * Math.Max(1, level)) + (u.Salary > 0 && level > 0 ? "  ·  " + T("flow.salary") + " " + Money((long)(u.Salary * level)) : "");
                VisualElement right;
                if (level >= u.Max) right = Ui.Chip("check", "MAX", Ui.Green, 30);
                else
                {
                    Button b = Pay(u.CostAt(level), Emp.CanUpgrade(u, Co), () => app.Upgrade(u));
                    b.name = "upgrade-" + u.Id;
                    right = b;
                }
                list.Add(Card(kind == "staff" ? "people" : "truck", Ui.Cyan, T(u.Id) + "  " + Ui.Ltr("Lv." + level + " / " + u.Max), desc, right));
            }
        }

        void ResearchTab(VisualElement list)
        {
            if (Emp.ActiveResearch.Length > 0)
            {
                Label left = Ui.Text("", 36, Ui.Cyan, true);
                Live(liveSheet, left, () => Clock(Emp.ResearchEndsAt - Now));
                VisualElement right = Ui.Row();
                right.Add(left);
                if (app.Ads.Available) { right.Add(Ui.Gap(10)); right.Add(Ui.Btn(L.T("research.speed", 30), "test", app.SpeedResearchWithAd, Ui.Green, 80, false, 230)); }
                list.Add(Card("flask", Ui.Cyan, T(Emp.ActiveResearch), T("research.running"), right, Ui.Cyan));
            }
            foreach (ResearchDef def in Bal.Research)
            {
                ResearchDef r = def;
                bool done = Emp.Researched.Contains(r.Id), active = Emp.ActiveResearch == r.Id;
                if (active) continue;
                string desc = EffectText(r.Effect, r.Value) + "  ·  " + Clock(r.Minutes * 60L);
                bool locked = r.Requires.Length > 0 && !Emp.Researched.Contains(r.Requires);
                if (locked) desc = L.T("research.requires", T(r.Requires));
                else if (Co.Level < r.Level) desc = L.T("need.level", r.Level);
                VisualElement right;
                if (done) right = Ui.Chip("check", T("research.done"), Ui.Green, 28);
                else
                {
                    Button b = Pay(r.Cost, Emp.CanStartResearch(r, Co), () => app.StartResearch(r));
                    b.name = "research-" + r.Id;
                    right = b;
                }
                list.Add(Card("flask", done ? Ui.Green : locked ? Ui.Line : Ui.Cyan, T(r.Id), desc, right));
            }
        }

        void BidTab(VisualElement list)
        {
            int slots = Emp.JobSlots(Bal, Co.Tier);
            list.Add(Heading(T("bids.running") + "  " + Ui.Ltr(Emp.Jobs.Count + " / " + slots)));
            if (Emp.Jobs.Count == 0) list.Add(Ui.Text(T("bids.none"), 28, Ui.Dim));
            bool anyDone = false;
            foreach (ActiveJob job in Emp.Jobs)
            {
                ActiveJob j = job;
                bool done = j.EndsAt <= Now;
                anyDone |= done;
                Label left = Ui.Text("", 34, done ? Ui.Green : Ui.Cyan, true);
                Live(liveSheet, left, () => j.EndsAt <= Now ? T("bids.finished") : Clock(j.EndsAt - Now));
                list.Add(Card("wrench", done ? Ui.Green : Ui.Cyan, T(j.Contract), T("bids.price") + " " + Money(j.Price), left, done ? Ui.Green : (Color?)null));
            }
            if (anyDone)
            {
                Button collect = Ui.Btn(T("bids.collect"), "coin", app.CollectJobs, Ui.Amber, 104, true, 600);
                collect.name = "jobs-collect";
                list.Add(collect);
            }

            VisualElement head = Ui.Row();
            head.Add(Heading(T("bids.offers"))); head.Add(Ui.Grow());
            Label next = Ui.Text("", 28, Ui.Dim);
            Live(liveSheet, next, () => T("bids.refresh") + " " + Clock(Emp.NextOffersAt(Bal, Now) - Now));
            head.Add(next);
            list.Add(head);
            List<ContractDef> offers = Emp.Offers(Bal, Now, Co.Level, app.Data.State.CreatedAt);
            if (offers.Count == 0) list.Add(Ui.Text(T("bids.none"), 28, Ui.Dim));
            foreach (ContractDef offer in offers)
            {
                ContractDef c = offer;
                VisualElement box = Ui.Col();
                box.style.marginBottom = 14; box.style.paddingLeft = 18; box.style.paddingRight = 14; box.style.paddingTop = 12; box.style.paddingBottom = 12;
                Ui.Plate(box, Ui.Alpha(Ui.Navy, 0.9f), Ui.Line, 12f, 1.5f);
                box.Add(Ui.Text(T(c.Id), 34, Ui.White));
                Label info = Ui.Text(T("bids.estimate") + " " + Money(c.Estimate) + "  ·  " + T("bids.cost") + " " + Money(Emp.JobCost(Bal, c)) + "  ·  " + Clock(c.Minutes * 60L), 26, Ui.Dim);
                info.style.marginTop = 4; info.style.marginBottom = 10;
                box.Add(info);
                VisualElement row = Ui.Row();
                bool can = Emp.Jobs.Count < slots && Co.Money >= Emp.JobCost(Bal, c);
                foreach (int percent in Bal.BidPercents)
                {
                    int p = percent;
                    VisualElement col = Ui.Col();
                    col.style.flexGrow = 1; col.style.flexBasis = 0; col.style.marginRight = 8; col.style.alignItems = Align.Stretch;
                    Button b = Ui.Btn(Money(Emp.BidPrice(c, p)), null, () => app.Bid(c, p), can ? Ui.Cyan : Ui.Line, 80, false, 190);
                    b.name = "bid-" + c.Id + "-" + p;
                    b.style.paddingLeft = 6; b.style.paddingRight = 6;
                    b.SetEnabled(can);
                    col.Add(b);
                    Label chance = Ui.Text(T("bids.chance") + " " + L.Percent(Emp.WinChance(Bal, p)), 22, Ui.Dim);
                    chance.style.unityTextAlign = TextAnchor.MiddleCenter; chance.style.marginTop = 4;
                    col.Add(chance);
                    row.Add(col);
                }
                box.Add(row);
                list.Add(box);
            }
        }

        // ── 전력: 전력망 · 발전소 ───────────────────────────────────────────────
        public void ShowPower(int tab)
        {
            string[] tabs = { T("power.grid"), T("power.plants") };
            VisualElement list = TabSheet("power" + tab, () => ShowPower(tab), T("tab.power"), "bolt", 80f, tabs, tab, ShowPower);
            PowerFlow f = app.Data.Flow();
            // 수급 막대: 수요 대비 자체 발전과 구매
            VisualElement chips = Ui.Row();
            chips.style.flexWrap = Wrap.Wrap; chips.style.marginBottom = 8;
            chips.Add(Ui.Chip("home", T("hud.demand") + " " + Ui.Ltr(L.Number((long)f.Demand) + " kW"), Ui.Green, 28)); chips.Add(Ui.Gap(8));
            chips.Add(Ui.Chip("bolt", T("power.own") + " " + Ui.Ltr(L.Number((long)f.Generation) + " kW"), Ui.Cyan, 28)); chips.Add(Ui.Gap(8));
            chips.Add(Ui.Chip("coin", T("power.bought") + " " + Ui.Ltr(L.Number((long)f.Import) + " kW"), Ui.Amber, 28));
            list.Add(chips);
            var track = new VisualElement();
            track.style.height = 22; track.style.marginBottom = 6; track.style.backgroundColor = Ui.Line; track.style.flexDirection = FlexDirection.Row;
            double total = Math.Max(1, Math.Max(f.Demand, f.Generation));
            var own = new VisualElement(); own.style.height = 22; own.style.backgroundColor = Ui.Cyan; own.style.width = Length.Percent((float)(100 * Math.Min(f.Generation, f.Demand) / total));
            var buy = new VisualElement(); buy.style.height = 22; buy.style.backgroundColor = Ui.Amber; buy.style.width = Length.Percent((float)(100 * f.Import / total));
            var sell = new VisualElement(); sell.style.height = 22; sell.style.backgroundColor = Ui.Green; sell.style.width = Length.Percent((float)(100 * f.Export / total));
            track.Add(own); track.Add(buy); track.Add(sell);
            list.Add(track);
            Label share = Ui.Text(T("power.renewable") + " " + L.Percent(f.RenewableShare) + (f.Export > 0 ? "  ·  " + T("power.sold") + " " + Ui.Ltr(L.Number((long)f.Export) + " kW") : ""), 26, Ui.Dim);
            share.style.marginBottom = 14;
            list.Add(share);
            if (tab == 0) GridTab(list); else PlantTab(list);
        }

        void GridTab(VisualElement list)
        {
            GameProgress progress = app.Data.State.Progress;
            foreach (LevelDef level in app.Data.Levels)
            {
                double demand = 0;
                foreach (GridNode n in level.Nodes) if (n.Kind == NodeKind.Load) demand += n.Demand;
                int stars = progress.Stars(level.Id);
                bool down = Emp.Disaster != null && Emp.Disaster.Stage == level.Id;
                string state = down ? T("grid.outage") : stars > 0 ? T("grid.live") : T("grid.dark");
                Color color = down ? Ui.Red : stars > 0 ? Ui.Green : Ui.Line;
                string desc = state + "  ·  " + Ui.Ltr(demand.ToString("0") + " kW")
                    + (stars > 0 && !down ? "  ·  " + Ui.Ltr("+" + Money((long)Math.Round(level.IncomePerHour * (1 + 0.1 * (stars - 1)))) + "/h") : "");
                list.Add(Card(down ? "warning" : stars > 0 ? "bolt" : "moon", color, level.Index + ". " + T("stage." + level.Id + ".title"), desc, stars > 0 ? Stars(stars, 30) : null, down ? Ui.Red : (Color?)null));
            }
        }

        void PlantTab(VisualElement list)
        {
            foreach (CityView.Site s in app.City.Sites)
            {
                CityView.Site site = s;
                string plantId;
                Emp.Plants.TryGetValue(app.Data.CurrentCity + "/" + site.Id, out plantId);
                PlantDef def = plantId != null ? Bal.Plant(plantId) : null;
                string title = def != null ? T(def.Id) : T(site.Kind == "river" ? "plants.river" : "plants.empty");
                string desc = def != null ? (def.Kw > 0 ? Ui.Ltr(L.Number((long)Emp.PlantOutput(Bal, def)) + " kW") + "  ·  " + T(def.Renewable ? "plants.clean" : "plants.fuel") : T("plants.ess_desc")) : "";
                Button open = Ui.Btn("", "next", () => ShowSite(site), Ui.Dim, 84);
                open.name = "site-" + site.Id;
                list.Add(Card(def != null ? "bolt" : "plus", def != null ? (def.Renewable ? Ui.Green : Ui.Amber) : Ui.Line, title, desc, open));
            }
        }

        /// <summary>발전소 부지: 비어 있으면 지을 수 있는 발전소 목록, 지어져 있으면 정보와 철거.</summary>
        public void ShowSite(CityView.Site site)
        {
            string key = app.Data.CurrentCity + "/" + site.Id;
            string plantId;
            Emp.Plants.TryGetValue(key, out plantId);
            PlantDef built = plantId != null ? Bal.Plant(plantId) : null;
            VisualElement list = TabSheet("site" + site.Id, () => ShowSite(site), built != null ? T(built.Id) : T(site.Kind == "river" ? "plants.river" : "plants.empty"), "bolt", 66f, null, 0, null);
            if (built != null)
            {
                if (built.Kw > 0)
                {
                    list.Add(MoneyLine(T("plants.output"), (long)Emp.PlantOutput(Bal, built)));
                    if (built.Fuel > 0) list.Add(MoneyLine(T("flow.fuel"), -(long)(Emp.PlantOutput(Bal, built) * built.Fuel)));
                }
                else list.Add(Ui.Text(T("plants.ess_desc"), 30, Ui.White));
                list.Add(Ui.Gap(16));
                VisualElement row = Ui.Row();
                Button look = Ui.Btn(T("plants.look"), "camera", () => app.FocusSite(site), Ui.Cyan, 104, false, 300);
                look.style.flexGrow = 1; look.style.flexBasis = 0;
                Button remove = Ui.Btn(T("eq.remove"), "trash", () => Confirm(L.T("plants.remove_confirm", Money((long)(built.Cost * 0.3))), () => app.RemovePlant(site)), Ui.Red, 104, false, 300);
                remove.style.flexGrow = 1; remove.style.flexBasis = 0;
                row.Add(look); row.Add(Ui.Gap(12)); row.Add(remove);
                list.Add(row);
                return;
            }
            foreach (PlantDef def in Bal.Plants)
            {
                if (def.Site != site.Kind) continue;
                PlantDef p = def;
                bool locked = p.Requires.Length > 0 && !Emp.Researched.Contains(p.Requires);
                string desc = locked ? L.T("research.requires", T(p.Requires))
                    : p.Kw > 0 ? Ui.Ltr(L.Number((long)Emp.PlantOutput(Bal, p)) + " kW") + "  ·  " + T(p.Renewable ? "plants.clean" : "plants.fuel") : T("plants.ess_desc");
                Button b = Pay(p.Cost, Emp.CanBuildPlant(Bal, p, key, site.Kind, Co), () => app.BuildPlant(site, p));
                b.name = "build-" + p.Id;
                list.Add(Card("bolt", locked ? Ui.Line : p.Renewable ? Ui.Green : Ui.Amber, T(p.Id), desc, b));
            }
        }

        /// <summary>건물을 눌렀을 때: 종류, 구역, 전력 상태, 수요.</summary>
        public void ShowBuilding(string id)
        {
            CityView.Placed placed;
            if (!app.City.Info.TryGetValue(id, out placed)) return;
            LevelDef owner = null; GridNode load = null;
            foreach (LevelDef level in app.Data.Levels)
            {
                foreach (GridNode n in level.Nodes) if (n.Kind == NodeKind.Load && n.Building == id) { owner = level; load = n; }
                if (owner == null && level.District == placed.District) owner = level;
            }
            Dictionary<string, object> meta = placed.View != null && !string.IsNullOrEmpty(placed.View.MetaJson) ? Json.ParseObject(placed.View.MetaJson) : null;
            string label = meta != null ? meta.Str("label", "bld.house") : "bld.house";
            if (!label.StartsWith("bld.", StringComparison.Ordinal)) return;
            VisualElement list = TabSheet("building" + id, () => ShowBuilding(id), T(label), "home", 46f, null, 0, null);
            bool cleared = owner != null && app.Data.State.Progress.Cleared(owner.Id);
            bool down = owner != null && Emp.Disaster != null && Emp.Disaster.Stage == owner.Id;
            bool powered = cleared && !down;
            list.Add(Card(powered ? "bolt" : "moon", powered ? Ui.Green : Ui.Red, T(powered ? "grid.live" : down ? "grid.outage" : "grid.dark"),
                owner != null ? owner.Index + ". " + T("stage." + owner.Id + ".title") : "", null, powered ? Ui.Green : Ui.Red));
            if (load != null)
            {
                list.Add(MoneyLine(T("hud.demand") + " (kW)", (long)load.Demand));
                list.Add(Ui.Text(T(load.Required ? "building.required" : "building.optional"), 28, Ui.Dim));
            }
            if (owner != null && !cleared)
            {
                LevelDef target = owner;
                Button go = Ui.Btn(T("tab.restore"), "restore", () => { sheet.Clear(); if (app.Data.Unlocked(target)) app.StartStage(target); else Toast(T("stage.locked"), Ui.Red); }, Ui.Cyan, 104, true, 500);
                go.style.marginTop = 12;
                list.Add(go);
            }
        }

        // ── 재난 ────────────────────────────────────────────────────────────────
        public void ShowDisaster()
        {
            if (Emp.Disaster == null) { sheet.Clear(); return; }
            LevelDef level = app.DisasterLevel;
            VisualElement list = TabSheet("disaster", ShowDisaster, T(Emp.Disaster.Type), "warning", 56f, null, 0, null);
            list.Add(Ui.Text(L.T("disaster.body", level != null ? T("stage." + level.Id + ".title") : "-"), 32, Ui.White));
            list.Add(Ui.Gap(16));
            if (Emp.Disaster.DispatchEndsAt > 0)
            {
                Label left = Ui.Text("", 40, Ui.Cyan, true);
                Live(liveSheet, left, () => Clock(Emp.Disaster != null ? Emp.Disaster.DispatchEndsAt - Now : 0));
                list.Add(Card("truck", Ui.Cyan, T("disaster.working"), "", left, Ui.Cyan));
                return;
            }
            long cost = level != null ? Emp.DispatchCost(Bal, level.RewardMoney) : 0;
            Button send = Ui.Btn(T("disaster.dispatch") + "  " + Money(cost) + "  ·  " + Clock(Emp.DispatchSeconds(Bal)), "truck", app.Dispatch, Ui.Amber, 112, true, 820);
            send.name = "disaster-dispatch";
            send.SetEnabled(Co.Money >= cost);
            list.Add(send);
            list.Add(Ui.Gap(12));
            Button hand = Ui.Btn(T("disaster.byhand"), "restore", app.RepairDisasterByHand, Ui.Cyan, 112, false, 820);
            hand.name = "disaster-byhand";
            list.Add(hand);
            list.Add(Ui.Gap(12));
            list.Add(Ui.Btn(T("plants.look"), "camera", () => { sheet.Clear(); app.FocusDisaster(); }, Ui.Dim, 96, false, 820));
        }

        // ── 임무 · 업적 · 시즌 · 통계 · 순위 ────────────────────────────────────
        public void ShowGoals(int tab)
        {
            string[] tabs = { T("goals.daily"), T("goals.achievements"), T("goals.season"), T("goals.stats"), T("goals.rank") };
            VisualElement list = TabSheet("goals" + tab, () => ShowGoals(tab), T("tab.goals"), "flag", 80f, tabs, tab, ShowGoals);
            if (tab == 0) MissionTab(list);
            else if (tab == 1) AchievementTab(list);
            else if (tab == 2) SeasonTab(list);
            else if (tab == 3) StatsTab(list);
            else RankTab(list);
        }

        VisualElement ProgressBar(double fraction, Color color)
        {
            var track = new VisualElement();
            track.style.height = 10; track.style.marginTop = 8; track.style.backgroundColor = Ui.Line;
            var fill = new VisualElement();
            fill.style.height = 10; fill.style.width = Length.Percent((float)(100 * Math.Max(0, Math.Min(1, fraction)))); fill.style.backgroundColor = color;
            track.Add(fill);
            return track;
        }

        void GoalCard(VisualElement list, GoalDef goal, long progress, bool claimed, string reward, string rewardIcon, Action claim, string buttonName)
        {
            bool ready = !claimed && progress >= goal.Target;
            VisualElement right;
            if (claimed) right = Ui.Chip("check", "", Ui.Green, 34);
            else
            {
                Button b = Ui.Btn(reward, rewardIcon, claim, ready ? Ui.Amber : Ui.Line, 84, ready, 190);
                b.name = buttonName;
                b.style.minWidth = 200;
                b.SetEnabled(ready);
                right = b;
            }
            VisualElement card = Card("flag", claimed ? Ui.Green : ready ? Ui.Amber : Ui.Cyan, T("stat." + goal.Stat), Ui.Ltr(L.Number(Math.Min(progress, goal.Target)) + " / " + L.Number(goal.Target)), right, ready ? Ui.Amber : (Color?)null);
            card.ElementAt(2).Add(ProgressBar(progress / (double)Math.Max(1, goal.Target), claimed ? Ui.Green : Ui.Cyan));
            list.Add(card);
        }

        void MissionTab(VisualElement list)
        {
            foreach (GoalDef mission in Emp.TodayMissions(Bal, GameData.Today))
            {
                GoalDef m = mission;
                GoalCard(list, m, Emp.MissionProgress(m), Emp.MissionClaimed.Contains(m.Id), Money(m.Money), "coin", () => app.ClaimMission(m), "mission-" + m.Id);
            }
            GameProgress progress = app.Data.State.Progress;
            if (progress.CanClaimDaily(GameData.Today))
            {
                Button daily = Ui.Btn(T("daily.title"), "gift", ShowDaily, Ui.Amber, 100, false, 700);
                daily.style.marginTop = 8;
                list.Add(daily);
            }
        }

        void AchievementTab(VisualElement list)
        {
            foreach (GoalDef achievement in Bal.Achievements)
            {
                GoalDef a = achievement;
                GoalCard(list, a, Emp.Stat(a.Stat), Emp.AchievementClaimed.Contains(a.Id), a.Gems.ToString(), "gem", () => app.ClaimAchievement(a), "ach-" + a.Id);
            }
        }

        void SeasonTab(VisualElement list)
        {
            Emp.SyncSeason(Bal, Now);
            int tier = Emp.SeasonTier(Bal);
            VisualElement head = Ui.Row();
            head.Add(Ui.Text(L.T("season.tier", tier, Bal.SeasonFree.Count), 38, Ui.Cyan)); head.Add(Ui.Grow());
            Label left = Ui.Text("", 28, Ui.Dim);
            Live(liveSheet, left, () => T("season.ends") + " " + Clock(Emp.SeasonEndsAt(Bal) - Now));
            head.Add(left);
            list.Add(head);
            list.Add(ProgressBar(Emp.SeasonXp % Bal.SeasonTierXp / (double)Bal.SeasonTierXp, Ui.Cyan));
            list.Add(Ui.Gap(14));
            bool store = app.Store.Available, pass = app.HasSeasonPass;
            if (store && !pass)
            {
                ShopDef product = Bal.Iap.Find(p => p.Kind == "season");
                if (product != null)
                {
                    Button buy = Ui.Btn(T(product.Id) + "  " + app.Store.Price(product.Id), "gem", () => app.BuyProduct(product), Ui.Amber, 100, false, 800);
                    buy.name = "season-buy";
                    buy.style.marginBottom = 14;
                    list.Add(buy);
                }
            }
            for (int i = 1; i <= Bal.SeasonFree.Count; i++)
            {
                int t = i;
                VisualElement row = Ui.Row();
                row.style.marginBottom = 10;
                Label num = Ui.Text(t.ToString("00"), 44, t <= tier ? Ui.Cyan : Ui.Line, true);
                num.style.width = 70;
                row.Add(num);
                row.Add(SeasonCell(Bal.SeasonFree[t - 1], t <= tier, Emp.SeasonFreeClaimed.Contains(t), () => app.ClaimSeason(t, false), "season-free-" + t));
                if (store)
                {
                    row.Add(Ui.Gap(10));
                    row.Add(SeasonCell(Bal.SeasonPremium[t - 1], t <= tier && pass, Emp.SeasonPremiumClaimed.Contains(t), () => app.ClaimSeason(t, true), "season-premium-" + t));
                }
                list.Add(row);
            }
        }

        VisualElement SeasonCell(SeasonReward reward, bool ready, bool claimed, Action claim, string buttonName)
        {
            bool gems = reward.Gems > 0;
            string text = gems ? reward.Gems.ToString() : Money(reward.Money);
            VisualElement cell;
            if (claimed) cell = Ui.Chip("check", text, Ui.Green, 32);
            else
            {
                Button b = Ui.Btn(text, gems ? "gem" : "coin", claim, ready ? Ui.Amber : Ui.Line, 84, ready, 220);
                b.name = buttonName;
                b.SetEnabled(ready);
                cell = b;
            }
            cell.style.flexGrow = 1; cell.style.flexBasis = 0;
            return cell;
        }

        void StatsTab(VisualElement list)
        {
            string[] keys = { "stagesCleared", "starsEarned", "buildingsRestored", "wireMeters", "moneyEarned", "incomeCollected", "jobsDone", "bidsWon", "researchDone", "plantsBuilt", "disastersResolved", "upgrades" };
            foreach (string key in keys)
            {
                VisualElement row = Ui.Row();
                row.style.marginBottom = 10;
                Label name = Ui.Text(T("stat." + key), 32, Ui.White);
                name.style.flexGrow = 1; name.style.flexShrink = 1; name.style.flexBasis = 0;
                row.Add(name);
                row.Add(Ui.Text(L.Number(Emp.Stat(key)), 34, Ui.Cyan, true));
                list.Add(row);
            }
            VisualElement time = Ui.Row();
            Label t = Ui.Text(T("stat.playSeconds"), 32, Ui.White);
            t.style.flexGrow = 1;
            time.Add(t);
            time.Add(Ui.Text(Clock(Emp.Stat("playSeconds")), 34, Ui.Cyan, true));
            list.Add(time);
        }

        void RankTab(VisualElement list)
        {
            Label note = Ui.Text(T("rank.note"), 26, Ui.Dim);
            note.style.marginBottom = 12;
            list.Add(note);
            List<RankRow> rows = Emp.Ranking(Bal, Co, Now, app.Data.State.CreatedAt, T("rank.me"));
            for (int i = 0; i < rows.Count; i++)
            {
                RankRow r = rows[i];
                VisualElement row = Ui.Row();
                row.style.marginBottom = 8; row.style.paddingLeft = 16; row.style.paddingRight = 16; row.style.height = 86;
                Ui.Plate(row, Ui.Alpha(Ui.Navy, 0.9f), r.Player ? Ui.Cyan : Ui.Line, 10f, r.Player ? 2.5f : 1.5f);
                Label place = Ui.Text((i + 1).ToString(), 40, r.Player ? Ui.Cyan : Ui.Dim, true);
                place.style.width = 64;
                row.Add(place);
                Label name = Ui.Text(r.Name, 32, Ui.White);
                name.style.flexGrow = 1; name.style.flexShrink = 1; name.style.flexBasis = 0;
                row.Add(name);
                row.Add(Ui.Text(L.Number(r.Score), 32, r.Player ? Ui.Cyan : Ui.White, true));
                list.Add(row);
            }
        }

        // ── 상점 ────────────────────────────────────────────────────────────────
        public void ShowShop()
        {
            VisualElement list = TabSheet("shop", ShowShop, T("tab.shop"), "gem", 80f, null, 0, null);
            list.Add(Ui.Chip("gem", Money(Co.Gems), Ui.Cyan, 36));
            list.Add(Heading(T("shop.gems")));
            foreach (ShopDef item in Bal.Shop)
            {
                ShopDef s = item;
                bool useful = s.Kind == "money" || (s.Kind == "finishResearch" && Emp.ActiveResearch.Length > 0) || (s.Kind == "finishJobs" && Emp.Jobs.Count > 0)
                    || (s.Kind == "finishDispatch" && Emp.Disaster != null && Emp.Disaster.DispatchEndsAt > 0);
                Button b = Pay(s.Gems, useful && Co.Gems >= s.Gems, () => app.BuyWithGems(s), "gem", Ui.Cyan);
                b.name = "shop-" + s.Id;
                list.Add(Card(s.Kind == "money" ? "coin" : "clock", Ui.Amber, s.Kind == "money" ? L.T(s.Id, Money(s.Value)) : T(s.Id), "", b));
            }
            if (!app.Store.Available) return;
            // 결제 상품: 스토어를 쓸 수 있는 빌드에서만 보인다. 가격은 스토어가 알려 준 값을 그대로 적는다.
            VisualElement head = Ui.Row();
            head.Add(Heading(T("shop.store")));
            if (app.Store.IsTest) { head.Add(Ui.Gap(12)); head.Add(Ui.Chip("info", T("shop.test"), Ui.Red, 26)); }
            list.Add(head);
            foreach (ShopDef product in Bal.Iap)
            {
                ShopDef p = product;
                bool owned = p.Kind != "gems" && app.Store.Owns(p.Id);
                VisualElement right;
                if (owned) right = Ui.Chip("check", T("shop.owned"), Ui.Green, 28);
                else
                {
                    Button b = Ui.Btn(app.Store.Price(p.Id), null, () => app.BuyProduct(p), Ui.Amber, 88, true, 240);
                    b.name = "buy-" + p.Id;
                    b.style.minWidth = 230;
                    right = b;
                }
                list.Add(Card("gem", Ui.Cyan, p.Kind == "gems" ? L.T("iap.gems", L.Number(p.Value)) : T(p.Id), p.Kind == "gems" ? "" : T(p.Id + ".desc"), right));
            }
            Button restore = Ui.Btn(T("shop.restore"), "retry", app.RestorePurchases, Ui.Dim, 96, false, 700);
            restore.name = "shop-restore";
            list.Add(restore);
        }

        // ── 세계지도 ────────────────────────────────────────────────────────────
        public void ShowWorld()
        {
            VisualElement list = TabSheet("world", ShowWorld, T("tab.world"), "globe", 70f, null, 0, null);
            foreach (CityDef def in Bal.Cities)
            {
                CityDef city = def;
                if (!app.Data.Cities.ContainsKey(city.Id)) continue;
                bool open = Emp.Cities.Contains(city.Id), here = app.Data.CurrentCity == city.Id;
                int stars = app.Data.StarsIn(city.Id), max = app.Data.CityLevels[city.Id].Count * 3;
                VisualElement right;
                string desc = Ui.Ltr(stars + " / " + max) + " ★";
                if (here) right = Ui.Chip("check", T("world.here"), Ui.Green, 28);
                else if (open)
                {
                    Button go = Ui.Btn(T("world.go"), "next", () => app.SwitchCity(city.Id), Ui.Cyan, 88, true, 220);
                    go.name = "city-go-" + city.Id;
                    right = go;
                }
                else
                {
                    int have = app.Data.StarsIn(city.Requires);
                    desc = L.T("world.need", T("city." + city.Requires), city.Stars) + " " + Ui.Ltr("(" + have + " / " + city.Stars + ")") + "  ·  " + L.T("need.level", city.Level);
                    Button unlock = Pay(city.Cost, Emp.CanUnlockCity(city, Co, have), () => app.UnlockCity(city));
                    unlock.name = "city-unlock-" + city.Id;
                    right = unlock;
                }
                list.Add(Card("city", open ? Ui.Cyan : Ui.Line, T("city." + city.Id), desc, right, here ? Ui.Cyan : (Color?)null));
            }
        }

        // ── 저장 데이터 관리 ────────────────────────────────────────────────────
        public void ShowSaveData()
        {
            VisualElement list = TabSheet("save", ShowSaveData, T("settings.save"), "save", 60f, null, 0, null);
            list.Add(Card("save", Ui.Cyan, T("save.now"), "", Ui.Btn("", "check", app.SaveNow, Ui.Cyan, 84)));
            list.Add(Card("next", Ui.Cyan, T("save.export"), "", Ui.Btn("", "next", app.ExportSave, Ui.Cyan, 84)));
            list.Add(Card("retry", Ui.Amber, T("save.import"), "", Ui.Btn("", "next", () => Confirm(T("save.import_confirm"), app.ImportSave), Ui.Amber, 84)));
            list.Add(Card("trash", Ui.Red, T("settings.delete"), "", Ui.Btn("", "trash", () => Confirm(T("settings.delete_confirm"), app.DeleteSaveAndRestart), Ui.Red, 84)));
        }

        // ── 튜토리얼 안내 ───────────────────────────────────────────────────────
        public void ShowCoach(int step, int total, string text)
        {
            HideCoach();
            coach = Ui.Row();
            coach.style.position = Position.Absolute; coach.style.left = 30; coach.style.right = 30; coach.style.top = Length.Percent(27);
            coach.style.paddingLeft = 22; coach.style.paddingRight = 22; coach.style.paddingTop = 18; coach.style.paddingBottom = 18;
            coach.pickingMode = PickingMode.Ignore;
            Ui.Plate(coach, Ui.Alpha(Ui.Navy, 0.96f), Ui.Amber, 16f, 3f, Ui.Amber);
            Label num = Ui.Text(Ui.Ltr(step + "/" + total), 40, Ui.Amber, true);
            num.style.marginRight = 18;
            coach.Add(num);
            Label body = Ui.Text(text, 36, Ui.White);
            body.style.flexGrow = 1; body.style.flexShrink = 1; body.style.flexBasis = 0;
            coach.Add(body);
            if (coachLayer == null) coachLayer = Layer();
            coachLayer.Add(coach);
        }

        public void HideCoach()
        {
            if (coach != null && coach.parent != null) coach.parent.Remove(coach);
            coach = null;
        }

        // ── 테스트 광고 · 테스트 결제 ───────────────────────────────────────────
        /// <summary>개발용 테스트 광고 화면. 실제 광고가 아님을 크게 적는다.</summary>
        public void ShowTestAd(float seconds, bool skippable, Action<bool> done)
        {
            modal.Clear();
            var dim = new VisualElement();
            dim.style.position = Position.Absolute; dim.style.left = 0; dim.style.right = 0; dim.style.top = 0; dim.style.bottom = 0;
            dim.style.backgroundColor = Ui.Alpha(Color.black, 0.92f);
            dim.style.alignItems = Align.Center; dim.style.justifyContent = Justify.Center;
            VisualElement panel = Ui.Panel(Ui.Red, 40);
            panel.style.width = Length.Percent(84); panel.style.alignItems = Align.Center;
            panel.Add(Ui.Icon("test", 120, Ui.Red));
            Label title = Ui.Text(T("ad.test_title"), 56, Ui.White);
            title.style.unityTextAlign = TextAnchor.MiddleCenter; title.style.marginTop = 10;
            panel.Add(title);
            Label body = Ui.Text(T("ad.test_body"), 30, Ui.Dim);
            body.style.unityTextAlign = TextAnchor.MiddleCenter; body.style.marginTop = 10; body.style.marginBottom = 20;
            panel.Add(body);
            Label count = Ui.Text("", 64, Ui.Amber, true);
            panel.Add(count);
            dim.Add(panel);
            modal.Add(dim);
            float end = Time.unscaledTime + seconds;
            bool finished = false;
            Action<bool> close = ok =>
            {
                if (finished) return;
                finished = true;
                modal.Clear();
                if (done != null) done(ok);
            };
            if (skippable)
            {
                Button skip = Ui.Btn(T("puzzle.skip"), "close", () => close(false), Ui.Dim, 90, false, 360);
                skip.name = "ad-skip";
                skip.style.marginTop = 20;
                panel.Add(skip);
            }
            IVisualElementScheduledItem timer = null;
            timer = dim.schedule.Execute(() =>
            {
                float left = end - Time.unscaledTime;
                count.text = Mathf.CeilToInt(Mathf.Max(0f, left)).ToString();
                if (left <= 0f) { timer.Pause(); close(true); }
            }).Every(100);
        }

        /// <summary>개발용 테스트 결제 확인 창. 실제 돈이 나가지 않는다고 적는다.</summary>
        public void ConfirmTestPurchase(string productId, string price, Action<bool> done)
        {
            modal.Clear();
            var dim = new VisualElement();
            dim.style.position = Position.Absolute; dim.style.left = 0; dim.style.right = 0; dim.style.top = 0; dim.style.bottom = 0;
            dim.style.backgroundColor = Ui.Alpha(Ui.Navy, 0.8f);
            dim.style.alignItems = Align.Center; dim.style.justifyContent = Justify.Center;
            VisualElement panel = Ui.Panel(Ui.Red, 34);
            panel.style.width = Length.Percent(86); panel.style.alignItems = Align.Center;
            panel.Add(Ui.Icon("gem", 90, Ui.Cyan));
            Label title = Ui.Text(T("shop.test_title"), 46, Ui.White);
            title.style.unityTextAlign = TextAnchor.MiddleCenter; title.style.marginTop = 8;
            panel.Add(title);
            ShopDef product = Bal.Iap.Find(p => p.Id == productId);
            Label what = Ui.Text((product != null && product.Kind == "gems" ? L.T("iap.gems", L.Number(product.Value)) : T(productId)) + "  ·  " + price, 36, Ui.Amber);
            what.style.unityTextAlign = TextAnchor.MiddleCenter; what.style.marginTop = 10;
            panel.Add(what);
            Label body = Ui.Text(T("shop.test_body"), 30, Ui.Dim);
            body.style.unityTextAlign = TextAnchor.MiddleCenter; body.style.marginTop = 10; body.style.marginBottom = 22;
            panel.Add(body);
            VisualElement row = Ui.Row();
            row.style.alignSelf = Align.Stretch;
            Button no = Ui.Btn(T("common.cancel"), "close", () => { modal.Clear(); done(false); }, Ui.Dim, 112, false, 300);
            Button yes = Ui.Btn(T("common.ok"), "check", () => { modal.Clear(); done(true); }, Ui.Cyan, 112, true, 300);
            no.name = "purchase-cancel"; yes.name = "purchase-ok";
            no.style.flexGrow = 1; no.style.flexBasis = 0; yes.style.flexGrow = 1; yes.style.flexBasis = 0;
            row.Add(no); row.Add(Ui.Gap(16)); row.Add(yes);
            panel.Add(row);
            dim.Add(panel);
            modal.Add(dim);
        }

        // ── 성능 표시 ───────────────────────────────────────────────────────────
        Label perfLabel;
        float perfTime; int perfFrames; float perfWorst;

        /// <summary>초당 프레임 수·가장 느린 프레임·메모리를 화면 구석에 적는다. 설정에서 켠다.</summary>
        public void TickPerf(bool show)
        {
            if (!show) { if (perfLabel != null) { perfLabel.RemoveFromHierarchy(); perfLabel = null; } return; }
            if (perfLabel == null)
            {
                perfLabel = Ui.Text("", 24, Ui.Green);
                perfLabel.style.position = Position.Absolute; perfLabel.style.left = 8; perfLabel.style.bottom = 4;
                perfLabel.style.backgroundColor = Ui.Alpha(Color.black, 0.6f);
                perfLabel.style.paddingLeft = 6; perfLabel.style.paddingRight = 6;
                toast.parent.Add(perfLabel);
            }
            perfFrames++;
            perfTime += Time.unscaledDeltaTime;
            perfWorst = Mathf.Max(perfWorst, Time.unscaledDeltaTime);
            if (perfTime < 0.5f) return;
            float fps = perfFrames / perfTime;
            long mem = UnityEngine.Profiling.Profiler.GetTotalAllocatedMemoryLong() / (1024 * 1024);
            perfLabel.text = Ui.Ltr(fps.ToString("0") + " fps  ·  " + (perfWorst * 1000f).ToString("0") + " ms  ·  " + mem + " MB  ·  " + Screen.width + "x" + Screen.height);
            app.LastFps = fps;
            perfFrames = 0; perfTime = 0f; perfWorst = 0f;
        }
    }
}
