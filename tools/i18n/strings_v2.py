"""0.2.0 에서 늘어난 문구(경영·발전소·재난·임무·상점·세계지도·두 번째 도시).

build_langs.py 가 이 표를 읽어 기존 문구 뒤에 붙인다. 언어마다 KEYS2 와 같은 순서로 한 줄에 한 문장씩 적는다.
한국어 외에는 모두 기계번역 초안이다(용어는 같은 언어의 기존 문구와 맞췄다). 원어민 검수가 필요하다.
"""

KEYS2 = """tab.power tab.goals tab.shop tab.world income.collect manage.company manage.staff manage.equip manage.research manage.bids
company.hourly company.reputation flow.sales flow.export flow.import flow.fuel flow.salary flow.net need.level staff.lineman
staff.engineer staff.manager staff.operator equip.bucket equip.cable equip.drone equip.thermal equip.gentruck effect.wireCost effect.equipCost
effect.repairCost effect.mvCost effect.reward effect.income effect.timeLimit effect.dispatchTime effect.xp effect.offlineHours effect.solarOutput effect.windOutput
effect.unlock.ess research.wire research.equip research.meter research.solar research.wind research.ess research.auto research.hv research.running
research.done research.requires research.speed bids.running bids.none bids.price bids.collect bids.offers bids.refresh bids.estimate
bids.cost bids.chance contract.maintenance contract.streetlight contract.school contract.underground contract.factory contract.substation power.grid power.plants
power.own power.renewable grid.live grid.dark grid.outage plant.solar plant.wind plant.thermal plant.hydro plant.ess
plants.empty plants.river plants.clean plants.fuel plants.ess_desc plants.output plants.look plants.remove_confirm building.required building.optional
bld.house bld.country bld.villa bld.apartment bld.highrise bld.cvs bld.shops bld.mart bld.office bld.hotel
bld.school bld.hospital bld.fire bld.police bld.station bld.factory bld.logistics eq.tx300 disaster.typhoon disaster.snow
disaster.flood disaster.quake disaster.wildfire disaster.heatwave disaster.open disaster.body disaster.dispatch disaster.byhand disaster.working goals.daily
goals.achievements goals.season goals.stats goals.rank stat.stagesCleared stat.starsEarned stat.buildingsRestored stat.wireMeters stat.moneyEarned stat.incomeCollected
stat.jobsDone stat.bidsWon stat.researchDone stat.plantsBuilt stat.disastersResolved stat.upgrades stat.citiesUnlocked stat.playSeconds season.tier season.ends
rank.me rank.note shop.gems shop.cash_s shop.research shop.jobs shop.dispatch shop.store shop.test shop.owned
shop.restore shop.test_body iap.gems iap.noads iap.noads.desc iap.season iap.season.desc ad.test_title ad.test_body result.ad_bonus
world.here world.go world.need city.wonju city.hanseong settings.music settings.fps settings.analytics save.now save.export
save.import save.import_confirm ledger.job ledger.ad toast.cannot toast.no_money toast.research_done toast.ad_failed toast.bid_won toast.bid_lost
toast.disaster_done toast.purchase_failed toast.purchase_done toast.restored toast.saved toast.exported toast.import_failed toast.imported tutorial.step2 tutorial.step4
tutorial.step5 tutorial.done_title tutorial.done_body stage.hanseong-01.title stage.hanseong-01.brief stage.hanseong-02.title stage.hanseong-02.brief stage.hanseong-03.title stage.hanseong-03.brief stage.hanseong-04.title
stage.hanseong-04.brief stage.hanseong-05.title stage.hanseong-05.brief stage.hanseong-06.title stage.hanseong-06.brief""".split()

# 같은 문장을 쓰는 키(번역을 한 번만 적는다)
ALIAS = {
    "ledger.staff": "manage.staff", "ledger.equip": "manage.equip", "ledger.research": "manage.research", "ledger.plant": "power.plants",
    "ledger.jobcost": "bids.cost", "ledger.dispatch": "disaster.dispatch", "ledger.mission": "goals.daily", "ledger.season": "goals.season",
    "ledger.city": "tab.world", "ledger.shop": "tab.shop", "shop.cash_l": "shop.cash_s", "shop.test_title": "shop.test", "bids.finished": "research.done",
    "power.bought": "flow.import", "power.sold": "flow.export", "tutorial.step1": "hint.drag", "tutorial.step3": "hint.test",
}

V2 = {}

V2["ko"] = """
전력
임무
상점
세계지도
받기
현황
직원
장비
연구
입찰
시간당 수지
평판
전기 판매
남는 전력 판매
전력 구매
연료비
인건비
순수익
회사 단계 {0} 필요
배전 전공
전기 기술자
현장 소장
급전 운영원
활선 버킷 트럭
케이블 포설 장비
순시 드론
열화상 카메라
이동 발전차
전선 비용
설비 비용
수리 비용
특고압선 비용
복구 보상
전기 판매 수익
제한 시간
출동 시간
경험치
자리 비움 수익 +{0}시간
태양광 발전량
풍력 발전량
에너지 저장 장치 건설 가능
저손실 전선
표준 설비 설계
스마트 계량기
고효율 태양전지
대형 풍력 날개
에너지 저장 기술
배전 자동화
특고압 시공 기술
연구 중
완료
먼저 필요: {0}
{0}분 단축
진행 중인 공사
없음
낙찰가
공사 대금 받기
입찰 공고
새 공고까지
예정 가격
공사비
낙찰 확률
배전선 정기 점검
가로등 교체 공사
학교 전기 설비 개선
배전선 지중화 공사
공장 수전 설비 공사
변전소 증설 공사
전력망
발전소
자체 발전
재생에너지 비중
공급 중
정전
재난 정전
태양광 발전소
풍력 발전소
화력 발전소
수력 발전소
에너지 저장 장치
빈 발전소 부지
강변 발전소 부지
재생에너지
연료 사용
재생에너지 발전량을 25% 높입니다
발전량 (kW)
위치 보기
철거하면 {0}만 돌려받습니다. 철거할까요?
꼭 복구해야 하는 건물
선택 복구 건물
주택
전원주택
빌라
아파트
고층 아파트
편의점
상가
대형 마트
업무 빌딩
호텔
학교
종합병원
소방서
경찰서
기차역
공장
물류 창고
초대형 변압기
태풍
폭설
홍수
지진
산불
폭염
대응
{0} 구역이 정전되었습니다. 복구할 때까지 이 구역의 수익이 멈춥니다
긴급 출동
직접 복구
복구반 작업 중
일일 임무
업적
시즌
통계
순위
복구한 스테이지
모은 별
불을 밝힌 건물
설치한 전선 (m)
복구로 번 자금
받은 전기 판매 수익
완공한 공사
낙찰받은 공사
완료한 연구
지은 발전소
해결한 재난
직원·장비 성장
개방한 도시
플레이 시간
시즌 {0} / {1} 단계
시즌 종료까지
우리 회사
경쟁사는 게임 속 가상의 회사입니다
보석으로 구매
자금 {0}
연구 즉시 완료
공사 즉시 완공
출동 즉시 완료
보석·이용권
테스트 결제
보유 중
구매 복원
개발용 테스트입니다. 실제 돈은 결제되지 않습니다
보석 {0}개
광고 제거
복구 뒤에 나오는 전면 광고가 사라집니다
시즌 이용권
이번 시즌의 추가 보상을 받습니다
테스트 광고
개발용 테스트 화면입니다. 실제 광고가 아닙니다
광고 보고 보너스 받기
현재 도시
이동
{0}에서 별 {1}개 필요
원주
한성
배경음악
성능 표시
이용 기록 수집 동의
지금 저장
저장 코드 복사
저장 코드 붙여넣기
복사해 둔 저장 코드로 지금 진행 상황을 덮어씁니다. 계속할까요?
공사 대금
광고 보상
지금은 할 수 없습니다
자금이 부족합니다
연구 완료: {0}
광고를 불러오지 못했습니다
낙찰되었습니다
낙찰받지 못했습니다
재난 복구를 마쳤습니다
결제를 완료하지 못했습니다
구매했습니다
구매 {0}건을 복원했습니다
저장했습니다
저장 코드를 복사했습니다
저장 코드가 올바르지 않습니다
저장 데이터를 불러왔습니다
나머지 집도 모두 이으세요
{0} 버튼을 눌러 동네에 불을 밝히세요
{0} 버튼을 눌러 첫 구역으로 가세요
첫 복구 완료
복구한 구역은 전기 판매 수익을 냅니다. 수익으로 직원과 장비를 키우고 발전소를 지으세요
시장 거리
큰 변압기와 굵은 전선으로 상가에 전기를 나눠 보내세요
아파트 숲
간선 두 개의 용량에 맞춰 아파트를 나누세요
환상 간선
고장 구간을 떼어 내고 반대쪽 간선으로 돌리세요
종합병원
병원·소방서·경찰서부터 살리세요
공단
특고압선이 빠듯합니다. 공장과 창고부터 이으세요
도심 대정전
간선 셋, 고장 하나. 길 건너까지 선을 끌어가세요
"""

V2["en"] = """
Power
Goals
Shop
World Map
Collect
Overview
Staff
Equipment
Research
Bids
Hourly balance
Reputation
Power sales
Surplus power sold
Power purchased
Fuel
Salaries
Net income
Requires company level {0}
Line workers
Electrical engineers
Site managers
Grid operators
Bucket truck
Cable-laying gear
Inspection drone
Thermal camera
Mobile generator truck
Wire cost
Equipment cost
Repair cost
High-voltage line cost
Restoration reward
Power sales income
Time limit
Dispatch time
Experience
Away income +{0} h
Solar output
Wind output
Unlocks energy storage
Low-loss wire
Standard equipment design
Smart meters
High-efficiency solar cells
Large wind blades
Energy storage technology
Distribution automation
High-voltage construction
In progress
Done
Requires: {0}
Skip {0} min
Jobs in progress
None
Winning bid
Collect payment
Open tenders
Next tenders in
Estimate
Job cost
Chance to win
Distribution line inspection
Streetlight replacement
School electrical upgrade
Undergrounding power lines
Factory power intake works
Substation expansion
Grid
Power plants
Own generation
Renewable share
Powered
Blackout
Disaster outage
Solar plant
Wind farm
Thermal plant
Hydro plant
Energy storage
Empty plant site
Riverside plant site
Renewable
Uses fuel
Raises renewable output by 25%
Output (kW)
Show location
Demolishing refunds only {0}. Demolish?
Must be restored
Optional building
House
Country house
Low-rise flats
Apartments
High-rise apartments
Convenience store
Shops
Supermarket
Office building
Hotel
School
General hospital
Fire station
Police station
Train station
Factory
Logistics warehouse
Extra-large transformer
Typhoon
Heavy snow
Flood
Earthquake
Wildfire
Heat wave
Respond
{0} has lost power. Its income stops until it is restored
Emergency dispatch
Repair it myself
Crew at work
Daily goals
Achievements
Season
Statistics
Ranking
Stages restored
Stars collected
Buildings lit
Wire installed (m)
Money earned from restoration
Power sales income collected
Jobs completed
Bids won
Research completed
Plants built
Disasters resolved
Staff and equipment upgrades
Cities unlocked
Play time
Season tier {0} / {1}
Season ends in
Our company
Rival companies are fictional
Buy with gems
{0} funds
Finish research now
Finish jobs now
Finish dispatch now
Gems and passes
Test purchase
Owned
Restore purchases
This is a development test. No real money is charged
{0} gems
Remove ads
Removes the full-screen ads shown after a restoration
Season pass
Unlocks this season's extra rewards
Test ad
This is a development test screen, not a real ad
Watch an ad for a bonus
Current city
Go
Requires {1} stars in {0}
Wonju
Hanseong
Music
Show performance
Allow usage data collection
Save now
Copy save code
Paste save code
This replaces your current progress with the copied save code. Continue?
Job payment
Ad reward
Not available right now
Not enough funds
Research complete: {0}
The ad could not be loaded
You won the bid
You did not win the bid
Disaster repair complete
The purchase was not completed
Purchase complete
Restored {0} purchase(s)
Saved
Save code copied
The save code is not valid
Save data loaded
Connect the remaining houses too
Tap {0} to light up the neighborhood
Tap {0} to head to the first district
First restoration complete
Restored districts earn power sales income. Use it to train staff, upgrade equipment and build power plants
Market Street
Feed the shops with a large transformer and heavy wire
Apartment Forest
Split the apartments between two feeders within their capacity
Ring Feeder
Isolate the faulty section and reroute from the other feeder
General Hospital
Restore the hospital, fire station and police station first
Industrial Park
High-voltage wire is scarce. Connect the factory and warehouse first
Downtown Blackout
Three feeders, one fault. Run a line across the avenue
"""

V2["ja"] = """
電力
ミッション
ショップ
世界地図
受け取る
概要
スタッフ
機材
研究
入札
1時間あたりの収支
評判
電気の販売
余った電力の販売
電力の購入
燃料費
人件費
純利益
会社レベル{0}が必要
配電作業員
電気技術者
現場監督
給電オペレーター
高所作業車
ケーブル敷設機材
巡視ドローン
サーモカメラ
移動電源車
電線の費用
設備の費用
修理の費用
高圧線の費用
復旧報酬
売電収益
制限時間
出動時間
経験値
不在時の収益 +{0}時間
太陽光の発電量
風力の発電量
蓄電設備を建設可能に
低損失電線
標準設備設計
スマートメーター
高効率太陽電池
大型風車ブレード
蓄電技術
配電自動化
高圧施工技術
研究中
完了
先に必要: {0}
{0}分短縮
進行中の工事
なし
落札額
工事代金を受け取る
入札公告
次の公告まで
予定価格
工事費
落札確率
配電線の定期点検
街路灯の交換工事
学校の電気設備改修
配電線の地中化工事
工場の受電設備工事
変電所の増設工事
電力網
発電所
自社発電
再生可能エネルギー比率
供給中
停電
災害による停電
太陽光発電所
風力発電所
火力発電所
水力発電所
蓄電設備
発電所の空き用地
川沿いの発電所用地
再生可能エネルギー
燃料を使用
再生可能エネルギーの発電量を25%高めます
発電量 (kW)
場所を見る
撤去すると{0}だけ戻ります。撤去しますか?
必ず復旧する建物
任意で復旧する建物
住宅
田園住宅
低層集合住宅
マンション
高層マンション
コンビニ
商店
大型スーパー
オフィスビル
ホテル
学校
総合病院
消防署
警察署
駅
工場
物流倉庫
特大変圧器
台風
大雪
洪水
地震
山火事
猛暑
対応
{0}が停電しました。復旧するまでこの区域の収益は止まります
緊急出動
自分で復旧
復旧班が作業中
デイリーミッション
実績
シーズン
統計
ランキング
復旧したステージ
集めた星
明かりを灯した建物
設置した電線 (m)
復旧で得た資金
受け取った売電収益
完了した工事
落札した工事
完了した研究
建設した発電所
解決した災害
スタッフ・機材の強化
開放した都市
プレイ時間
シーズン {0} / {1} 段階
シーズン終了まで
自社
ライバル企業はゲーム内の架空の会社です
ジェムで購入
資金 {0}
研究をすぐ完了
工事をすぐ完了
出動をすぐ完了
ジェム・パス
テスト決済
購入済み
購入を復元
開発用のテストです。実際のお金は請求されません
ジェム{0}個
広告を削除
復旧後に表示される全画面広告がなくなります
シーズンパス
今シーズンの追加報酬を受け取れます
テスト広告
開発用のテスト画面です。実際の広告ではありません
広告を見てボーナスを受け取る
現在の都市
移動
{0}で星{1}個が必要
原州
漢城
BGM
性能を表示
利用データ収集に同意
今すぐ保存
セーブコードをコピー
セーブコードを貼り付け
コピーしたセーブコードで現在の進行状況を上書きします。続けますか?
工事代金
広告報酬
今はできません
資金が足りません
研究完了: {0}
広告を読み込めませんでした
落札しました
落札できませんでした
災害復旧が完了しました
決済を完了できませんでした
購入しました
購入{0}件を復元しました
保存しました
セーブコードをコピーしました
セーブコードが正しくありません
セーブデータを読み込みました
残りの家もすべてつなぎましょう
{0}を押して街に明かりを灯しましょう
{0}を押して最初の区域へ向かいましょう
初めての復旧完了
復旧した区域は売電収益を生みます。収益でスタッフと機材を強化し、発電所を建てましょう
市場通り
大きな変圧器と太い電線で商店に電気を分けて送りましょう
マンションの森
2本の幹線の容量に合わせてマンションを振り分けましょう
ループ幹線
故障区間を切り離し、反対側の幹線から送りましょう
総合病院
病院・消防署・警察署を先に復旧しましょう
工業団地
高圧線が足りません。工場と倉庫を先につなぎましょう
都心の大停電
幹線3本、故障1か所。大通りの向こうまで線を引きましょう
"""

V2["zh-Hans"] = """
电力
任务
商店
世界地图
领取
概况
员工
设备
研究
投标
每小时收支
声誉
售电
出售富余电力
购电
燃料费
人工费
净收益
需要公司等级 {0}
配电线路工
电气工程师
现场经理
调度员
带电作业斗臂车
电缆敷设设备
巡检无人机
红外热像仪
移动发电车
电线费用
设备费用
修理费用
高压线费用
修复奖励
售电收益
时间限制
出动时间
经验值
离线收益 +{0} 小时
光伏发电量
风力发电量
可建设储能装置
低损耗电线
标准化设备设计
智能电表
高效太阳能电池
大型风机叶片
储能技术
配电自动化
高压施工技术
研究中
完成
需先完成:{0}
缩短 {0} 分钟
进行中的工程
无
中标价
领取工程款
招标公告
距新公告
预算价格
工程成本
中标概率
配电线路定期巡检
路灯更换工程
学校电气设施改造
配电线路入地工程
工厂受电设施工程
变电站扩建工程
电网
发电厂
自发电
可再生能源占比
供电中
停电
灾害停电
光伏电站
风力电站
火力发电厂
水力发电厂
储能装置
空置电厂用地
河边电厂用地
可再生能源
使用燃料
可再生能源发电量提高 25%
发电量 (kW)
查看位置
拆除只返还 {0}。确定拆除吗?
必须修复的建筑
可选修复的建筑
住宅
乡村住宅
多层住宅
公寓
高层公寓
便利店
商铺
大型超市
写字楼
酒店
学校
综合医院
消防站
派出所
火车站
工厂
物流仓库
特大变压器
台风
暴雪
洪水
地震
山火
高温热浪
应对
{0}停电了。修复之前该片区的收益将停止
紧急出动
亲自修复
抢修队作业中
每日任务
成就
赛季
统计
排名
已修复的关卡
获得的星星
点亮的建筑
架设的电线 (m)
修复获得的资金
已领取的售电收益
完成的工程
中标的工程
完成的研究
建成的电厂
解决的灾害
员工与设备升级
已开放的城市
游戏时间
赛季 {0} / {1} 级
距赛季结束
本公司
竞争对手是游戏中的虚构公司
用宝石购买
资金 {0}
立即完成研究
立即完成工程
立即完成出动
宝石与通行证
测试支付
已拥有
恢复购买
这是开发用测试,不会扣除真实款项
{0} 颗宝石
移除广告
移除修复后出现的全屏广告
赛季通行证
领取本赛季的额外奖励
测试广告
这是开发用测试画面,不是真实广告
看广告领取额外奖励
当前城市
前往
需要在{0}获得 {1} 颗星
原州
汉城
背景音乐
显示性能
同意收集使用数据
立即保存
复制存档码
粘贴存档码
将用已复制的存档码覆盖当前进度。要继续吗?
工程款
广告奖励
现在无法进行
资金不足
研究完成:{0}
广告加载失败
中标了
未能中标
灾害抢修完成
支付未完成
购买成功
已恢复 {0} 项购买
已保存
已复制存档码
存档码无效
已载入存档
把其余的住宅也都接上
按{0}点亮街区
按{0}前往第一个片区
首次修复完成
修复的片区会带来售电收益。用收益培养员工、升级设备并建设电厂
市场街
用大变压器和粗电线给商铺分配供电
公寓群
按两条干线的容量分配各栋公寓
环形干线
隔离故障区段,改由另一侧干线供电
综合医院
先恢复医院、消防站和派出所
工业园
高压线库存紧张,先接通工厂和仓库
市中心大停电
三条干线,一处故障。把线路拉到大街对面
"""

V2["zh-Hant"] = """
電力
任務
商店
世界地圖
領取
概況
員工
設備
研究
投標
每小時收支
聲譽
售電
出售剩餘電力
購電
燃料費
人事費
淨收益
需要公司等級 {0}
配電線路工
電機工程師
工地主任
調度員
活線作業昇空車
電纜敷設設備
巡檢無人機
紅外線熱像儀
移動發電車
電線費用
設備費用
修理費用
高壓線費用
修復獎勵
售電收益
時間限制
出動時間
經驗值
離線收益 +{0} 小時
太陽能發電量
風力發電量
可建設儲能設備
低損耗電線
標準化設備設計
智慧電表
高效率太陽能電池
大型風機葉片
儲能技術
配電自動化
高壓施工技術
研究中
完成
需先完成:{0}
縮短 {0} 分鐘
進行中的工程
無
得標價
領取工程款
招標公告
距新公告
預算價格
工程成本
得標機率
配電線路定期巡檢
路燈更換工程
學校電氣設施改善
配電線路地下化工程
工廠受電設施工程
變電所擴建工程
電網
發電廠
自行發電
再生能源占比
供電中
停電
災害停電
太陽能電廠
風力電廠
火力發電廠
水力發電廠
儲能設備
閒置電廠用地
河岸電廠用地
再生能源
使用燃料
再生能源發電量提高 25%
發電量 (kW)
查看位置
拆除只退還 {0}。確定拆除嗎?
必須修復的建築
可選修復的建築
住宅
鄉村住宅
公寓
大樓住宅
高層大樓住宅
便利商店
商店街
大型超市
辦公大樓
飯店
學校
綜合醫院
消防局
派出所
火車站
工廠
物流倉庫
特大變壓器
颱風
暴雪
洪水
地震
森林大火
熱浪
應變
{0}停電了。修復之前該區域的收益將停止
緊急出動
親自修復
搶修隊作業中
每日任務
成就
賽季
統計
排名
已修復的關卡
獲得的星星
點亮的建築
架設的電線 (m)
修復獲得的資金
已領取的售電收益
完成的工程
得標的工程
完成的研究
建成的電廠
解決的災害
員工與設備升級
已開放的城市
遊戲時間
賽季 {0} / {1} 級
距賽季結束
本公司
競爭對手是遊戲中的虛構公司
用寶石購買
資金 {0}
立即完成研究
立即完成工程
立即完成出動
寶石與通行證
測試付款
已擁有
恢復購買
這是開發用測試,不會收取真實款項
{0} 顆寶石
移除廣告
移除修復後出現的全螢幕廣告
賽季通行證
領取本賽季的額外獎勵
測試廣告
這是開發用測試畫面,不是真實廣告
看廣告領取額外獎勵
目前城市
前往
需要在{0}獲得 {1} 顆星
原州
漢城
背景音樂
顯示效能
同意蒐集使用資料
立即儲存
複製存檔碼
貼上存檔碼
將以已複製的存檔碼覆蓋目前進度。要繼續嗎?
工程款
廣告獎勵
現在無法進行
資金不足
研究完成:{0}
廣告載入失敗
得標了
未能得標
災害搶修完成
付款未完成
購買成功
已恢復 {0} 項購買
已儲存
已複製存檔碼
存檔碼無效
已載入存檔
把其餘的住宅也都接上
按{0}點亮街區
按{0}前往第一個區域
首次修復完成
修復的區域會帶來售電收益。用收益培訓員工、升級設備並建設電廠
市場街
用大變壓器和粗電線為商店分配供電
大樓住宅群
依兩條幹線的容量分配各棟大樓
環狀幹線
隔離故障區段,改由另一側幹線供電
綜合醫院
先恢復醫院、消防局和派出所
工業區
高壓線庫存吃緊,先接通工廠和倉庫
市中心大停電
三條幹線,一處故障。把線路拉到大街對面
"""

V2["es"] = """
Energía
Misiones
Tienda
Mapa del mundo
Cobrar
Resumen
Personal
Equipos
Investigación
Licitaciones
Balance por hora
Reputación
Venta de electricidad
Venta de excedentes
Compra de energía
Combustible
Salarios
Beneficio neto
Requiere nivel de empresa {0}
Linieros
Ingenieros eléctricos
Jefes de obra
Operadores de red
Camión con cesta
Equipo de tendido de cable
Dron de inspección
Cámara térmica
Camión generador
Coste del cable
Coste de los equipos
Coste de reparación
Coste de la línea de media tensión
Recompensa por restauración
Ingresos por venta de electricidad
Límite de tiempo
Tiempo de salida
Experiencia
Ingresos en ausencia +{0} h
Producción solar
Producción eólica
Permite construir almacenamiento
Cable de bajas pérdidas
Diseño de equipos estándar
Contadores inteligentes
Células solares de alta eficiencia
Palas eólicas grandes
Tecnología de almacenamiento
Automatización de la distribución
Obra de media tensión
En curso
Hecho
Requiere: {0}
Acortar {0} min
Obras en curso
Ninguna
Importe adjudicado
Cobrar la obra
Licitaciones abiertas
Nuevas licitaciones en
Presupuesto base
Coste de la obra
Probabilidad de ganar
Revisión de líneas de distribución
Cambio de farolas
Mejora eléctrica de la escuela
Soterramiento de líneas
Acometida de la fábrica
Ampliación de la subestación
Red
Centrales
Generación propia
Cuota renovable
Con suministro
Apagón
Apagón por desastre
Planta solar
Parque eólico
Central térmica
Central hidroeléctrica
Almacenamiento de energía
Solar vacío para central
Solar junto al río
Renovable
Usa combustible
Aumenta un 25% la producción renovable
Producción (kW)
Ver ubicación
Al demoler solo recuperas {0}. ¿Demoler?
Edificio obligatorio
Edificio opcional
Casa
Casa de campo
Bloque bajo
Apartamentos
Torre de apartamentos
Tienda 24 h
Comercios
Hipermercado
Edificio de oficinas
Hotel
Escuela
Hospital general
Parque de bomberos
Comisaría
Estación de tren
Fábrica
Almacén logístico
Transformador extragrande
Tifón
Gran nevada
Inundación
Terremoto
Incendio forestal
Ola de calor
Responder
{0} se ha quedado sin luz. Sus ingresos se detienen hasta restaurarlo
Salida de emergencia
Repararlo yo
Cuadrilla trabajando
Misiones diarias
Logros
Temporada
Estadísticas
Clasificación
Fases restauradas
Estrellas obtenidas
Edificios iluminados
Cable instalado (m)
Dinero ganado restaurando
Ingresos de electricidad cobrados
Obras terminadas
Licitaciones ganadas
Investigaciones terminadas
Centrales construidas
Desastres resueltos
Mejoras de personal y equipos
Ciudades desbloqueadas
Tiempo de juego
Temporada: nivel {0} / {1}
La temporada termina en
Nuestra empresa
Las empresas rivales son ficticias
Comprar con gemas
{0} de fondos
Terminar investigación ya
Terminar obras ya
Terminar salida ya
Gemas y pases
Compra de prueba
Comprado
Restaurar compras
Es una prueba de desarrollo. No se cobra dinero real
{0} gemas
Quitar anuncios
Quita los anuncios a pantalla completa tras una restauración
Pase de temporada
Desbloquea las recompensas extra de esta temporada
Anuncio de prueba
Es una pantalla de prueba, no un anuncio real
Ver un anuncio para un bono
Ciudad actual
Ir
Requiere {1} estrellas en {0}
Wonju
Hanseong
Música
Mostrar rendimiento
Permitir la recogida de datos de uso
Guardar ahora
Copiar código de guardado
Pegar código de guardado
Esto sustituye tu progreso actual por el código copiado. ¿Continuar?
Pago de obra
Recompensa por anuncio
Ahora no es posible
Fondos insuficientes
Investigación terminada: {0}
No se pudo cargar el anuncio
Has ganado la licitación
No has ganado la licitación
Reparación del desastre terminada
No se completó la compra
Compra realizada
Se restauraron {0} compras
Guardado
Código de guardado copiado
El código de guardado no es válido
Datos cargados
Conecta también las demás casas
Pulsa {0} para iluminar el barrio
Pulsa {0} para ir al primer distrito
Primera restauración completada
Los distritos restaurados generan ingresos por venta de electricidad. Úsalos para formar personal, mejorar equipos y construir centrales
Calle del Mercado
Alimenta los comercios con un transformador grande y cable grueso
Bosque de Apartamentos
Reparte los apartamentos entre dos alimentadores según su capacidad
Alimentador en Anillo
Aísla el tramo averiado y alimenta desde el otro alimentador
Hospital General
Restaura primero el hospital, los bomberos y la comisaría
Polígono Industrial
Queda poca línea de media tensión. Conecta primero la fábrica y el almacén
Apagón en el Centro
Tres alimentadores, una avería. Lleva una línea al otro lado de la avenida
"""

V2["fr"] = """
Énergie
Missions
Boutique
Carte du monde
Encaisser
Aperçu
Personnel
Matériel
Recherche
Appels d'offres
Bilan horaire
Réputation
Vente d'électricité
Vente du surplus
Achat d'électricité
Combustible
Salaires
Bénéfice net
Niveau d'entreprise {0} requis
Monteurs de lignes
Ingénieurs électriciens
Chefs de chantier
Opérateurs réseau
Camion nacelle
Matériel de pose de câbles
Drone d'inspection
Caméra thermique
Camion groupe électrogène
Coût du câble
Coût du matériel
Coût de réparation
Coût de la ligne haute tension
Prime de rétablissement
Revenus de vente d'électricité
Temps limite
Délai d'intervention
Expérience
Revenus hors ligne +{0} h
Production solaire
Production éolienne
Débloque le stockage d'énergie
Câble à faibles pertes
Conception de matériel standard
Compteurs intelligents
Cellules solaires à haut rendement
Grandes pales d'éolienne
Technologie de stockage
Automatisation de la distribution
Chantiers haute tension
En cours
Terminé
Requiert : {0}
Gagner {0} min
Chantiers en cours
Aucun
Montant attribué
Encaisser le chantier
Appels d'offres ouverts
Nouveaux appels dans
Estimation
Coût du chantier
Chance de l'emporter
Inspection des lignes de distribution
Remplacement des lampadaires
Rénovation électrique de l'école
Enfouissement des lignes
Raccordement de l'usine
Extension du poste source
Réseau
Centrales
Production propre
Part renouvelable
Alimenté
Coupure
Coupure due à une catastrophe
Centrale solaire
Parc éolien
Centrale thermique
Centrale hydraulique
Stockage d'énergie
Terrain libre pour centrale
Terrain en bord de rivière
Renouvelable
Consomme du combustible
Augmente la production renouvelable de 25 %
Production (kW)
Voir l'emplacement
La démolition ne rembourse que {0}. Démolir ?
Bâtiment obligatoire
Bâtiment facultatif
Maison
Maison de campagne
Petit immeuble
Immeuble d'appartements
Tour d'appartements
Supérette
Commerces
Hypermarché
Immeuble de bureaux
Hôtel
École
Hôpital général
Caserne de pompiers
Commissariat
Gare
Usine
Entrepôt logistique
Très grand transformateur
Typhon
Fortes chutes de neige
Inondation
Séisme
Feu de forêt
Canicule
Réagir
{0} est privé de courant. Ses revenus s'arrêtent jusqu'au rétablissement
Intervention d'urgence
Réparer moi-même
Équipe au travail
Missions du jour
Succès
Saison
Statistiques
Classement
Niveaux rétablis
Étoiles obtenues
Bâtiments éclairés
Câble posé (m)
Argent gagné en rétablissant
Revenus d'électricité encaissés
Chantiers terminés
Appels d'offres remportés
Recherches terminées
Centrales construites
Catastrophes résolues
Améliorations du personnel et du matériel
Villes débloquées
Temps de jeu
Saison : palier {0} / {1}
Fin de la saison dans
Notre entreprise
Les entreprises rivales sont fictives
Acheter avec des gemmes
{0} de fonds
Terminer la recherche
Terminer les chantiers
Terminer l'intervention
Gemmes et pass
Achat de test
Possédé
Restaurer les achats
Ceci est un test de développement. Aucun argent réel n'est débité
{0} gemmes
Supprimer les pubs
Supprime les pubs plein écran après un rétablissement
Pass de saison
Débloque les récompenses bonus de cette saison
Pub de test
Ceci est un écran de test, pas une vraie publicité
Regarder une pub pour un bonus
Ville actuelle
Y aller
{1} étoiles requises à {0}
Wonju
Hanseong
Musique
Afficher les performances
Autoriser la collecte de données d'utilisation
Sauvegarder
Copier le code de sauvegarde
Coller le code de sauvegarde
Votre progression sera remplacée par le code copié. Continuer ?
Paiement de chantier
Récompense de pub
Impossible pour le moment
Fonds insuffisants
Recherche terminée : {0}
La pub n'a pas pu être chargée
Appel d'offres remporté
Appel d'offres perdu
Réparation terminée
L'achat n'a pas abouti
Achat effectué
{0} achat(s) restauré(s)
Sauvegardé
Code de sauvegarde copié
Le code de sauvegarde n'est pas valide
Sauvegarde chargée
Raccordez aussi les autres maisons
Touchez {0} pour éclairer le quartier
Touchez {0} pour rejoindre le premier quartier
Premier rétablissement terminé
Les quartiers rétablis rapportent des revenus de vente d'électricité. Utilisez-les pour former le personnel, améliorer le matériel et bâtir des centrales
Rue du Marché
Alimentez les commerces avec un grand transformateur et du gros câble
Forêt d'Immeubles
Répartissez les immeubles entre deux départs selon leur capacité
Départ en Boucle
Isolez le tronçon en défaut et réalimentez par l'autre départ
Hôpital Général
Rétablissez d'abord l'hôpital, les pompiers et le commissariat
Zone Industrielle
La ligne haute tension manque. Raccordez d'abord l'usine et l'entrepôt
Panne du Centre-Ville
Trois départs, un défaut. Tirez une ligne de l'autre côté de l'avenue
"""

V2["de"] = """
Strom
Aufträge
Shop
Weltkarte
Abholen
Übersicht
Personal
Ausrüstung
Forschung
Ausschreibungen
Bilanz pro Stunde
Ansehen
Stromverkauf
Verkauf von Überschussstrom
Stromeinkauf
Brennstoff
Gehälter
Reingewinn
Firmenstufe {0} erforderlich
Freileitungsmonteure
Elektroingenieure
Bauleiter
Netzführer
Hubarbeitsbühne
Kabelverlegegerät
Inspektionsdrohne
Wärmebildkamera
Mobiles Stromaggregat
Leitungskosten
Anlagenkosten
Reparaturkosten
Kosten der Mittelspannungsleitung
Wiederherstellungsprämie
Einnahmen aus Stromverkauf
Zeitlimit
Ausrückzeit
Erfahrung
Einnahmen bei Abwesenheit +{0} h
Solarertrag
Windertrag
Schaltet Energiespeicher frei
Verlustarme Leitung
Standard-Anlagenbau
Intelligente Zähler
Hocheffiziente Solarzellen
Große Rotorblätter
Speichertechnik
Netzautomatisierung
Mittelspannungsbau
Läuft
Fertig
Erfordert: {0}
{0} Min. sparen
Laufende Aufträge
Keine
Zuschlagspreis
Zahlung abholen
Offene Ausschreibungen
Neue Ausschreibungen in
Schätzpreis
Baukosten
Zuschlagschance
Inspektion der Verteilleitungen
Austausch der Straßenlaternen
Elektrosanierung der Schule
Erdverkabelung
Netzanschluss der Fabrik
Ausbau des Umspannwerks
Netz
Kraftwerke
Eigenerzeugung
Anteil Erneuerbarer
Versorgt
Stromausfall
Ausfall durch Katastrophe
Solarkraftwerk
Windpark
Wärmekraftwerk
Wasserkraftwerk
Energiespeicher
Freies Kraftwerksgelände
Gelände am Fluss
Erneuerbar
Verbraucht Brennstoff
Erhöht den Ertrag der Erneuerbaren um 25 %
Leistung (kW)
Standort zeigen
Der Abriss erstattet nur {0}. Abreißen?
Pflichtgebäude
Optionales Gebäude
Haus
Landhaus
Mehrfamilienhaus
Wohnblock
Wohnhochhaus
Minimarkt
Ladenzeile
Großmarkt
Bürogebäude
Hotel
Schule
Allgemeines Krankenhaus
Feuerwache
Polizeiwache
Bahnhof
Fabrik
Logistiklager
Extragroßer Transformator
Taifun
Starker Schneefall
Hochwasser
Erdbeben
Waldbrand
Hitzewelle
Reagieren
{0} hat keinen Strom. Die Einnahmen ruhen bis zur Wiederherstellung
Noteinsatz
Selbst reparieren
Trupp im Einsatz
Tagesaufträge
Erfolge
Saison
Statistik
Rangliste
Wiederhergestellte Abschnitte
Gesammelte Sterne
Beleuchtete Gebäude
Verlegte Leitung (m)
Mit Wiederherstellung verdient
Abgeholte Stromeinnahmen
Abgeschlossene Aufträge
Gewonnene Ausschreibungen
Abgeschlossene Forschung
Gebaute Kraftwerke
Bewältigte Katastrophen
Ausbau von Personal und Ausrüstung
Freigeschaltete Städte
Spielzeit
Saison: Stufe {0} / {1}
Saison endet in
Unsere Firma
Die Konkurrenzfirmen sind erfunden
Mit Edelsteinen kaufen
{0} Kapital
Forschung sofort abschließen
Aufträge sofort abschließen
Einsatz sofort abschließen
Edelsteine und Pässe
Testkauf
Im Besitz
Käufe wiederherstellen
Dies ist ein Entwicklungstest. Es wird kein echtes Geld abgebucht
{0} Edelsteine
Werbung entfernen
Entfernt die Vollbildwerbung nach einer Wiederherstellung
Saisonpass
Schaltet die Zusatzbelohnungen dieser Saison frei
Testwerbung
Dies ist ein Testbildschirm, keine echte Werbung
Werbung ansehen für einen Bonus
Aktuelle Stadt
Hin
{1} Sterne in {0} erforderlich
Wonju
Hanseong
Musik
Leistung anzeigen
Erfassung von Nutzungsdaten erlauben
Jetzt speichern
Speichercode kopieren
Speichercode einfügen
Dein Fortschritt wird durch den kopierten Speichercode ersetzt. Fortfahren?
Auftragszahlung
Werbebelohnung
Gerade nicht möglich
Nicht genug Kapital
Forschung abgeschlossen: {0}
Die Werbung konnte nicht geladen werden
Zuschlag erhalten
Kein Zuschlag
Katastrophenschaden behoben
Der Kauf wurde nicht abgeschlossen
Kauf abgeschlossen
{0} Käufe wiederhergestellt
Gespeichert
Speichercode kopiert
Der Speichercode ist ungültig
Spielstand geladen
Schließe auch die übrigen Häuser an
Tippe auf {0}, um das Viertel zu erleuchten
Tippe auf {0}, um ins erste Viertel zu fahren
Erste Wiederherstellung geschafft
Wiederhergestellte Viertel bringen Einnahmen aus Stromverkauf. Nutze sie für Personal, Ausrüstung und Kraftwerke
Marktstraße
Versorge die Läden mit einem großen Transformator und starker Leitung
Hochhauswald
Verteile die Wohnblöcke nach Kapazität auf zwei Abgänge
Ringleitung
Trenne den gestörten Abschnitt und speise vom anderen Abgang
Allgemeines Krankenhaus
Versorge zuerst Krankenhaus, Feuerwache und Polizei
Industriepark
Mittelspannungsleitung ist knapp. Schließe zuerst Fabrik und Lager an
Blackout in der Innenstadt
Drei Abgänge, eine Störung. Zieh eine Leitung über die Hauptstraße
"""

V2["pt-BR"] = """
Energia
Missões
Loja
Mapa do mundo
Receber
Resumo
Equipe
Equipamentos
Pesquisa
Licitações
Balanço por hora
Reputação
Venda de energia
Venda do excedente
Compra de energia
Combustível
Salários
Lucro líquido
Requer nível {0} da empresa
Eletricistas de rede
Engenheiros eletricistas
Gerentes de obra
Operadores de rede
Caminhão com cesto aéreo
Equipamento de lançamento de cabos
Drone de inspeção
Câmera térmica
Caminhão gerador
Custo do cabo
Custo dos equipamentos
Custo de reparo
Custo da linha de média tensão
Recompensa por restauração
Receita com venda de energia
Limite de tempo
Tempo de atendimento
Experiência
Receita ausente +{0} h
Geração solar
Geração eólica
Libera o armazenamento de energia
Cabo de baixas perdas
Projeto padrão de equipamentos
Medidores inteligentes
Células solares de alta eficiência
Pás eólicas grandes
Tecnologia de armazenamento
Automação da distribuição
Obras de média tensão
Em andamento
Concluído
Requer: {0}
Reduzir {0} min
Obras em andamento
Nenhuma
Valor vencedor
Receber pagamento
Licitações abertas
Novas licitações em
Valor estimado
Custo da obra
Chance de vencer
Inspeção das linhas de distribuição
Troca de postes de luz
Reforma elétrica da escola
Enterramento de linhas
Entrada de energia da fábrica
Ampliação da subestação
Rede
Usinas
Geração própria
Participação renovável
Com energia
Apagão
Apagão por desastre
Usina solar
Parque eólico
Usina termelétrica
Usina hidrelétrica
Armazenamento de energia
Terreno vazio para usina
Terreno à beira do rio
Renovável
Usa combustível
Aumenta a geração renovável em 25%
Geração (kW)
Ver local
A demolição devolve apenas {0}. Demolir?
Prédio obrigatório
Prédio opcional
Casa
Casa de campo
Prédio baixo
Apartamentos
Torre residencial
Loja de conveniência
Lojas
Hipermercado
Prédio comercial
Hotel
Escola
Hospital geral
Corpo de bombeiros
Delegacia
Estação de trem
Fábrica
Galpão logístico
Transformador extragrande
Tufão
Nevasca
Enchente
Terremoto
Incêndio florestal
Onda de calor
Responder
{0} ficou sem energia. A receita do distrito para até a restauração
Atendimento de emergência
Consertar eu mesmo
Equipe trabalhando
Missões diárias
Conquistas
Temporada
Estatísticas
Ranking
Fases restauradas
Estrelas obtidas
Prédios iluminados
Cabo instalado (m)
Dinheiro ganho restaurando
Receita de energia recebida
Obras concluídas
Licitações vencidas
Pesquisas concluídas
Usinas construídas
Desastres resolvidos
Melhorias de equipe e equipamentos
Cidades liberadas
Tempo de jogo
Temporada: nível {0} / {1}
A temporada termina em
Nossa empresa
As empresas rivais são fictícias
Comprar com gemas
{0} em fundos
Concluir pesquisa agora
Concluir obras agora
Concluir atendimento agora
Gemas e passes
Compra de teste
Adquirido
Restaurar compras
Este é um teste de desenvolvimento. Nenhum dinheiro real é cobrado
{0} gemas
Remover anúncios
Remove os anúncios em tela cheia após uma restauração
Passe de temporada
Libera as recompensas extras desta temporada
Anúncio de teste
Esta é uma tela de teste, não um anúncio real
Assistir a um anúncio por um bônus
Cidade atual
Ir
Requer {1} estrelas em {0}
Wonju
Hanseong
Música
Mostrar desempenho
Permitir coleta de dados de uso
Salvar agora
Copiar código de salvamento
Colar código de salvamento
Isso substitui seu progresso atual pelo código copiado. Continuar?
Pagamento de obra
Recompensa de anúncio
Indisponível no momento
Fundos insuficientes
Pesquisa concluída: {0}
Não foi possível carregar o anúncio
Você venceu a licitação
Você não venceu a licitação
Reparo do desastre concluído
A compra não foi concluída
Compra concluída
{0} compra(s) restaurada(s)
Salvo
Código de salvamento copiado
O código de salvamento não é válido
Dados carregados
Ligue também as outras casas
Toque em {0} para iluminar o bairro
Toque em {0} para ir ao primeiro distrito
Primeira restauração concluída
Distritos restaurados geram receita com venda de energia. Use-a para treinar a equipe, melhorar equipamentos e construir usinas
Rua do Mercado
Alimente as lojas com um transformador grande e cabo grosso
Floresta de Prédios
Divida os prédios entre dois alimentadores conforme a capacidade
Alimentador em Anel
Isole o trecho com defeito e alimente pelo outro alimentador
Hospital Geral
Restaure primeiro o hospital, os bombeiros e a delegacia
Polo Industrial
Há pouca linha de média tensão. Ligue primeiro a fábrica e o galpão
Apagão no Centro
Três alimentadores, um defeito. Leve uma linha ao outro lado da avenida
"""

V2["it"] = """
Energia
Missioni
Negozio
Mappa del mondo
Riscuoti
Riepilogo
Personale
Attrezzature
Ricerca
Gare d'appalto
Bilancio orario
Reputazione
Vendita di energia
Vendita dell'eccedenza
Acquisto di energia
Combustibile
Stipendi
Utile netto
Richiede livello aziendale {0}
Guardafili
Ingegneri elettrici
Capocantiere
Operatori di rete
Autocestello
Attrezzatura posa cavi
Drone d'ispezione
Termocamera
Camion generatore
Costo del cavo
Costo degli impianti
Costo di riparazione
Costo della linea a media tensione
Premio di ripristino
Ricavi dalla vendita di energia
Tempo limite
Tempo d'intervento
Esperienza
Ricavi in assenza +{0} h
Produzione solare
Produzione eolica
Sblocca l'accumulo di energia
Cavo a basse perdite
Progetto impianti standard
Contatori intelligenti
Celle solari ad alta efficienza
Grandi pale eoliche
Tecnologia di accumulo
Automazione della distribuzione
Cantieri a media tensione
In corso
Fatto
Richiede: {0}
Riduci di {0} min
Lavori in corso
Nessuno
Importo aggiudicato
Riscuoti il pagamento
Gare aperte
Nuove gare tra
Base d'asta
Costo dei lavori
Probabilità di vincita
Ispezione delle linee di distribuzione
Sostituzione dei lampioni
Rifacimento elettrico della scuola
Interramento delle linee
Allaccio della fabbrica
Ampliamento della cabina primaria
Rete
Centrali
Produzione propria
Quota rinnovabile
Alimentato
Blackout
Blackout da calamità
Impianto solare
Parco eolico
Centrale termoelettrica
Centrale idroelettrica
Accumulo di energia
Area libera per centrale
Area sul fiume
Rinnovabile
Usa combustibile
Aumenta del 25% la produzione rinnovabile
Produzione (kW)
Mostra posizione
La demolizione restituisce solo {0}. Demolire?
Edificio obbligatorio
Edificio facoltativo
Casa
Casa di campagna
Palazzina
Condominio
Torre residenziale
Minimarket
Negozi
Ipermercato
Palazzo uffici
Hotel
Scuola
Ospedale generale
Caserma dei pompieri
Stazione di polizia
Stazione ferroviaria
Fabbrica
Magazzino logistico
Trasformatore extra-large
Tifone
Forte nevicata
Alluvione
Terremoto
Incendio boschivo
Ondata di caldo
Intervieni
{0} è senza corrente. I ricavi del distretto si fermano fino al ripristino
Intervento d'emergenza
Riparo io
Squadra al lavoro
Missioni giornaliere
Obiettivi
Stagione
Statistiche
Classifica
Livelli ripristinati
Stelle ottenute
Edifici illuminati
Cavo posato (m)
Denaro guadagnato con i ripristini
Ricavi energetici riscossi
Lavori completati
Gare vinte
Ricerche completate
Centrali costruite
Calamità risolte
Potenziamenti di personale e attrezzature
Città sbloccate
Tempo di gioco
Stagione: livello {0} / {1}
La stagione termina tra
La nostra azienda
Le aziende rivali sono immaginarie
Acquista con le gemme
{0} di fondi
Completa subito la ricerca
Completa subito i lavori
Completa subito l'intervento
Gemme e pass
Acquisto di prova
Posseduto
Ripristina acquisti
Questo è un test di sviluppo. Non viene addebitato denaro reale
{0} gemme
Rimuovi pubblicità
Rimuove la pubblicità a schermo intero dopo un ripristino
Pass stagionale
Sblocca i premi extra di questa stagione
Pubblicità di prova
Questa è una schermata di prova, non una pubblicità reale
Guarda una pubblicità per un bonus
Città attuale
Vai
Servono {1} stelle a {0}
Wonju
Hanseong
Musica
Mostra prestazioni
Consenti la raccolta dei dati d'uso
Salva ora
Copia codice di salvataggio
Incolla codice di salvataggio
I progressi attuali saranno sostituiti dal codice copiato. Continuare?
Pagamento lavori
Premio pubblicità
Non disponibile ora
Fondi insufficienti
Ricerca completata: {0}
Impossibile caricare la pubblicità
Gara vinta
Gara non vinta
Riparazione della calamità completata
Acquisto non completato
Acquisto completato
Ripristinati {0} acquisti
Salvato
Codice di salvataggio copiato
Il codice di salvataggio non è valido
Dati caricati
Collega anche le altre case
Tocca {0} per illuminare il quartiere
Tocca {0} per andare al primo distretto
Primo ripristino completato
I distretti ripristinati generano ricavi dalla vendita di energia. Usali per formare il personale, potenziare le attrezzature e costruire centrali
Via del Mercato
Alimenta i negozi con un grande trasformatore e cavo pesante
Foresta di Condomini
Dividi i condomini tra due dorsali secondo la capacità
Dorsale ad Anello
Isola il tratto guasto e alimenta dall'altra dorsale
Ospedale Generale
Ripristina prima ospedale, pompieri e polizia
Zona Industriale
La linea a media tensione scarseggia. Collega prima fabbrica e magazzino
Blackout in Centro
Tre dorsali, un guasto. Porta una linea oltre il viale
"""

V2["ru"] = """
Энергия
Задания
Магазин
Карта мира
Забрать
Обзор
Персонал
Техника
Исследования
Тендеры
Баланс за час
Репутация
Продажа электроэнергии
Продажа излишков
Покупка энергии
Топливо
Зарплаты
Чистая прибыль
Нужен уровень компании {0}
Электромонтёры
Инженеры-электрики
Прорабы
Диспетчеры сети
Автовышка
Техника для прокладки кабеля
Дрон для осмотра
Тепловизор
Передвижная электростанция
Стоимость провода
Стоимость оборудования
Стоимость ремонта
Стоимость высоковольтной линии
Награда за восстановление
Доход от продажи энергии
Лимит времени
Время выезда
Опыт
Доход в отсутствие +{0} ч
Выработка солнечных станций
Выработка ветростанций
Открывает накопители энергии
Провод с низкими потерями
Типовое оборудование
Умные счётчики
Эффективные солнечные элементы
Большие лопасти ветряков
Технология накопления энергии
Автоматизация распределения
Высоковольтный монтаж
Идёт
Готово
Сначала нужно: {0}
Сократить на {0} мин
Текущие работы
Нет
Цена контракта
Получить оплату
Открытые тендеры
Новые тендеры через
Начальная цена
Себестоимость работ
Шанс победы
Осмотр распределительных линий
Замена уличных фонарей
Обновление электрики школы
Перевод линий под землю
Подключение завода
Расширение подстанции
Сеть
Электростанции
Своя генерация
Доля возобновляемой энергии
Под напряжением
Отключение
Отключение из-за бедствия
Солнечная электростанция
Ветровая электростанция
Тепловая электростанция
Гидроэлектростанция
Накопитель энергии
Свободный участок под станцию
Участок у реки
Возобновляемая
Использует топливо
Повышает выработку возобновляемой энергии на 25%
Выработка (кВт)
Показать место
При сносе вернётся только {0}. Снести?
Обязательное здание
Необязательное здание
Дом
Загородный дом
Малоэтажный дом
Жилой дом
Высотный жилой дом
Мини-маркет
Магазины
Гипермаркет
Офисное здание
Отель
Школа
Городская больница
Пожарная часть
Отделение полиции
Вокзал
Завод
Логистический склад
Сверхмощный трансформатор
Тайфун
Сильный снегопад
Наводнение
Землетрясение
Лесной пожар
Аномальная жара
Действовать
Район «{0}» остался без света. Доход района остановлен до восстановления
Аварийный выезд
Починить самому
Бригада работает
Ежедневные задания
Достижения
Сезон
Статистика
Рейтинг
Восстановлено этапов
Собрано звёзд
Освещено зданий
Проложено провода (м)
Заработано на восстановлении
Получено дохода от продажи энергии
Завершено работ
Выиграно тендеров
Завершено исследований
Построено электростанций
Устранено бедствий
Улучшения персонала и техники
Открыто городов
Время в игре
Сезон: уровень {0} / {1}
До конца сезона
Наша компания
Компании-соперники вымышлены
Купить за кристаллы
Средства: {0}
Завершить исследование сразу
Завершить работы сразу
Завершить выезд сразу
Кристаллы и пропуска
Тестовая покупка
Куплено
Восстановить покупки
Это тест для разработки. Настоящие деньги не списываются
Кристаллы: {0}
Убрать рекламу
Убирает полноэкранную рекламу после восстановления
Сезонный пропуск
Открывает дополнительные награды этого сезона
Тестовая реклама
Это тестовый экран, а не настоящая реклама
Посмотреть рекламу за бонус
Текущий город
Перейти
Нужно звёзд: {1} в городе {0}
Вонджу
Хансон
Музыка
Показывать производительность
Разрешить сбор данных об использовании
Сохранить сейчас
Скопировать код сохранения
Вставить код сохранения
Текущий прогресс будет заменён скопированным кодом. Продолжить?
Оплата работ
Награда за рекламу
Сейчас недоступно
Недостаточно средств
Исследование завершено: {0}
Не удалось загрузить рекламу
Тендер выигран
Тендер не выигран
Последствия бедствия устранены
Покупка не завершена
Покупка завершена
Восстановлено покупок: {0}
Сохранено
Код сохранения скопирован
Неверный код сохранения
Сохранение загружено
Подключите и остальные дома
Нажмите «{0}», чтобы осветить район
Нажмите «{0}», чтобы отправиться в первый район
Первое восстановление завершено
Восстановленные районы приносят доход от продажи энергии. Тратьте его на персонал, технику и электростанции
Рыночная улица
Запитайте магазины от большого трансформатора толстым проводом
Лес многоэтажек
Распределите дома между двумя фидерами по их мощности
Кольцевой фидер
Отключите повреждённый участок и подайте питание с другого фидера
Городская больница
Сначала восстановите больницу, пожарную часть и полицию
Промзона
Высоковольтного провода мало. Сначала подключите завод и склад
Блэкаут в центре
Три фидера, одна авария. Протяните линию через проспект
"""

V2["ar"] = """
الطاقة
المهام
المتجر
خريطة العالم
تحصيل
نظرة عامة
الموظفون
المعدات
الأبحاث
المناقصات
الرصيد في الساعة
السمعة
بيع الكهرباء
بيع فائض الكهرباء
شراء الكهرباء
الوقود
الرواتب
صافي الربح
يتطلب مستوى الشركة {0}
عمال الخطوط
مهندسو الكهرباء
مديرو المواقع
مشغلو الشبكة
شاحنة بسلة رافعة
معدات مد الكابلات
طائرة فحص مسيّرة
كاميرا حرارية
شاحنة مولد متنقل
تكلفة الأسلاك
تكلفة المعدات
تكلفة الإصلاح
تكلفة خط الجهد العالي
مكافأة الإعادة
دخل بيع الكهرباء
الوقت المحدد
زمن الاستجابة
الخبرة
دخل الغياب +{0} ساعة
إنتاج الطاقة الشمسية
إنتاج طاقة الرياح
يتيح بناء تخزين الطاقة
سلك منخفض الفاقد
تصميم معدات قياسي
عدادات ذكية
خلايا شمسية عالية الكفاءة
شفرات رياح كبيرة
تقنية تخزين الطاقة
أتمتة التوزيع
إنشاءات الجهد العالي
قيد التنفيذ
تم
يتطلب أولاً: {0}
تقليص {0} دقيقة
أعمال جارية
لا يوجد
قيمة الترسية
تحصيل مستحقات العمل
مناقصات مفتوحة
مناقصات جديدة خلال
السعر التقديري
تكلفة العمل
فرصة الفوز
فحص دوري لخطوط التوزيع
استبدال أعمدة الإنارة
تحديث كهرباء المدرسة
دفن خطوط التوزيع
توصيل كهرباء المصنع
توسعة المحطة الفرعية
الشبكة
محطات التوليد
التوليد الذاتي
حصة الطاقة المتجددة
مزوَّد بالكهرباء
انقطاع
انقطاع بسبب كارثة
محطة شمسية
محطة رياح
محطة حرارية
محطة كهرومائية
تخزين الطاقة
موقع فارغ لمحطة
موقع على ضفة النهر
متجددة
تستهلك وقوداً
يزيد إنتاج الطاقة المتجددة بنسبة 25%
الإنتاج (kW)
عرض الموقع
الهدم يعيد {0} فقط. هل تريد الهدم؟
مبنى إلزامي
مبنى اختياري
منزل
منزل ريفي
عمارة صغيرة
عمارة سكنية
برج سكني
متجر صغير
محلات تجارية
متجر كبير
مبنى مكاتب
فندق
مدرسة
المستشفى العام
محطة إطفاء
مركز شرطة
محطة قطار
مصنع
مستودع لوجستي
محول كبير جداً
إعصار
ثلوج كثيفة
فيضان
زلزال
حريق غابات
موجة حر
استجابة
انقطعت الكهرباء عن {0}. يتوقف دخل المنطقة حتى إعادتها
استجابة طارئة
أصلحه بنفسي
الفريق يعمل
المهام اليومية
الإنجازات
الموسم
الإحصاءات
الترتيب
المراحل المُعادة
النجوم المجموعة
المباني المضاءة
الأسلاك الممدودة (m)
المال المكتسب من الإعادة
دخل الكهرباء المحصَّل
الأعمال المنجزة
المناقصات الرابحة
الأبحاث المكتملة
المحطات المبنية
الكوارث المعالَجة
ترقيات الموظفين والمعدات
المدن المفتوحة
زمن اللعب
الموسم: المستوى {0} / {1}
ينتهي الموسم خلال
شركتنا
الشركات المنافسة خيالية
الشراء بالجواهر
أموال {0}
إنهاء البحث فوراً
إنهاء الأعمال فوراً
إنهاء الاستجابة فوراً
الجواهر والتذاكر
شراء تجريبي
مملوك
استعادة المشتريات
هذا اختبار للتطوير. لا يُخصم أي مال حقيقي
{0} جوهرة
إزالة الإعلانات
يزيل الإعلانات بملء الشاشة بعد الإعادة
تذكرة الموسم
تفتح المكافآت الإضافية لهذا الموسم
إعلان تجريبي
هذه شاشة اختبار وليست إعلاناً حقيقياً
شاهد إعلاناً للحصول على مكافأة
المدينة الحالية
انتقال
يتطلب {1} نجمة في {0}
وونجو
هانسونغ
الموسيقى
عرض الأداء
السماح بجمع بيانات الاستخدام
حفظ الآن
نسخ رمز الحفظ
لصق رمز الحفظ
سيُستبدل تقدمك الحالي برمز الحفظ المنسوخ. هل تريد المتابعة؟
مستحقات العمل
مكافأة الإعلان
غير متاح الآن
الأموال غير كافية
اكتمل البحث: {0}
تعذّر تحميل الإعلان
فزت بالمناقصة
لم تفز بالمناقصة
اكتمل إصلاح أضرار الكارثة
لم تكتمل عملية الشراء
تم الشراء
تمت استعادة {0} من المشتريات
تم الحفظ
تم نسخ رمز الحفظ
رمز الحفظ غير صالح
تم تحميل بيانات الحفظ
صِل بقية المنازل أيضاً
اضغط {0} لإنارة الحي
اضغط {0} للذهاب إلى المنطقة الأولى
اكتملت أول إعادة
المناطق المُعادة تدرّ دخلاً من بيع الكهرباء. استخدمه لتدريب الموظفين وتطوير المعدات وبناء المحطات
شارع السوق
غذِّ المحلات بمحول كبير وسلك سميك
غابة العمارات
وزّع العمارات على مغذيين بحسب السعة
المغذي الحلقي
اعزل الجزء المعطّل وغذِّ من المغذي الآخر
المستشفى العام
أعد الكهرباء أولاً للمستشفى والإطفاء والشرطة
المنطقة الصناعية
خط الجهد العالي قليل. صِل المصنع والمستودع أولاً
انقطاع وسط المدينة
ثلاثة مغذيات وعطل واحد. مدّ خطاً إلى الجهة الأخرى من الشارع
"""

V2["hi"] = """
बिजली
मिशन
दुकान
विश्व मानचित्र
प्राप्त करें
सारांश
कर्मचारी
उपकरण
अनुसंधान
निविदाएँ
प्रति घंटा हिसाब
साख
बिजली बिक्री
अतिरिक्त बिजली की बिक्री
बिजली ख़रीद
ईंधन
वेतन
शुद्ध लाभ
कंपनी स्तर {0} ज़रूरी
लाइनमैन
विद्युत इंजीनियर
साइट प्रबंधक
ग्रिड ऑपरेटर
बकेट ट्रक
केबल बिछाने के उपकरण
निरीक्षण ड्रोन
थर्मल कैमरा
मोबाइल जनरेटर ट्रक
तार की लागत
उपकरण की लागत
मरम्मत की लागत
हाई-वोल्टेज लाइन की लागत
बहाली इनाम
बिजली बिक्री की आय
समय सीमा
पहुँचने का समय
अनुभव
अनुपस्थिति की आय +{0} घंटे
सौर उत्पादन
पवन उत्पादन
ऊर्जा भंडारण बनाना संभव
कम हानि वाला तार
मानक उपकरण डिज़ाइन
स्मार्ट मीटर
उच्च दक्षता सौर सेल
बड़े पवन ब्लेड
ऊर्जा भंडारण तकनीक
वितरण स्वचालन
हाई-वोल्टेज निर्माण
जारी
पूर्ण
पहले ज़रूरी: {0}
{0} मिनट घटाएँ
चल रहे काम
कोई नहीं
स्वीकृत बोली
भुगतान प्राप्त करें
खुली निविदाएँ
नई निविदाएँ
अनुमानित मूल्य
काम की लागत
जीतने की संभावना
वितरण लाइनों की नियमित जाँच
स्ट्रीट लाइट बदलना
स्कूल की बिजली व्यवस्था सुधार
लाइनों को भूमिगत करना
फ़ैक्टरी बिजली कनेक्शन
सबस्टेशन विस्तार
ग्रिड
बिजलीघर
अपना उत्पादन
नवीकरणीय हिस्सा
आपूर्ति चालू
बिजली गुल
आपदा से बिजली गुल
सौर बिजलीघर
पवन बिजलीघर
ताप बिजलीघर
जल बिजलीघर
ऊर्जा भंडारण
बिजलीघर के लिए ख़ाली ज़मीन
नदी किनारे की ज़मीन
नवीकरणीय
ईंधन खपत
नवीकरणीय उत्पादन 25% बढ़ाता है
उत्पादन (kW)
स्थान देखें
तोड़ने पर केवल {0} वापस मिलेगा। तोड़ें?
अनिवार्य इमारत
वैकल्पिक इमारत
मकान
देहाती मकान
छोटी इमारत
अपार्टमेंट
ऊँचा अपार्टमेंट
किराना स्टोर
दुकानें
सुपरमार्केट
कार्यालय भवन
होटल
स्कूल
सामान्य अस्पताल
दमकल केंद्र
पुलिस थाना
रेलवे स्टेशन
फ़ैक्टरी
लॉजिस्टिक्स गोदाम
बहुत बड़ा ट्रांसफ़ॉर्मर
तूफ़ान
भारी बर्फ़बारी
बाढ़
भूकंप
जंगल की आग
लू
कार्रवाई
{0} में बिजली गुल है। बहाली तक इस क्षेत्र की आय रुकी रहेगी
आपात दल भेजें
ख़ुद ठीक करें
दल काम पर है
दैनिक मिशन
उपलब्धियाँ
सीज़न
आँकड़े
रैंकिंग
बहाल किए गए चरण
जुटाए गए सितारे
रोशन की गई इमारतें
लगाया गया तार (m)
बहाली से कमाया धन
प्राप्त बिजली बिक्री आय
पूरे किए गए काम
जीती गई निविदाएँ
पूरे किए गए अनुसंधान
बनाए गए बिजलीघर
सुलझाई गई आपदाएँ
कर्मचारी व उपकरण उन्नयन
खोले गए शहर
खेलने का समय
सीज़न: स्तर {0} / {1}
सीज़न समाप्ति में
हमारी कंपनी
प्रतिद्वंद्वी कंपनियाँ काल्पनिक हैं
रत्नों से ख़रीदें
धन {0}
अनुसंधान तुरंत पूरा करें
काम तुरंत पूरे करें
मरम्मत तुरंत पूरी करें
रत्न और पास
परीक्षण ख़रीद
ख़रीदा हुआ
ख़रीद बहाल करें
यह विकास परीक्षण है। असली पैसा नहीं कटेगा
{0} रत्न
विज्ञापन हटाएँ
बहाली के बाद आने वाले फ़ुल-स्क्रीन विज्ञापन हटाता है
सीज़न पास
इस सीज़न के अतिरिक्त इनाम खोलता है
परीक्षण विज्ञापन
यह परीक्षण स्क्रीन है, असली विज्ञापन नहीं
बोनस के लिए विज्ञापन देखें
वर्तमान शहर
जाएँ
{0} में {1} सितारे ज़रूरी
वॉनजू
हानसॉन्ग
संगीत
प्रदर्शन दिखाएँ
उपयोग डेटा संग्रह की अनुमति
अभी सहेजें
सेव कोड कॉपी करें
सेव कोड पेस्ट करें
कॉपी किया गया सेव कोड आपकी मौजूदा प्रगति की जगह ले लेगा। जारी रखें?
काम का भुगतान
विज्ञापन इनाम
अभी संभव नहीं
धन पर्याप्त नहीं
अनुसंधान पूरा: {0}
विज्ञापन लोड नहीं हो सका
निविदा जीत ली
निविदा नहीं मिली
आपदा मरम्मत पूरी
ख़रीद पूरी नहीं हुई
ख़रीद पूरी हुई
{0} ख़रीद बहाल की गईं
सहेजा गया
सेव कोड कॉपी हुआ
सेव कोड मान्य नहीं है
सेव डेटा लोड हुआ
बाक़ी घरों को भी जोड़ें
मोहल्ले को रोशन करने के लिए {0} दबाएँ
पहले क्षेत्र में जाने के लिए {0} दबाएँ
पहली बहाली पूरी
बहाल क्षेत्र बिजली बिक्री से आय देते हैं। इससे कर्मचारी प्रशिक्षित करें, उपकरण सुधारें और बिजलीघर बनाएँ
बाज़ार गली
बड़े ट्रांसफ़ॉर्मर और मोटे तार से दुकानों को बिजली दें
अपार्टमेंट का जंगल
क्षमता के अनुसार अपार्टमेंट दो फ़ीडरों में बाँटें
रिंग फ़ीडर
ख़राब हिस्से को अलग करें और दूसरे फ़ीडर से बिजली दें
सामान्य अस्पताल
पहले अस्पताल, दमकल और पुलिस को बिजली दें
औद्योगिक क्षेत्र
हाई-वोल्टेज तार कम है। पहले फ़ैक्टरी और गोदाम जोड़ें
शहर के केंद्र में ब्लैकआउट
तीन फ़ीडर, एक ख़राबी। मुख्य सड़क के पार लाइन ले जाएँ
"""

V2["id"] = """
Listrik
Misi
Toko
Peta dunia
Ambil
Ringkasan
Staf
Peralatan
Riset
Tender
Neraca per jam
Reputasi
Penjualan listrik
Penjualan kelebihan listrik
Pembelian listrik
Bahan bakar
Gaji
Laba bersih
Perlu level perusahaan {0}
Petugas jaringan
Insinyur listrik
Manajer lapangan
Operator jaringan
Truk keranjang
Peralatan tarik kabel
Drone inspeksi
Kamera termal
Truk genset
Biaya kabel
Biaya peralatan
Biaya perbaikan
Biaya kabel tegangan tinggi
Hadiah pemulihan
Pendapatan penjualan listrik
Batas waktu
Waktu tanggap
Pengalaman
Pendapatan saat pergi +{0} jam
Produksi surya
Produksi angin
Membuka penyimpanan energi
Kabel rugi rendah
Desain peralatan standar
Meter pintar
Sel surya efisiensi tinggi
Bilah turbin besar
Teknologi penyimpanan energi
Otomasi distribusi
Konstruksi tegangan tinggi
Berlangsung
Selesai
Perlu dulu: {0}
Percepat {0} mnt
Pekerjaan berjalan
Tidak ada
Nilai kontrak
Ambil pembayaran
Tender terbuka
Tender baru dalam
Harga perkiraan
Biaya pekerjaan
Peluang menang
Inspeksi rutin jaringan distribusi
Penggantian lampu jalan
Perbaikan instalasi listrik sekolah
Pemindahan kabel ke bawah tanah
Sambungan listrik pabrik
Perluasan gardu induk
Jaringan
Pembangkit
Pembangkitan sendiri
Porsi energi terbarukan
Teraliri
Padam
Padam karena bencana
Pembangkit surya
Pembangkit angin
Pembangkit termal
Pembangkit air
Penyimpanan energi
Lahan kosong pembangkit
Lahan tepi sungai
Terbarukan
Memakai bahan bakar
Menaikkan produksi terbarukan 25%
Produksi (kW)
Lihat lokasi
Pembongkaran hanya mengembalikan {0}. Bongkar?
Bangunan wajib
Bangunan opsional
Rumah
Rumah pedesaan
Rumah susun kecil
Apartemen
Apartemen tinggi
Minimarket
Ruko
Hipermarket
Gedung perkantoran
Hotel
Sekolah
Rumah Sakit Umum
Pos pemadam kebakaran
Kantor polisi
Stasiun kereta
Pabrik
Gudang logistik
Trafo ekstra besar
Topan
Salju lebat
Banjir
Gempa bumi
Kebakaran hutan
Gelombang panas
Tanggapi
{0} padam. Pendapatan distrik ini berhenti sampai dipulihkan
Tanggap darurat
Perbaiki sendiri
Regu sedang bekerja
Misi harian
Pencapaian
Musim
Statistik
Peringkat
Tahap dipulihkan
Bintang terkumpul
Bangunan menyala
Kabel terpasang (m)
Uang dari pemulihan
Pendapatan listrik diambil
Pekerjaan selesai
Tender dimenangkan
Riset selesai
Pembangkit dibangun
Bencana ditangani
Peningkatan staf dan peralatan
Kota terbuka
Waktu bermain
Musim: tingkat {0} / {1}
Musim berakhir dalam
Perusahaan kita
Perusahaan pesaing adalah fiktif
Beli dengan permata
Dana {0}
Selesaikan riset sekarang
Selesaikan pekerjaan sekarang
Selesaikan tanggap sekarang
Permata dan tiket
Pembelian uji coba
Dimiliki
Pulihkan pembelian
Ini uji coba pengembangan. Tidak ada uang sungguhan yang ditagih
{0} permata
Hapus iklan
Menghapus iklan layar penuh setelah pemulihan
Tiket musim
Membuka hadiah tambahan musim ini
Iklan uji coba
Ini layar uji coba, bukan iklan sungguhan
Tonton iklan untuk bonus
Kota saat ini
Pergi
Perlu {1} bintang di {0}
Wonju
Hanseong
Musik
Tampilkan performa
Izinkan pengumpulan data penggunaan
Simpan sekarang
Salin kode simpanan
Tempel kode simpanan
Progres saat ini akan diganti dengan kode simpanan yang disalin. Lanjutkan?
Pembayaran pekerjaan
Hadiah iklan
Belum bisa dilakukan
Dana tidak cukup
Riset selesai: {0}
Iklan gagal dimuat
Tender dimenangkan
Tender tidak dimenangkan
Perbaikan bencana selesai
Pembelian tidak selesai
Pembelian berhasil
{0} pembelian dipulihkan
Tersimpan
Kode simpanan disalin
Kode simpanan tidak valid
Data simpanan dimuat
Sambungkan juga rumah lainnya
Ketuk {0} untuk menerangi lingkungan
Ketuk {0} untuk menuju distrik pertama
Pemulihan pertama selesai
Distrik yang dipulihkan menghasilkan pendapatan penjualan listrik. Gunakan untuk melatih staf, meningkatkan peralatan, dan membangun pembangkit
Jalan Pasar
Pasok ruko dengan trafo besar dan kabel tebal
Hutan Apartemen
Bagi apartemen ke dua penyulang sesuai kapasitas
Penyulang Lingkar
Pisahkan bagian yang rusak dan pasok dari penyulang lain
Rumah Sakit Umum
Pulihkan dulu rumah sakit, pemadam, dan polisi
Kawasan Industri
Kabel tegangan tinggi terbatas. Sambungkan dulu pabrik dan gudang
Pemadaman Pusat Kota
Tiga penyulang, satu gangguan. Tarik kabel ke seberang jalan raya
"""

V2["vi"] = """
Điện
Nhiệm vụ
Cửa hàng
Bản đồ thế giới
Nhận
Tổng quan
Nhân viên
Thiết bị
Nghiên cứu
Đấu thầu
Cân đối mỗi giờ
Uy tín
Bán điện
Bán điện dư
Mua điện
Nhiên liệu
Lương
Lợi nhuận ròng
Cần cấp công ty {0}
Thợ đường dây
Kỹ sư điện
Chỉ huy công trường
Điều độ viên
Xe gàu nâng
Thiết bị kéo cáp
Drone kiểm tra
Camera nhiệt
Xe phát điện lưu động
Chi phí dây
Chi phí thiết bị
Chi phí sửa chữa
Chi phí dây trung áp
Thưởng khôi phục
Doanh thu bán điện
Giới hạn thời gian
Thời gian xuất phát
Kinh nghiệm
Thu nhập khi vắng +{0} giờ
Sản lượng điện mặt trời
Sản lượng điện gió
Mở khóa lưu trữ năng lượng
Dây tổn hao thấp
Thiết kế thiết bị chuẩn
Công tơ thông minh
Pin mặt trời hiệu suất cao
Cánh quạt gió lớn
Công nghệ lưu trữ năng lượng
Tự động hóa phân phối
Thi công trung áp
Đang tiến hành
Xong
Cần trước: {0}
Rút ngắn {0} phút
Công trình đang làm
Không có
Giá trúng thầu
Nhận tiền công trình
Gói thầu đang mở
Gói thầu mới sau
Giá dự toán
Chi phí thi công
Khả năng trúng
Kiểm tra định kỳ đường dây phân phối
Thay đèn đường
Cải tạo điện trường học
Ngầm hóa đường dây
Đấu nối điện nhà máy
Mở rộng trạm biến áp
Lưới điện
Nhà máy điện
Tự phát điện
Tỷ lệ năng lượng tái tạo
Đang có điện
Mất điện
Mất điện do thiên tai
Nhà máy điện mặt trời
Nhà máy điện gió
Nhà máy nhiệt điện
Nhà máy thủy điện
Lưu trữ năng lượng
Đất trống xây nhà máy
Đất ven sông
Tái tạo
Dùng nhiên liệu
Tăng 25% sản lượng năng lượng tái tạo
Sản lượng (kW)
Xem vị trí
Phá dỡ chỉ hoàn lại {0}. Phá dỡ chứ?
Công trình bắt buộc
Công trình tùy chọn
Nhà ở
Nhà vườn
Chung cư thấp tầng
Chung cư
Chung cư cao tầng
Cửa hàng tiện lợi
Dãy cửa hàng
Đại siêu thị
Tòa nhà văn phòng
Khách sạn
Trường học
Bệnh viện đa khoa
Trạm cứu hỏa
Đồn cảnh sát
Ga tàu
Nhà máy
Kho hậu cần
Máy biến áp cực lớn
Bão
Tuyết lớn
Lũ lụt
Động đất
Cháy rừng
Nắng nóng
Ứng phó
{0} đã mất điện. Thu nhập của khu này dừng lại cho đến khi khôi phục
Xuất phát khẩn cấp
Tự sửa chữa
Đội đang làm việc
Nhiệm vụ hằng ngày
Thành tựu
Mùa giải
Thống kê
Xếp hạng
Màn đã khôi phục
Sao đã thu thập
Tòa nhà đã sáng đèn
Dây đã lắp (m)
Tiền kiếm từ khôi phục
Doanh thu bán điện đã nhận
Công trình hoàn thành
Gói thầu đã trúng
Nghiên cứu hoàn thành
Nhà máy đã xây
Thiên tai đã xử lý
Nâng cấp nhân viên và thiết bị
Thành phố đã mở
Thời gian chơi
Mùa giải: bậc {0} / {1}
Mùa giải kết thúc sau
Công ty của ta
Các công ty đối thủ là hư cấu
Mua bằng đá quý
Vốn {0}
Hoàn thành nghiên cứu ngay
Hoàn thành công trình ngay
Hoàn thành sửa chữa ngay
Đá quý và vé
Mua thử nghiệm
Đã sở hữu
Khôi phục giao dịch mua
Đây là thử nghiệm phát triển. Không trừ tiền thật
{0} đá quý
Gỡ quảng cáo
Gỡ quảng cáo toàn màn hình sau khi khôi phục
Vé mùa giải
Mở phần thưởng thêm của mùa này
Quảng cáo thử nghiệm
Đây là màn hình thử nghiệm, không phải quảng cáo thật
Xem quảng cáo để nhận thưởng
Thành phố hiện tại
Đi
Cần {1} sao ở {0}
Wonju
Hanseong
Nhạc nền
Hiện hiệu năng
Cho phép thu thập dữ liệu sử dụng
Lưu ngay
Sao chép mã lưu
Dán mã lưu
Tiến trình hiện tại sẽ bị thay bằng mã lưu đã sao chép. Tiếp tục?
Tiền công trình
Thưởng quảng cáo
Hiện chưa thể thực hiện
Không đủ vốn
Hoàn thành nghiên cứu: {0}
Không tải được quảng cáo
Đã trúng thầu
Không trúng thầu
Đã khắc phục xong thiên tai
Giao dịch mua chưa hoàn tất
Mua thành công
Đã khôi phục {0} giao dịch mua
Đã lưu
Đã sao chép mã lưu
Mã lưu không hợp lệ
Đã tải dữ liệu lưu
Hãy nối cả những ngôi nhà còn lại
Nhấn {0} để thắp sáng khu phố
Nhấn {0} để đến khu đầu tiên
Hoàn thành lần khôi phục đầu tiên
Khu đã khôi phục mang lại doanh thu bán điện. Hãy dùng để đào tạo nhân viên, nâng cấp thiết bị và xây nhà máy điện
Phố Chợ
Cấp điện cho dãy cửa hàng bằng máy biến áp lớn và dây to
Rừng Chung Cư
Chia các chung cư cho hai xuất tuyến theo công suất
Xuất Tuyến Mạch Vòng
Tách đoạn sự cố và cấp điện từ xuất tuyến bên kia
Bệnh Viện Đa Khoa
Khôi phục bệnh viện, cứu hỏa và cảnh sát trước
Khu Công Nghiệp
Dây trung áp còn ít. Hãy nối nhà máy và kho trước
Mất Điện Trung Tâm
Ba xuất tuyến, một sự cố. Kéo dây sang bên kia đại lộ
"""

V2["th"] = """
ไฟฟ้า
ภารกิจ
ร้านค้า
แผนที่โลก
รับ
ภาพรวม
พนักงาน
อุปกรณ์
วิจัย
ประมูลงาน
ดุลรายชั่วโมง
ชื่อเสียง
ขายไฟฟ้า
ขายไฟฟ้าส่วนเกิน
ซื้อไฟฟ้า
ค่าเชื้อเพลิง
ค่าแรง
กำไรสุทธิ
ต้องมีระดับบริษัท {0}
ช่างสายไฟฟ้า
วิศวกรไฟฟ้า
ผู้จัดการหน้างาน
พนักงานควบคุมระบบ
รถกระเช้า
อุปกรณ์ลากสายเคเบิล
โดรนตรวจสาย
กล้องถ่ายภาพความร้อน
รถเครื่องกำเนิดไฟฟ้า
ค่าสายไฟ
ค่าอุปกรณ์
ค่าซ่อม
ค่าสายแรงสูง
รางวัลการกู้ไฟ
รายได้จากการขายไฟ
เวลาจำกัด
เวลาออกปฏิบัติงาน
ประสบการณ์
รายได้ขณะไม่อยู่ +{0} ชม.
กำลังผลิตพลังแสงอาทิตย์
กำลังผลิตพลังลม
ปลดล็อกระบบกักเก็บพลังงาน
สายไฟสูญเสียต่ำ
การออกแบบอุปกรณ์มาตรฐาน
มิเตอร์อัจฉริยะ
เซลล์แสงอาทิตย์ประสิทธิภาพสูง
ใบพัดกังหันลมขนาดใหญ่
เทคโนโลยีกักเก็บพลังงาน
ระบบจำหน่ายอัตโนมัติ
งานก่อสร้างแรงสูง
กำลังดำเนินการ
เสร็จแล้ว
ต้องมีก่อน: {0}
ลดเวลา {0} นาที
งานที่กำลังทำ
ไม่มี
ราคาที่ชนะประมูล
รับค่างาน
ประกาศประมูล
ประกาศใหม่ในอีก
ราคากลาง
ต้นทุนงาน
โอกาสชนะ
ตรวจสายจำหน่ายตามรอบ
เปลี่ยนไฟถนน
ปรับปรุงระบบไฟฟ้าโรงเรียน
นำสายไฟลงดิน
งานรับไฟของโรงงาน
ขยายสถานีไฟฟ้าย่อย
โครงข่ายไฟฟ้า
โรงไฟฟ้า
ผลิตเอง
สัดส่วนพลังงานหมุนเวียน
มีไฟใช้
ไฟดับ
ไฟดับจากภัยพิบัติ
โรงไฟฟ้าพลังแสงอาทิตย์
โรงไฟฟ้าพลังลม
โรงไฟฟ้าพลังความร้อน
โรงไฟฟ้าพลังน้ำ
ระบบกักเก็บพลังงาน
ที่ดินว่างสำหรับโรงไฟฟ้า
ที่ดินริมแม่น้ำ
พลังงานหมุนเวียน
ใช้เชื้อเพลิง
เพิ่มกำลังผลิตพลังงานหมุนเวียน 25%
กำลังผลิต (kW)
ดูตำแหน่ง
รื้อถอนแล้วได้คืนเพียง {0} รื้อถอนหรือไม่
อาคารที่ต้องกู้ไฟ
อาคารทางเลือก
บ้าน
บ้านชนบท
อาคารพักอาศัยเตี้ย
อพาร์ตเมนต์
อพาร์ตเมนต์สูง
ร้านสะดวกซื้อ
ร้านค้าแถว
ไฮเปอร์มาร์เก็ต
อาคารสำนักงาน
โรงแรม
โรงเรียน
โรงพยาบาลทั่วไป
สถานีดับเพลิง
สถานีตำรวจ
สถานีรถไฟ
โรงงาน
คลังสินค้า
หม้อแปลงขนาดใหญ่พิเศษ
ไต้ฝุ่น
หิมะตกหนัก
น้ำท่วม
แผ่นดินไหว
ไฟป่า
คลื่นความร้อน
รับมือ
{0} ไฟดับ รายได้ของเขตนี้จะหยุดจนกว่าจะกู้ไฟ
ออกปฏิบัติงานฉุกเฉิน
ซ่อมเอง
ทีมกำลังทำงาน
ภารกิจรายวัน
ความสำเร็จ
ซีซัน
สถิติ
อันดับ
ด่านที่กู้ไฟแล้ว
ดาวที่สะสม
อาคารที่ไฟติดแล้ว
สายไฟที่ติดตั้ง (m)
เงินที่ได้จากการกู้ไฟ
รายได้ขายไฟที่รับแล้ว
งานที่เสร็จ
งานที่ชนะประมูล
งานวิจัยที่เสร็จ
โรงไฟฟ้าที่สร้าง
ภัยพิบัติที่แก้ไขแล้ว
การพัฒนาพนักงานและอุปกรณ์
เมืองที่เปิดแล้ว
เวลาเล่น
ซีซัน: ขั้น {0} / {1}
ซีซันจบในอีก
บริษัทของเรา
บริษัทคู่แข่งเป็นบริษัทสมมุติ
ซื้อด้วยเพชร
เงินทุน {0}
ทำวิจัยให้เสร็จทันที
ทำงานให้เสร็จทันที
ซ่อมให้เสร็จทันที
เพชรและบัตรผ่าน
ทดสอบการซื้อ
มีแล้ว
กู้คืนการซื้อ
นี่คือการทดสอบสำหรับการพัฒนา ไม่มีการเรียกเก็บเงินจริง
เพชร {0} เม็ด
ลบโฆษณา
ลบโฆษณาเต็มจอหลังการกู้ไฟ
บัตรผ่านซีซัน
ปลดล็อกรางวัลพิเศษของซีซันนี้
โฆษณาทดสอบ
นี่คือหน้าจอทดสอบ ไม่ใช่โฆษณาจริง
ดูโฆษณาเพื่อรับโบนัส
เมืองปัจจุบัน
ไป
ต้องมี {1} ดาวใน{0}
วอนจู
ฮันซอง
เพลงประกอบ
แสดงประสิทธิภาพ
อนุญาตให้เก็บข้อมูลการใช้งาน
บันทึกตอนนี้
คัดลอกรหัสบันทึก
วางรหัสบันทึก
ความคืบหน้าปัจจุบันจะถูกแทนที่ด้วยรหัสบันทึกที่คัดลอกไว้ ดำเนินการต่อหรือไม่
ค่างาน
รางวัลโฆษณา
ตอนนี้ยังทำไม่ได้
เงินทุนไม่พอ
วิจัยเสร็จ: {0}
โหลดโฆษณาไม่สำเร็จ
ชนะการประมูล
ไม่ชนะการประมูล
ซ่อมความเสียหายจากภัยพิบัติเสร็จแล้ว
การซื้อไม่สำเร็จ
ซื้อสำเร็จ
กู้คืนการซื้อ {0} รายการ
บันทึกแล้ว
คัดลอกรหัสบันทึกแล้ว
รหัสบันทึกไม่ถูกต้อง
โหลดข้อมูลบันทึกแล้ว
ต่อสายให้บ้านที่เหลือด้วย
แตะ {0} เพื่อให้ย่านนี้สว่าง
แตะ {0} เพื่อไปยังเขตแรก
กู้ไฟครั้งแรกสำเร็จ
เขตที่กู้ไฟแล้วจะสร้างรายได้จากการขายไฟ ใช้รายได้ฝึกพนักงาน พัฒนาอุปกรณ์ และสร้างโรงไฟฟ้า
ถนนตลาด
จ่ายไฟให้ร้านค้าด้วยหม้อแปลงใหญ่และสายไฟเส้นหนา
ป่าอพาร์ตเมนต์
แบ่งอพาร์ตเมนต์ให้สายป้อนสองเส้นตามพิกัด
สายป้อนวงแหวน
ตัดช่วงที่ชำรุดออกแล้วจ่ายไฟจากสายป้อนอีกด้าน
โรงพยาบาลทั่วไป
กู้ไฟโรงพยาบาล ดับเพลิง และตำรวจก่อน
นิคมอุตสาหกรรม
สายแรงสูงมีจำกัด ต่อโรงงานและคลังสินค้าก่อน
ไฟดับใจกลางเมือง
สายป้อนสามเส้น ชำรุดหนึ่งจุด ลากสายข้ามถนนใหญ่
"""

V2["tr"] = """
Enerji
Görevler
Mağaza
Dünya haritası
Al
Genel bakış
Personel
Ekipman
Araştırma
İhaleler
Saatlik denge
İtibar
Elektrik satışı
Fazla elektriğin satışı
Elektrik alımı
Yakıt
Maaşlar
Net kâr
Şirket seviyesi {0} gerekli
Hat işçileri
Elektrik mühendisleri
Şantiye şefleri
Şebeke operatörleri
Sepetli araç
Kablo çekme ekipmanı
Denetim dronu
Termal kamera
Mobil jeneratör kamyonu
Kablo maliyeti
Ekipman maliyeti
Onarım maliyeti
Yüksek gerilim hattı maliyeti
Onarım ödülü
Elektrik satış geliri
Süre sınırı
Sevk süresi
Deneyim
Yokken gelir +{0} sa
Güneş üretimi
Rüzgâr üretimi
Enerji depolamayı açar
Düşük kayıplı kablo
Standart ekipman tasarımı
Akıllı sayaçlar
Yüksek verimli güneş hücreleri
Büyük rüzgâr kanatları
Enerji depolama teknolojisi
Dağıtım otomasyonu
Yüksek gerilim yapımı
Sürüyor
Tamam
Önce gerekli: {0}
{0} dk kısalt
Süren işler
Yok
İhale bedeli
Ödemeyi al
Açık ihaleler
Yeni ihalelere kalan
Yaklaşık maliyet
İş maliyeti
Kazanma şansı
Dağıtım hatlarının periyodik denetimi
Sokak lambalarının değişimi
Okul elektrik tesisatı yenileme
Hatların yer altına alınması
Fabrika enerji bağlantısı
Trafo merkezi genişletme
Şebeke
Santraller
Kendi üretimi
Yenilenebilir payı
Enerjili
Kesinti
Afet kaynaklı kesinti
Güneş santrali
Rüzgâr santrali
Termik santral
Hidroelektrik santral
Enerji depolama
Boş santral arazisi
Nehir kıyısı arazisi
Yenilenebilir
Yakıt kullanır
Yenilenebilir üretimi %25 artırır
Üretim (kW)
Konumu göster
Yıkım yalnızca {0} geri verir. Yıkılsın mı?
Zorunlu bina
İsteğe bağlı bina
Ev
Kır evi
Az katlı apartman
Apartman
Yüksek apartman
Market
Dükkânlar
Hipermarket
Ofis binası
Otel
Okul
Devlet Hastanesi
İtfaiye
Karakol
Tren garı
Fabrika
Lojistik deposu
Çok büyük trafo
Tayfun
Yoğun kar
Sel
Deprem
Orman yangını
Sıcak dalgası
Müdahale et
{0} elektriksiz kaldı. Onarılana kadar bölgenin geliri durur
Acil sevk
Kendim onarayım
Ekip çalışıyor
Günlük görevler
Başarılar
Sezon
İstatistikler
Sıralama
Onarılan bölümler
Toplanan yıldızlar
Aydınlatılan binalar
Döşenen kablo (m)
Onarımdan kazanılan para
Alınan elektrik satış geliri
Tamamlanan işler
Kazanılan ihaleler
Tamamlanan araştırmalar
Kurulan santraller
Çözülen afetler
Personel ve ekipman geliştirmeleri
Açılan şehirler
Oyun süresi
Sezon: kademe {0} / {1}
Sezonun bitmesine
Şirketimiz
Rakip şirketler hayal ürünüdür
Elmasla satın al
{0} para
Araştırmayı hemen bitir
İşleri hemen bitir
Sevki hemen bitir
Elmaslar ve biletler
Test satın alımı
Sahip olunan
Satın alımları geri yükle
Bu bir geliştirme testidir. Gerçek para alınmaz
{0} elmas
Reklamları kaldır
Onarımdan sonra çıkan tam ekran reklamları kaldırır
Sezon bileti
Bu sezonun ek ödüllerini açar
Test reklamı
Bu bir test ekranıdır, gerçek reklam değildir
Bonus için reklam izle
Bulunulan şehir
Git
{0} şehrinde {1} yıldız gerekli
Wonju
Hanseong
Müzik
Performansı göster
Kullanım verisi toplanmasına izin ver
Şimdi kaydet
Kayıt kodunu kopyala
Kayıt kodunu yapıştır
Mevcut ilerlemen kopyalanan kayıt koduyla değiştirilecek. Devam edilsin mi?
İş ödemesi
Reklam ödülü
Şu anda yapılamıyor
Para yetersiz
Araştırma tamamlandı: {0}
Reklam yüklenemedi
İhaleyi kazandın
İhaleyi kazanamadın
Afet onarımı tamamlandı
Satın alma tamamlanamadı
Satın alma tamamlandı
{0} satın alım geri yüklendi
Kaydedildi
Kayıt kodu kopyalandı
Kayıt kodu geçerli değil
Kayıt yüklendi
Kalan evleri de bağla
Mahalleyi aydınlatmak için {0} düğmesine dokun
İlk bölgeye gitmek için {0} düğmesine dokun
İlk onarım tamamlandı
Onarılan bölgeler elektrik satış geliri getirir. Bununla personeli eğit, ekipmanı geliştir ve santral kur
Çarşı Sokağı
Dükkânları büyük bir trafo ve kalın kabloyla besle
Apartman Ormanı
Apartmanları kapasiteye göre iki fidere paylaştır
Halka Fider
Arızalı bölümü ayır ve diğer fiderden besle
Devlet Hastanesi
Önce hastane, itfaiye ve karakola enerji ver
Sanayi Bölgesi
Yüksek gerilim kablosu az. Önce fabrikayı ve depoyu bağla
Merkezde Büyük Kesinti
Üç fider, bir arıza. Caddenin karşısına hat çek
"""

V2["pl"] = """
Energia
Zadania
Sklep
Mapa świata
Odbierz
Przegląd
Personel
Sprzęt
Badania
Przetargi
Bilans na godzinę
Reputacja
Sprzedaż energii
Sprzedaż nadwyżki
Zakup energii
Paliwo
Płace
Zysk netto
Wymagany poziom firmy {0}
Monterzy linii
Inżynierowie elektrycy
Kierownicy budowy
Dyspozytorzy sieci
Podnośnik koszowy
Sprzęt do układania kabli
Dron inspekcyjny
Kamera termowizyjna
Mobilny agregat
Koszt przewodu
Koszt urządzeń
Koszt naprawy
Koszt linii średniego napięcia
Nagroda za przywrócenie
Przychód ze sprzedaży energii
Limit czasu
Czas dojazdu
Doświadczenie
Przychód pod nieobecność +{0} h
Produkcja słoneczna
Produkcja wiatrowa
Odblokowuje magazyn energii
Przewód niskostratny
Typowy projekt urządzeń
Inteligentne liczniki
Wydajne ogniwa słoneczne
Duże łopaty turbin
Technologia magazynowania energii
Automatyzacja dystrybucji
Budowa średniego napięcia
W toku
Gotowe
Najpierw wymagane: {0}
Skróć o {0} min
Prace w toku
Brak
Cena kontraktu
Odbierz zapłatę
Otwarte przetargi
Nowe przetargi za
Cena szacunkowa
Koszt prac
Szansa wygranej
Przegląd linii dystrybucyjnych
Wymiana latarni ulicznych
Modernizacja instalacji szkoły
Skablowanie linii
Przyłącze fabryki
Rozbudowa stacji transformatorowej
Sieć
Elektrownie
Własna produkcja
Udział energii odnawialnej
Zasilany
Brak prądu
Awaria po klęsce
Elektrownia słoneczna
Farma wiatrowa
Elektrownia cieplna
Elektrownia wodna
Magazyn energii
Wolna działka pod elektrownię
Działka nad rzeką
Odnawialna
Zużywa paliwo
Zwiększa produkcję odnawialną o 25%
Produkcja (kW)
Pokaż miejsce
Rozbiórka zwraca tylko {0}. Rozebrać?
Budynek obowiązkowy
Budynek opcjonalny
Dom
Dom wiejski
Niski blok
Blok mieszkalny
Wieżowiec mieszkalny
Sklep osiedlowy
Sklepy
Hipermarket
Biurowiec
Hotel
Szkoła
Szpital ogólny
Straż pożarna
Komisariat
Dworzec kolejowy
Fabryka
Magazyn logistyczny
Bardzo duży transformator
Tajfun
Śnieżyca
Powódź
Trzęsienie ziemi
Pożar lasu
Fala upałów
Reaguj
Obszar {0} stracił zasilanie. Jego przychód stoi do czasu przywrócenia
Wyjazd awaryjny
Naprawię samodzielnie
Brygada pracuje
Zadania dzienne
Osiągnięcia
Sezon
Statystyki
Ranking
Przywrócone etapy
Zebrane gwiazdki
Oświetlone budynki
Ułożony przewód (m)
Pieniądze z przywracania
Odebrany przychód z energii
Ukończone prace
Wygrane przetargi
Ukończone badania
Zbudowane elektrownie
Opanowane klęski
Rozwój personelu i sprzętu
Odblokowane miasta
Czas gry
Sezon: poziom {0} / {1}
Koniec sezonu za
Nasza firma
Firmy rywali są fikcyjne
Kup za klejnoty
Środki: {0}
Zakończ badanie od razu
Zakończ prace od razu
Zakończ wyjazd od razu
Klejnoty i karnety
Zakup testowy
Posiadane
Przywróć zakupy
To test deweloperski. Prawdziwe pieniądze nie są pobierane
Klejnoty: {0}
Usuń reklamy
Usuwa reklamy pełnoekranowe po przywróceniu
Karnet sezonowy
Odblokowuje dodatkowe nagrody tego sezonu
Reklama testowa
To ekran testowy, a nie prawdziwa reklama
Obejrzyj reklamę po bonus
Obecne miasto
Jedź
Wymagane gwiazdki: {1} w mieście {0}
Wonju
Hanseong
Muzyka
Pokaż wydajność
Zezwól na zbieranie danych o użyciu
Zapisz teraz
Kopiuj kod zapisu
Wklej kod zapisu
Obecny postęp zostanie zastąpiony skopiowanym kodem zapisu. Kontynuować?
Zapłata za prace
Nagroda za reklamę
Teraz niedostępne
Za mało środków
Badanie ukończone: {0}
Nie udało się wczytać reklamy
Przetarg wygrany
Przetarg przegrany
Usuwanie skutków klęski zakończone
Zakup nie został ukończony
Zakup ukończony
Przywrócono zakupy: {0}
Zapisano
Skopiowano kod zapisu
Kod zapisu jest nieprawidłowy
Wczytano zapis
Podłącz też pozostałe domy
Dotknij {0}, aby rozświetlić okolicę
Dotknij {0}, aby pojechać do pierwszej dzielnicy
Pierwsze przywrócenie ukończone
Przywrócone dzielnice dają przychód ze sprzedaży energii. Przeznacz go na personel, sprzęt i elektrownie
Ulica Targowa
Zasil sklepy dużym transformatorem i grubym przewodem
Las Bloków
Rozdziel bloki między dwie linie zasilające według mocy
Linia Pierścieniowa
Odłącz uszkodzony odcinek i zasil z drugiej linii
Szpital Ogólny
Najpierw zasil szpital, straż pożarną i policję
Strefa Przemysłowa
Linii średniego napięcia jest mało. Najpierw podłącz fabrykę i magazyn
Blackout w Centrum
Trzy linie zasilające, jedna awaria. Poprowadź linię przez aleję
"""

V2["ms"] = """
Tenaga
Misi
Kedai
Peta dunia
Kutip
Ringkasan
Kakitangan
Peralatan
Penyelidikan
Tender
Imbangan sejam
Reputasi
Jualan elektrik
Jualan lebihan elektrik
Belian elektrik
Bahan api
Gaji
Untung bersih
Perlu tahap syarikat {0}
Pekerja talian
Jurutera elektrik
Pengurus tapak
Operator grid
Trak bakul
Peralatan tarik kabel
Dron pemeriksaan
Kamera terma
Trak penjana bergerak
Kos wayar
Kos peralatan
Kos pembaikan
Kos talian voltan tinggi
Ganjaran pemulihan
Pendapatan jualan elektrik
Had masa
Masa tindak balas
Pengalaman
Pendapatan semasa tiada +{0} jam
Keluaran solar
Keluaran angin
Membuka storan tenaga
Wayar rendah kehilangan
Reka bentuk peralatan piawai
Meter pintar
Sel solar cekap tinggi
Bilah angin besar
Teknologi storan tenaga
Automasi pengagihan
Pembinaan voltan tinggi
Sedang berjalan
Siap
Perlu dahulu: {0}
Pendekkan {0} min
Kerja sedang berjalan
Tiada
Harga tender
Kutip bayaran
Tender dibuka
Tender baharu dalam
Harga anggaran
Kos kerja
Peluang menang
Pemeriksaan berkala talian pengagihan
Penggantian lampu jalan
Naik taraf elektrik sekolah
Talian bawah tanah
Sambungan elektrik kilang
Pembesaran pencawang
Grid
Loji janakuasa
Jana sendiri
Bahagian tenaga boleh baharu
Berbekalan
Terputus bekalan
Terputus akibat bencana
Loji solar
Loji angin
Loji terma
Loji hidro
Storan tenaga
Tapak loji kosong
Tapak tepi sungai
Boleh baharu
Guna bahan api
Menaikkan keluaran tenaga boleh baharu 25%
Keluaran (kW)
Lihat lokasi
Perobohan hanya memulangkan {0}. Robohkan?
Bangunan wajib
Bangunan pilihan
Rumah
Rumah desa
Rumah pangsa rendah
Pangsapuri
Pangsapuri tinggi
Kedai serbaneka
Deretan kedai
Pasar raya besar
Bangunan pejabat
Hotel
Sekolah
Hospital Besar
Balai bomba
Balai polis
Stesen kereta api
Kilang
Gudang logistik
Pengubah sangat besar
Taufan
Salji lebat
Banjir
Gempa bumi
Kebakaran hutan
Gelombang haba
Bertindak
{0} terputus bekalan. Pendapatan kawasan ini terhenti sehingga dipulihkan
Tindakan kecemasan
Baiki sendiri
Pasukan sedang bekerja
Misi harian
Pencapaian
Musim
Statistik
Kedudukan
Peringkat dipulihkan
Bintang dikumpul
Bangunan diterangi
Wayar dipasang (m)
Wang daripada pemulihan
Pendapatan elektrik dikutip
Kerja disiapkan
Tender dimenangi
Penyelidikan disiapkan
Loji dibina
Bencana ditangani
Naik taraf kakitangan dan peralatan
Bandar dibuka
Masa bermain
Musim: tahap {0} / {1}
Musim tamat dalam
Syarikat kita
Syarikat pesaing adalah rekaan
Beli dengan permata
Dana {0}
Siapkan penyelidikan sekarang
Siapkan kerja sekarang
Siapkan tindakan sekarang
Permata dan pas
Belian ujian
Dimiliki
Pulihkan belian
Ini ujian pembangunan. Tiada wang sebenar dicaj
{0} permata
Buang iklan
Membuang iklan skrin penuh selepas pemulihan
Pas musim
Membuka ganjaran tambahan musim ini
Iklan ujian
Ini skrin ujian, bukan iklan sebenar
Tonton iklan untuk bonus
Bandar semasa
Pergi
Perlu {1} bintang di {0}
Wonju
Hanseong
Muzik
Papar prestasi
Benarkan pengumpulan data penggunaan
Simpan sekarang
Salin kod simpanan
Tampal kod simpanan
Kemajuan semasa akan diganti dengan kod simpanan yang disalin. Teruskan?
Bayaran kerja
Ganjaran iklan
Tidak boleh dilakukan sekarang
Dana tidak cukup
Penyelidikan siap: {0}
Iklan gagal dimuatkan
Tender dimenangi
Tender tidak dimenangi
Pembaikan bencana selesai
Belian tidak selesai
Belian berjaya
{0} belian dipulihkan
Disimpan
Kod simpanan disalin
Kod simpanan tidak sah
Data simpanan dimuatkan
Sambungkan juga rumah yang lain
Ketik {0} untuk menerangi kejiranan
Ketik {0} untuk ke kawasan pertama
Pemulihan pertama selesai
Kawasan yang dipulihkan menjana pendapatan jualan elektrik. Gunakannya untuk melatih kakitangan, menaik taraf peralatan dan membina loji
Jalan Pasar
Bekalkan kedai dengan pengubah besar dan wayar tebal
Hutan Pangsapuri
Bahagikan pangsapuri kepada dua penyuap mengikut kapasiti
Penyuap Gelang
Asingkan bahagian rosak dan bekalkan dari penyuap sebelah
Hospital Besar
Pulihkan hospital, bomba dan polis dahulu
Kawasan Perindustrian
Talian voltan tinggi terhad. Sambungkan kilang dan gudang dahulu
Gangguan Pusat Bandar
Tiga penyuap, satu kerosakan. Tarik talian ke seberang jalan besar
"""

V2["fil"] = """
Kuryente
Mga Misyon
Tindahan
Mapa ng mundo
Kunin
Buod
Mga tauhan
Kagamitan
Pananaliksik
Mga bidding
Balanse kada oras
Reputasyon
Benta ng kuryente
Benta ng sobrang kuryente
Bili ng kuryente
Gasolina
Mga sahod
Netong kita
Kailangan ang antas {0} ng kumpanya
Mga lineman
Mga inhinyerong elektrikal
Mga site manager
Mga operator ng grid
Bucket truck
Kagamitan sa paglalatag ng kable
Drone na pang-inspeksyon
Thermal camera
Mobile generator truck
Gastos sa kawad
Gastos sa kagamitan
Gastos sa pagkukumpuni
Gastos sa linyang mataas na boltahe
Gantimpala sa pagbabalik ng kuryente
Kita sa benta ng kuryente
Limitasyon sa oras
Oras ng pagresponde
Karanasan
Kita habang wala +{0} oras
Produksyon ng solar
Produksyon ng hangin
Nagbubukas ng imbakan ng enerhiya
Kawad na mababa ang tagas
Karaniwang disenyo ng kagamitan
Mga smart meter
Solar cell na mataas ang episyensya
Malalaking talim ng windmill
Teknolohiya ng imbakan ng enerhiya
Awtomasyon ng distribusyon
Konstruksyong mataas na boltahe
Isinasagawa
Tapos
Kailangan muna: {0}
Bawasan ng {0} min
Mga ginagawang proyekto
Wala
Halaga ng kontrata
Kunin ang bayad
Mga bukas na bidding
Bagong bidding sa loob ng
Tinatayang halaga
Gastos sa proyekto
Tsansang manalo
Regular na inspeksyon ng mga linya
Pagpapalit ng mga ilaw sa kalye
Pagpapaayos ng kuryente ng paaralan
Paglilipat ng linya sa ilalim ng lupa
Koneksyon ng kuryente ng pabrika
Pagpapalawak ng substation
Grid
Mga planta
Sariling produksyon
Bahagi ng renewable
May kuryente
Walang kuryente
Brownout dahil sa sakuna
Plantang solar
Plantang hangin
Plantang thermal
Plantang hydro
Imbakan ng enerhiya
Bakanteng lote para sa planta
Lote sa tabing-ilog
Renewable
Gumagamit ng gasolina
Pinapataas ng 25% ang produksyon ng renewable
Produksyon (kW)
Ipakita ang lokasyon
{0} lang ang ibabalik kapag giniba. Gibain?
Gusaling kailangang ibalik
Opsyonal na gusali
Bahay
Bahay sa probinsiya
Mababang paupahan
Apartment
Mataas na apartment
Convenience store
Mga tindahan
Hypermarket
Gusaling pang-opisina
Hotel
Paaralan
Pangkalahatang Ospital
Istasyon ng bumbero
Istasyon ng pulis
Istasyon ng tren
Pabrika
Bodega ng lohistika
Napakalaking transpormer
Bagyo
Malakas na niyebe
Baha
Lindol
Sunog sa gubat
Matinding init
Tumugon
Nawalan ng kuryente ang {0}. Hihinto ang kita nito hanggang maibalik
Emergency na pagresponde
Ako ang mag-aayos
Nagtatrabaho ang pangkat
Mga misyon ngayong araw
Mga tagumpay
Season
Estadistika
Ranggo
Mga yugtong naibalik
Mga bituing nakuha
Mga gusaling nailawan
Kawad na naikabit (m)
Perang kinita sa pagbabalik
Kitang nakuha sa kuryente
Mga proyektong natapos
Mga bidding na napanalunan
Mga pananaliksik na natapos
Mga plantang naitayo
Mga sakunang nalutas
Pag-upgrade ng tauhan at kagamitan
Mga lungsod na nabuksan
Oras ng paglalaro
Season: antas {0} / {1}
Matatapos ang season sa
Ang ating kumpanya
Kathang-isip ang mga karibal na kumpanya
Bumili gamit ang hiyas
{0} na pondo
Tapusin agad ang pananaliksik
Tapusin agad ang mga proyekto
Tapusin agad ang pagresponde
Mga hiyas at pass
Pagsubok na pagbili
Pag-aari na
Ibalik ang mga binili
Pagsubok ito para sa development. Walang totoong perang sisingilin
{0} hiyas
Alisin ang mga ad
Inaalis ang mga full-screen na ad pagkatapos ng pagbabalik ng kuryente
Season pass
Nagbubukas ng dagdag na gantimpala ngayong season
Pagsubok na ad
Pagsubok na screen ito, hindi totoong ad
Manood ng ad para sa bonus
Kasalukuyang lungsod
Pumunta
Kailangan ng {1} bituin sa {0}
Wonju
Hanseong
Musika
Ipakita ang performance
Payagan ang pagkolekta ng datos ng paggamit
I-save ngayon
Kopyahin ang save code
I-paste ang save code
Papalitan ng kinopyang save code ang kasalukuyan mong progreso. Ituloy?
Bayad sa proyekto
Gantimpala sa ad
Hindi magagawa ngayon
Kulang ang pondo
Tapos na ang pananaliksik: {0}
Hindi na-load ang ad
Nanalo ka sa bidding
Hindi ka nanalo sa bidding
Tapos na ang pagkukumpuni sa sakuna
Hindi natapos ang pagbili
Nabili na
Naibalik ang {0} binili
Na-save
Nakopya ang save code
Hindi wasto ang save code
Na-load ang save data
Ikabit din ang iba pang bahay
I-tap ang {0} para magkailaw ang komunidad
I-tap ang {0} para pumunta sa unang distrito
Tapos ang unang pagbabalik ng kuryente
Kumikita sa benta ng kuryente ang mga distritong naibalik. Gamitin ito sa pagsasanay ng tauhan, pag-upgrade ng kagamitan at pagtatayo ng planta
Kalye ng Palengke
Suplayan ang mga tindahan gamit ang malaking transpormer at makapal na kawad
Gubat ng mga Apartment
Hatiin ang mga apartment sa dalawang feeder ayon sa kapasidad
Paikot na Feeder
Ihiwalay ang sirang bahagi at suplayan mula sa kabilang feeder
Pangkalahatang Ospital
Unahin ang ospital, bumbero at pulis
Sonang Industriyal
Kaunti ang linyang mataas na boltahe. Unahin ang pabrika at bodega
Brownout sa Sentro
Tatlong feeder, isang sira. Hilahin ang linya sa kabila ng abenida
"""
