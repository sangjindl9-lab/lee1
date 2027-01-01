"""20개 언어팩 생성기.

번역 원문은 아래 표(한 줄에 '키=문장')에 있다. 문장을 고치거나 언어를 추가한 뒤 실행하면
Assets/Localization/Languages/Resources/Languages/<코드>.json 이 만들어진다.
`dotnet run --project DomainTests` 가 누락·변수 불일치·복수형·잘림 위험을 검사한다.

review 값: author = 작성 언어(한국어), machine = 기계번역 초안(원어민 검수 필요),
           terms = 기계번역 초안 + 핵심 전력 용어를 현지 자료와 대조함(원어민 검수는 아직 필요), native = 원어민 검수 완료
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "Assets", "Localization", "Languages", "Resources", "Languages")

KEYS = """app.subtitle title.continue title.new lang.title lang.hint hud.level hud.generation hud.demand mission.title mission.progress
mission.all_done tab.company tab.restore stage.select stage.locked goal.required goal.budget goal.wire goal.optional goal.maxUtil
goal.time goal.noRepair puzzle.exit puzzle.ok puzzle.fail puzzle.restore puzzle.test puzzle.skip status.fault status.overload
status.shortage status.disconnected wire.lv wire.lvh wire.mv eq.install eq.remove eq.pole eq.tx50 eq.tx100
eq.gen100 line.repair line.open line.close line.remove result.success result.fail result.spent result.first result.timeout
result.city result.retry result.next common.on common.off common.cancel common.ok settings.title settings.version settings.language
settings.sfx settings.ambient settings.haptics settings.graphics settings.reduce_motion settings.rotate90 settings.save settings.delete settings.delete_confirm settings.privacy
settings.support gfx.auto gfx.low gfx.medium gfx.high gfx.ultra privacy.body support.body company.title company.tier1
company.tier2 company.tier3 company.tier4 company.tier5 company.tier6 company.income company.ledger company.empty ledger.contract ledger.daily
ledger.offline daily.title daily.day daily.claim offline.title save.recovered err.TooLong err.LevelMismatch err.LoadAlreadyConnected err.NoBudget
err.NoStock err.Duplicate err.NotEquipped err.FixedCannotRemove err.HasLines err.NotAllowed err.Other hint.drag hint.test hint.span
hint.pole hint.slot hint.capacity hint.wire hint.mv hint.transformer hint.fault hint.switch hint.priority hint.optional
hint.shortage hint.generator hint.time hint.feeder stage.wonju-01.title stage.wonju-01.brief stage.wonju-02.title stage.wonju-02.brief stage.wonju-03.title stage.wonju-03.brief
stage.wonju-04.title stage.wonju-04.brief stage.wonju-05.title stage.wonju-05.brief stage.wonju-06.title stage.wonju-06.brief stage.wonju-07.title stage.wonju-07.brief stage.wonju-08.title stage.wonju-08.brief
stage.wonju-09.title stage.wonju-09.brief stage.wonju-10.title stage.wonju-10.brief""".split()

LANGS = {}


def lang(code, name, english, review, plural, text, rtl=False):
    lines = [l for l in text.strip("\n").split("\n")]
    assert len(lines) == len(KEYS), "%s: %d줄 (기대 %d)" % (code, len(lines), len(KEYS))
    strings = dict(zip(KEYS, lines))
    strings["result.buildings"] = plural
    LANGS[code] = {"meta": {"code": code, "name": name, "english": english, "rtl": rtl, "review": review}, "strings": strings}


lang("ko", "한국어", "Korean", "author", {"other": "건물 {n}곳에 불이 들어왔습니다"}, """
정전된 도시에 다시 불을 켜라
이어하기
새 게임
언어 선택
설정에서 언제든 바꿀 수 있습니다
Lv.{0}
공급
수요
현재 임무
복구 진행률
모든 구역 복구 완료
경영
복구 출동
복구할 구역
앞 구역을 먼저 복구하세요
필수 건물 모두 복구
지출 {0} 이하
전선 {0}m 이하
선택 건물까지 모두 복구
설비 이용률 {0} 이하
{0}초 안에 복구
수리 없이 복구
복구를 그만두고 도시로 돌아갈까요?
모든 필수 건물에 전기가 공급됩니다
아직 전기가 닿지 않는 곳이 있습니다
전력 투입
공급 테스트
건너뛰기
고장 구간
과부하
공급 부족
미연결
저압선
굵은 저압선
특고압선
설비 설치
철거
전주
변압기
대형 변압기
비상발전기
선로 수리 ({0})
개폐기 열기
개폐기 닫기
전선 철거
복구 완료
복구 실패
지출
첫 복구 보너스
제한 시간을 넘겼습니다
도시로
다시 도전
다음 구역
켜짐
꺼짐
취소
확인
설정
버전 {0}
언어
효과음
환경음
진동
그래픽 품질
모션 줄이기
90도 단위 회전
저장 데이터
삭제
진행 상황이 모두 지워집니다. 계속할까요?
개인정보 및 이용약관
고객지원
자동
낮음
보통
높음
최고
이 버전은 개인정보를 수집하지 않으며, 게임 진행 상황은 이 기기에만 저장됩니다. 광고와 결제 기능은 아직 들어 있지 않습니다.
문의: {0}
회사 경영
개인 전기 수리업체
소규모 전기공사업체
지역 전력회사
대형 전력 인프라 기업
국가 에너지 기업
글로벌 에너지 그룹
시간당 전력 판매 수익
최근 수입·지출
아직 기록이 없습니다
공사대금
출석 보상
전력 판매 수익
출석 보상
{0}일차
받기
자리를 비운 동안 쌓인 전력 판매 수익
저장 파일이 손상되어 백업에서 복구했습니다
너무 멉니다. 전주를 거쳐 이으세요
이 설비에는 그 전압의 전선을 걸 수 없습니다
건물 인입선은 하나만 걸 수 있습니다
예산이 부족합니다
전선이 부족합니다
이미 연결된 구간입니다
먼저 이 자리에 설비를 설치하세요
기존 설비는 철거할 수 없습니다
걸린 전선을 먼저 철거하세요
이 구역에서는 쓸 수 없습니다
할 수 없는 작업입니다
변압기에서 집까지 손가락으로 끌어 전선을 이으세요
다 이었으면 공급 테스트를 눌러 확인하세요
저압선은 40m까지만 갑니다. 먼 집은 전주를 거쳐 가세요
전주끼리 먼저 잇고, 전주에서 집으로 내리세요
노란 자리를 눌러 전주를 세울 수 있습니다
변압기마다 용량이 있습니다. 부하를 나눠 연결하세요
전선이 한정되어 있습니다. 가장 짧은 길을 찾으세요
간선에서 특고압선을 끌어오세요. 큰 건물은 특고압을 직접 받습니다
노란 자리에 변압기를 세우면 저압선을 낼 수 있습니다
고장 난 선로가 붙어 있으면 그 구간 전체가 차단됩니다
선로 위 개폐기를 눌러 열고 닫을 수 있습니다
경찰서·소방서·병원 같은 필수 건물이 먼저입니다
선택 건물까지 살리면 별을 더 받습니다
간선 용량이 모자랍니다. 다른 전원을 찾으세요
비상발전기는 저압 전원입니다. 가까운 건물을 직접 맡기세요
제한 시간이 있습니다. 서두르세요
간선마다 용량이 다릅니다. 가까운 전주가 늘 정답은 아닙니다
첫 복구
주택 세 채에 전기를 넣으세요
골목길
멀리 있는 집까지 전주를 거쳐 이으세요
외딴 전원주택
전주를 세워 산자락 집들을 연결하세요
빌라촌
변압기 두 대에 부하를 나누세요
남쪽 마을
모자란 전선으로 마을 전체를 이으세요
신축 단지
특고압을 끌어와 변압기를 새로 세우세요
학교 앞 고장
고장 구간을 떼어 내고 예비 선로로 돌리세요
공공기관 거리
경찰서와 소방서부터 살리세요
종합병원
비상발전기로 병원 주변을 복구하세요
도심
간선 두 개에 큰 건물을 나눠 맡기세요
""")

lang("en", "English", "English", "terms", {"one": "{n} building has power again", "other": "{n} buildings have power again"}, """
Bring the lights back to a city gone dark
Continue
New Game
Language
You can change this anytime in Settings
Lv.{0}
Supply
Demand
Current Mission
Restoration Progress
All districts restored
Company
Restore
Districts to Restore
Restore the previous district first
Restore all required buildings
Spend {0} or less
Use {0} m of wire or less
Restore the optional buildings too
Keep equipment load at {0} or below
Restore within {0} seconds
Restore without repairs
Stop the restoration and return to the city?
All required buildings are supplied
Some buildings still have no power
Power On
Test Supply
Skip
Faulted section
Overload
Supply shortage
Not connected
Low-voltage line
Heavy low-voltage line
High-voltage line
Install Equipment
Remove
Utility pole
Transformer
Large transformer
Emergency generator
Repair line ({0})
Open switch
Close switch
Remove wire
Power Restored
Restoration Failed
Spent
First restoration bonus
Time limit exceeded
City
Retry
Next District
On
Off
Cancel
OK
Settings
Version {0}
Language
Sound effects
Ambience
Vibration
Graphics quality
Reduce motion
Rotate in 90° steps
Save data
Delete
All progress will be erased. Continue?
Privacy & Terms
Support
Auto
Low
Medium
High
Ultra
This version does not collect personal data. Game progress is stored only on this device. Ads and purchases are not included yet.
Contact: {0}
Company
Solo electrical repair shop
Small electrical contractor
Regional power company
Major power infrastructure firm
National energy corporation
Global energy group
Hourly power sales income
Recent income and spending
No records yet
Contract payment
Daily reward
Power sales income
Daily Reward
Day {0}
Claim
Power sales income earned while you were away
The save file was damaged and has been restored from backup
Too far. Route it through a pole
This equipment cannot take a wire of that voltage
A building can have only one service line
Not enough budget
Not enough wire
These are already connected
Install equipment on this spot first
Existing equipment cannot be removed
Remove the attached wires first
Not available in this district
That action is not possible
Drag from the transformer to a house to run a wire
When everything is connected, tap Test Supply
Low-voltage wire reaches only 40 m. Go through a pole for distant houses
Link the poles first, then drop lines to the houses
Tap a yellow spot to set up a pole
Every transformer has a capacity. Split the load between them
Wire is limited. Find the shortest route
Pull a high-voltage line from the feeder. Large buildings take high voltage directly
Set a transformer on a yellow spot to run low-voltage lines
A faulted line trips the whole section it is attached to
Tap a switch on a line to open or close it
Police, fire stations and hospitals come first
Restore the optional buildings for extra stars
The feeder is out of capacity. Find another source
The generator is a low-voltage source. Feed nearby buildings directly
There is a time limit. Hurry
Feeders have different capacities. The nearest pole is not always right
First Restoration
Bring power to three houses
Back Alley
Reach the far houses by way of the poles
Remote Country Homes
Raise poles to connect the hillside homes
Villa Block
Split the load between two transformers
South Village
Connect the whole village with limited wire
New Housing Complex
Pull in high voltage and set up new transformers
Fault by the School
Isolate the faulted section and reroute through the tie line
Civic Street
Restore the police and fire stations first
General Hospital
Use the emergency generator to restore the hospital area
Downtown
Share the large buildings between two feeders
""")

lang("ja", "日本語", "Japanese", "terms", {"other": "{n}棟の建物に明かりが戻りました"}, """
停電した街に、もう一度明かりを
つづきから
はじめから
言語の選択
設定からいつでも変更できます
Lv.{0}
供給
需要
現在の任務
復旧の進み具合
すべての地区を復旧しました
経営
復旧に出動
復旧する地区
前の地区を先に復旧してください
必須の建物をすべて復旧
支出 {0} 以下
電線 {0}m 以下
任意の建物もすべて復旧
設備の利用率 {0} 以下
{0}秒以内に復旧
修理せずに復旧
復旧をやめて街に戻りますか?
必須の建物すべてに電気が届きます
まだ電気が届かない場所があります
送電開始
供給テスト
スキップ
故障区間
過負荷
供給不足
未接続
低圧線
太い低圧線
高圧線
設備を設置
撤去
電柱
変圧器
大型変圧器
非常用発電機
線路を修理 ({0})
開閉器を開く
開閉器を閉じる
電線を撤去
復旧完了
復旧失敗
支出
初回復旧ボーナス
制限時間を過ぎました
街へ
もう一度
次の地区
オン
オフ
キャンセル
OK
設定
バージョン {0}
言語
効果音
環境音
振動
グラフィック品質
動きを減らす
90度ずつ回転
セーブデータ
削除
進行状況がすべて消えます。続けますか?
プライバシーと利用規約
サポート
自動
低
中
高
最高
このバージョンは個人情報を収集しません。進行状況はこの端末にのみ保存されます。広告と課金はまだ含まれていません。
お問い合わせ: {0}
会社経営
個人の電気修理店
小規模な電気工事会社
地域の電力会社
大手電力インフラ企業
国家エネルギー企業
グローバルエネルギーグループ
1時間あたりの売電収益
最近の収入と支出
まだ記録がありません
工事代金
ログインボーナス
売電収益
ログインボーナス
{0}日目
受け取る
留守のあいだにたまった売電収益
セーブデータが壊れていたため、バックアップから復元しました
遠すぎます。電柱を経由してください
この設備にはその電圧の電線をつなげません
建物の引込線は1本だけです
予算が足りません
電線が足りません
すでにつながっています
先にこの場所へ設備を設置してください
既存の設備は撤去できません
先につながっている電線を撤去してください
この地区では使えません
その操作はできません
変圧器から家まで指でなぞって電線をつなぎます
つなぎ終えたら供給テストで確かめましょう
低圧線は40mまで。遠い家は電柱を経由します
先に電柱どうしをつなぎ、電柱から家へ引き込みます
黄色い場所をタップすると電柱を立てられます
変圧器には容量があります。負荷を分けてつなぎましょう
電線には限りがあります。いちばん短い道を探しましょう
幹線から高圧線を引きます。大きな建物は高圧を直接受けます
黄色い場所に変圧器を立てると低圧線を出せます
故障した線路がつながっていると、その区間全体が遮断されます
線路の開閉器をタップして開閉できます
警察署・消防署・病院などの必須の建物が先です
任意の建物まで復旧すると星が増えます
幹線の容量が足りません。別の電源を探しましょう
非常用発電機は低圧の電源です。近くの建物を直接まかせます
制限時間があります。急ぎましょう
幹線ごとに容量が違います。近い電柱が正解とは限りません
はじめての復旧
3軒の家に電気を届けましょう
路地
電柱を経由して遠くの家までつなぎましょう
山あいの家々
電柱を立てて山すその家をつなぎましょう
集合住宅街
2台の変圧器に負荷を分けましょう
南の集落
限られた電線で集落全体をつなぎましょう
新しい団地
高圧線を引いて変圧器を新設しましょう
学校前の故障
故障区間を切り離し、予備の線路に切り替えましょう
官公庁通り
警察署と消防署から復旧しましょう
総合病院
非常用発電機で病院のまわりを復旧しましょう
都心
2本の幹線に大きな建物を振り分けましょう
""")

lang("zh-Hans", "简体中文", "Chinese (Simplified)", "terms", {"other": "{n} 栋建筑恢复了供电"}, """
让停电的城市重新亮起来
继续游戏
新游戏
选择语言
可随时在设置中更改
Lv.{0}
供电
需求
当前任务
恢复进度
所有区域已恢复供电
经营
出发抢修
待恢复区域
请先恢复前一个区域
恢复所有必需建筑
支出不超过 {0}
电线不超过 {0} 米
连可选建筑也全部恢复
设备负载率不超过 {0}
在 {0} 秒内恢复
不修理完成恢复
要放弃抢修并返回城市吗?
所有必需建筑均已获得供电
仍有地方没有通电
合闸送电
供电测试
跳过
故障区段
过载
供电不足
未连接
低压线
粗低压线
高压线
安装设备
拆除
电线杆
变压器
大型变压器
应急发电机
修理线路 ({0})
断开开关
闭合开关
拆除电线
恢复完成
恢复失败
支出
首次恢复奖励
已超过时间限制
回到城市
再试一次
下一个区域
开
关
取消
确定
设置
版本 {0}
语言
音效
环境音
振动
画质
减少动态效果
按 90 度旋转
存档数据
删除
所有进度都将被清除。要继续吗?
隐私与使用条款
客户支持
自动
低
中
高
极高
此版本不收集个人信息,游戏进度仅保存在本设备上。目前尚未包含广告和内购功能。
联系方式: {0}
公司经营
个体电器维修店
小型电气工程公司
地区电力公司
大型电力基础设施企业
国家能源企业
全球能源集团
每小时售电收益
最近的收入与支出
暂无记录
工程款
签到奖励
售电收益
签到奖励
第 {0} 天
领取
离开期间累积的售电收益
存档已损坏,已从备份中恢复
太远了,请经过电线杆连接
该设备不能接这种电压的电线
每栋建筑只能接一条进户线
预算不足
电线不足
这一段已经连接
请先在这个位置安装设备
原有设备不能拆除
请先拆除连接的电线
本区域无法使用
无法执行该操作
用手指从变压器拖到房屋来接电线
全部接好后,点击供电测试进行确认
低压线最远 40 米,远处的房屋要经过电线杆
先把电线杆连起来,再从电线杆接到房屋
点击黄色位置可以立电线杆
每台变压器都有容量,请把负荷分开连接
电线有限,请找出最短的路线
从干线引出高压线,大型建筑直接接高压
在黄色位置安装变压器后即可引出低压线
带故障的线路会使整个区段跳闸
点击线路上的开关可以断开或闭合
警察局、消防站、医院等必需建筑优先
连可选建筑也恢复可获得更多星星
干线容量不足,请寻找其他电源
应急发电机是低压电源,直接给附近建筑供电
有时间限制,请抓紧
每条干线容量不同,最近的电线杆不一定最合适
第一次抢修
给三户住宅送上电
小巷
经过电线杆把远处的房屋接上
偏远的乡间住宅
立起电线杆,连接山脚下的住宅
多层住宅区
把负荷分给两台变压器
南边的村子
用有限的电线连通整个村子
新建小区
引入高压线并新装变压器
学校前的故障
隔离故障区段,改由备用线路供电
公共机构街
先恢复警察局和消防站
综合医院
用应急发电机恢复医院周边
市中心
把大型建筑分给两条干线
""")

lang("zh-Hant", "繁體中文", "Chinese (Traditional)", "machine", {"other": "{n} 棟建築恢復了供電"}, """
讓停電的城市重新亮起來
繼續遊戲
新遊戲
選擇語言
可隨時在設定中變更
Lv.{0}
供電
需求
目前任務
復電進度
所有區域皆已復電
經營
出發搶修
待復電區域
請先讓前一個區域復電
讓所有必要建築復電
支出不超過 {0}
電線不超過 {0} 公尺
連選擇性建築也全部復電
設備負載率不超過 {0}
在 {0} 秒內復電
不修理完成復電
要放棄搶修並返回城市嗎?
所有必要建築皆已獲得供電
仍有地方尚未通電
投入送電
供電測試
略過
故障區段
過載
供電不足
未連接
低壓線
粗低壓線
高壓線
安裝設備
拆除
電線桿
變壓器
大型變壓器
緊急發電機
修理線路 ({0})
切開開關
投入開關
拆除電線
復電完成
復電失敗
支出
首次復電獎勵
已超過時間限制
回到城市
再試一次
下一個區域
開
關
取消
確定
設定
版本 {0}
語言
音效
環境音
震動
畫質
減少動態效果
以 90 度旋轉
存檔資料
刪除
所有進度都會被清除。要繼續嗎?
隱私權與使用條款
客戶支援
自動
低
中
高
極高
此版本不會蒐集個人資料,遊戲進度只儲存在這部裝置上。目前尚未包含廣告與內購功能。
聯絡方式: {0}
公司經營
個人電器維修行
小型電氣工程行
地區電力公司
大型電力基礎設施企業
國家能源企業
全球能源集團
每小時售電收益
最近的收入與支出
尚無紀錄
工程款
簽到獎勵
售電收益
簽到獎勵
第 {0} 天
領取
離開期間累積的售電收益
存檔已損毀,已從備份還原
太遠了,請經過電線桿連接
這項設備不能接這種電壓的電線
每棟建築只能接一條引入線
預算不足
電線不足
這一段已經連接
請先在這個位置安裝設備
原有設備不能拆除
請先拆除連接的電線
本區域無法使用
無法執行這項操作
用手指從變壓器拖到房屋來接電線
全部接好後,點選供電測試加以確認
低壓線最遠 40 公尺,遠處的房屋要經過電線桿
先把電線桿連起來,再從電線桿接到房屋
點選黃色位置可以立電線桿
每台變壓器都有容量,請把負載分開連接
電線有限,請找出最短的路線
從幹線引出高壓線,大型建築直接接高壓
在黃色位置安裝變壓器後即可引出低壓線
帶故障的線路會讓整個區段跳脫
點選線路上的開關可以切開或投入
警察局、消防隊、醫院等必要建築優先
連選擇性建築也復電可獲得更多星星
幹線容量不足,請尋找其他電源
緊急發電機是低壓電源,直接供電給附近建築
有時間限制,請把握時間
每條幹線容量不同,最近的電線桿不一定最合適
第一次搶修
為三戶住宅送上電
小巷
經過電線桿把遠處的房屋接上
偏遠的鄉間住宅
立起電線桿,連接山腳下的住宅
公寓住宅區
把負載分給兩台變壓器
南邊的村落
用有限的電線連通整個村落
新建社區
引入高壓線並新裝變壓器
學校前的故障
隔離故障區段,改由備用線路供電
公共機關街
先讓警察局和消防隊復電
綜合醫院
用緊急發電機讓醫院周邊復電
市中心
把大型建築分給兩條幹線
""")

lang("es", "Español", "Spanish", "terms", {"one": "{n} edificio vuelve a tener luz", "other": "{n} edificios vuelven a tener luz"}, """
Devuelve la luz a una ciudad a oscuras
Continuar
Nueva partida
Idioma
Puedes cambiarlo cuando quieras en Ajustes
Nv.{0}
Suministro
Demanda
Misión actual
Progreso de restauración
Todos los distritos restaurados
Empresa
Restaurar
Distritos por restaurar
Restaura primero el distrito anterior
Restaura todos los edificios obligatorios
Gasta {0} o menos
Usa {0} m de cable o menos
Restaura también los edificios opcionales
Mantén la carga de los equipos en {0} o menos
Restaura en {0} segundos
Restaura sin reparaciones
¿Abandonar la restauración y volver a la ciudad?
Todos los edificios obligatorios reciben suministro
Todavía hay edificios sin electricidad
Conectar
Probar suministro
Omitir
Tramo averiado
Sobrecarga
Suministro insuficiente
Sin conexión
Línea de baja tensión
Línea gruesa de baja tensión
Línea de media tensión
Instalar equipo
Retirar
Poste
Transformador
Transformador grande
Generador de emergencia
Reparar línea ({0})
Abrir interruptor
Cerrar interruptor
Retirar cable
Suministro restaurado
Restauración fallida
Gasto
Bonificación por primera restauración
Se agotó el tiempo
Ciudad
Reintentar
Siguiente distrito
Sí
No
Cancelar
Aceptar
Ajustes
Versión {0}
Idioma
Efectos de sonido
Sonido ambiente
Vibración
Calidad gráfica
Reducir movimiento
Girar en pasos de 90°
Datos guardados
Borrar
Se borrará todo el progreso. ¿Continuar?
Privacidad y condiciones
Soporte
Automática
Baja
Media
Alta
Ultra
Esta versión no recopila datos personales. El progreso se guarda solo en este dispositivo. Aún no incluye anuncios ni compras.
Contacto: {0}
Empresa
Taller eléctrico individual
Pequeña contratista eléctrica
Compañía eléctrica regional
Gran empresa de infraestructura eléctrica
Corporación energética nacional
Grupo energético global
Ingresos por venta de energía por hora
Ingresos y gastos recientes
Aún no hay registros
Pago de obra
Recompensa diaria
Ingresos por venta de energía
Recompensa diaria
Día {0}
Recoger
Ingresos por venta de energía acumulados en tu ausencia
El archivo guardado estaba dañado y se restauró desde la copia de seguridad
Demasiado lejos. Pasa por un poste
Este equipo no admite un cable de esa tensión
Cada edificio admite una sola acometida
Presupuesto insuficiente
No queda cable suficiente
Ya están conectados
Instala primero un equipo en este punto
El equipo existente no se puede retirar
Retira primero los cables conectados
No disponible en este distrito
Esa acción no es posible
Arrastra desde el transformador hasta una casa para tender un cable
Cuando todo esté conectado, pulsa Probar suministro
El cable de baja tensión alcanza 40 m. Usa un poste para las casas lejanas
Une primero los postes y luego baja las líneas a las casas
Pulsa un punto amarillo para levantar un poste
Cada transformador tiene una capacidad. Reparte la carga
El cable es limitado. Busca la ruta más corta
Trae una línea de media tensión desde el alimentador. Los edificios grandes la reciben directamente
Coloca un transformador en un punto amarillo para sacar líneas de baja tensión
Una línea averiada desconecta todo el tramo al que está unida
Pulsa el interruptor de una línea para abrirlo o cerrarlo
Policía, bomberos y hospitales van primero
Restaura los edificios opcionales para ganar más estrellas
El alimentador no da más de sí. Busca otra fuente
El generador es una fuente de baja tensión. Alimenta directamente los edificios cercanos
Hay un límite de tiempo. Date prisa
Cada alimentador tiene su capacidad. El poste más cercano no siempre es el correcto
Primera restauración
Lleva electricidad a tres casas
El callejón
Llega a las casas lejanas pasando por los postes
Casas de campo apartadas
Levanta postes para conectar las casas de la ladera
Barrio de apartamentos
Reparte la carga entre dos transformadores
Pueblo del sur
Conecta todo el pueblo con el cable disponible
Urbanización nueva
Trae media tensión e instala transformadores nuevos
Avería junto a la escuela
Aísla el tramo averiado y desvía por la línea de reserva
Calle de servicios públicos
Restaura primero la policía y los bomberos
Hospital general
Usa el generador de emergencia para restaurar la zona del hospital
Centro urbano
Reparte los grandes edificios entre dos alimentadores
""")

lang("fr", "Français", "French", "terms", {"one": "{n} bâtiment a retrouvé le courant", "other": "{n} bâtiments ont retrouvé le courant"}, """
Rallumez une ville plongée dans le noir
Continuer
Nouvelle partie
Langue
Modifiable à tout moment dans les réglages
Niv.{0}
Fourniture
Demande
Mission en cours
Avancement du rétablissement
Tous les quartiers sont rétablis
Société
Rétablir
Quartiers à rétablir
Rétablissez d'abord le quartier précédent
Rétablir tous les bâtiments obligatoires
Dépenser {0} au maximum
Utiliser {0} m de câble au maximum
Rétablir aussi les bâtiments facultatifs
Garder la charge des équipements à {0} ou moins
Rétablir en {0} secondes
Rétablir sans réparation
Abandonner le rétablissement et revenir à la ville ?
Tous les bâtiments obligatoires sont alimentés
Certains bâtiments sont encore sans courant
Mettre sous tension
Tester
Passer
Tronçon en défaut
Surcharge
Alimentation insuffisante
Non raccordé
Ligne basse tension
Ligne basse tension renforcée
Ligne haute tension
Installer un équipement
Retirer
Poteau
Transformateur
Grand transformateur
Groupe électrogène
Réparer la ligne ({0})
Ouvrir l'interrupteur
Fermer l'interrupteur
Retirer le câble
Courant rétabli
Échec du rétablissement
Dépense
Bonus de premier rétablissement
Temps écoulé
Ville
Réessayer
Quartier suivant
Oui
Non
Annuler
OK
Réglages
Version {0}
Langue
Effets sonores
Ambiance
Vibrations
Qualité graphique
Réduire les animations
Rotation par pas de 90°
Sauvegarde
Effacer
Toute la progression sera effacée. Continuer ?
Confidentialité et conditions
Assistance
Auto
Basse
Moyenne
Haute
Ultra
Cette version ne collecte aucune donnée personnelle. La progression est enregistrée uniquement sur cet appareil. Publicités et achats ne sont pas encore inclus.
Contact : {0}
Société
Artisan électricien
Petite entreprise d'électricité
Compagnie d'électricité régionale
Grand groupe d'infrastructures électriques
Société nationale d'énergie
Groupe énergétique mondial
Revenus horaires de vente d'électricité
Recettes et dépenses récentes
Aucune écriture pour le moment
Paiement de chantier
Récompense quotidienne
Vente d'électricité
Récompense quotidienne
Jour {0}
Récupérer
Revenus de vente d'électricité accumulés en votre absence
La sauvegarde était endommagée et a été restaurée depuis la copie de secours
Trop loin. Passez par un poteau
Cet équipement n'accepte pas un câble de cette tension
Un bâtiment n'accepte qu'un seul branchement
Budget insuffisant
Câble insuffisant
Ces points sont déjà reliés
Installez d'abord un équipement à cet emplacement
Les équipements existants ne peuvent pas être retirés
Retirez d'abord les câbles raccordés
Indisponible dans ce quartier
Cette action est impossible
Faites glisser du transformateur vers une maison pour tirer un câble
Quand tout est raccordé, touchez Tester
La basse tension ne porte qu'à 40 m. Passez par un poteau pour les maisons éloignées
Reliez d'abord les poteaux, puis descendez vers les maisons
Touchez un emplacement jaune pour dresser un poteau
Chaque transformateur a une capacité. Répartissez la charge
Le câble est limité. Trouvez le chemin le plus court
Tirez une ligne haute tension depuis le départ. Les grands bâtiments la reçoivent directement
Posez un transformateur sur un emplacement jaune pour sortir de la basse tension
Une ligne en défaut fait déclencher tout le tronçon auquel elle est reliée
Touchez l'interrupteur d'une ligne pour l'ouvrir ou le fermer
Police, pompiers et hôpitaux passent en premier
Rétablissez les bâtiments facultatifs pour gagner plus d'étoiles
Le départ est saturé. Cherchez une autre source
Le groupe électrogène est une source basse tension. Alimentez directement les bâtiments voisins
Le temps est limité. Faites vite
Chaque départ a sa capacité. Le poteau le plus proche n'est pas toujours le bon
Premier rétablissement
Alimentez trois maisons
La ruelle
Atteignez les maisons éloignées en passant par les poteaux
Maisons de campagne isolées
Dressez des poteaux pour relier les maisons du coteau
Quartier d'immeubles
Répartissez la charge entre deux transformateurs
Village du sud
Reliez tout le village avec un câble limité
Nouveau lotissement
Amenez la haute tension et posez de nouveaux transformateurs
Défaut devant l'école
Isolez le tronçon en défaut et basculez sur la ligne de secours
Rue des services publics
Rétablissez d'abord la police et les pompiers
Hôpital général
Utilisez le groupe électrogène pour rétablir le secteur de l'hôpital
Centre-ville
Répartissez les grands bâtiments entre deux départs
""")

lang("de", "Deutsch", "German", "terms", {"one": "{n} Gebäude hat wieder Strom", "other": "{n} Gebäude haben wieder Strom"}, """
Bring das Licht in eine dunkle Stadt zurück
Fortsetzen
Neues Spiel
Sprache
Jederzeit in den Einstellungen änderbar
Lv.{0}
Angebot
Bedarf
Aktueller Auftrag
Fortschritt der Versorgung
Alle Bezirke sind wieder versorgt
Firma
Einsatz
Bezirke ohne Strom
Stelle zuerst den vorherigen Bezirk wieder her
Alle Pflichtgebäude versorgen
Höchstens {0} ausgeben
Höchstens {0} m Leitung verwenden
Auch die optionalen Gebäude versorgen
Auslastung der Anlagen höchstens {0}
In {0} Sekunden versorgen
Ohne Reparatur versorgen
Einsatz abbrechen und zur Stadt zurückkehren?
Alle Pflichtgebäude werden versorgt
Einige Gebäude haben noch keinen Strom
Einschalten
Test
Überspringen
Gestörter Abschnitt
Überlast
Zu wenig Leistung
Nicht angeschlossen
Niederspannungsleitung
Starke Niederspannungsleitung
Mittelspannungsleitung
Anlage aufstellen
Abbauen
Mast
Transformator
Großer Transformator
Notstromaggregat
Leitung reparieren ({0})
Schalter öffnen
Schalter schließen
Leitung abbauen
Strom ist wieder da
Einsatz gescheitert
Ausgaben
Bonus für den ersten Erfolg
Zeitlimit überschritten
Stadt
Nochmal
Nächster Bezirk
Ein
Aus
Abbrechen
OK
Einstellungen
Version {0}
Sprache
Soundeffekte
Umgebung
Vibration
Grafikqualität
Bewegung reduzieren
In 90°-Schritten drehen
Spielstand
Löschen
Der gesamte Fortschritt wird gelöscht. Fortfahren?
Datenschutz und Nutzungsbedingungen
Support
Automatisch
Niedrig
Mittel
Hoch
Ultra
Diese Version erhebt keine personenbezogenen Daten. Der Spielstand wird nur auf diesem Gerät gespeichert. Werbung und Käufe sind noch nicht enthalten.
Kontakt: {0}
Firma
Elektro-Einmannbetrieb
Kleiner Elektroinstallationsbetrieb
Regionaler Stromversorger
Großer Netzinfrastrukturkonzern
Nationaler Energiekonzern
Globale Energiegruppe
Stündliche Einnahmen aus Stromverkauf
Letzte Einnahmen und Ausgaben
Noch keine Einträge
Auftragsvergütung
Tagesbonus
Stromverkauf
Tagesbonus
Tag {0}
Abholen
Einnahmen aus Stromverkauf während deiner Abwesenheit
Der Spielstand war beschädigt und wurde aus der Sicherung wiederhergestellt
Zu weit. Führe die Leitung über einen Mast
An diese Anlage passt keine Leitung dieser Spannung
Ein Gebäude hat nur einen Hausanschluss
Das Budget reicht nicht
Nicht genug Leitung
Diese Punkte sind schon verbunden
Stelle hier zuerst eine Anlage auf
Vorhandene Anlagen können nicht abgebaut werden
Baue zuerst die angeschlossenen Leitungen ab
In diesem Bezirk nicht verfügbar
Das ist nicht möglich
Ziehe vom Transformator zu einem Haus, um eine Leitung zu legen
Wenn alles angeschlossen ist, tippe auf Test
Niederspannung reicht nur 40 m. Führe die Leitung zu fernen Häusern über einen Mast
Verbinde zuerst die Masten, dann die Häuser mit den Masten
Tippe auf eine gelbe Stelle, um einen Mast aufzustellen
Jeder Transformator hat eine Kapazität. Verteile die Last
Die Leitung ist knapp. Finde den kürzesten Weg
Ziehe Mittelspannung vom Abgang heran. Große Gebäude nehmen sie direkt ab
Stelle einen Transformator auf eine gelbe Stelle, um Niederspannung abzugeben
Eine gestörte Leitung schaltet den ganzen angeschlossenen Abschnitt ab
Tippe auf den Schalter einer Leitung, um ihn zu öffnen oder zu schließen
Polizei, Feuerwehr und Krankenhäuser gehen vor
Versorge auch die optionalen Gebäude für mehr Sterne
Der Abgang ist ausgelastet. Suche eine andere Quelle
Das Aggregat ist eine Niederspannungsquelle. Versorge nahe Gebäude direkt
Die Zeit ist begrenzt. Beeil dich
Abgänge haben unterschiedliche Kapazitäten. Der nächste Mast ist nicht immer richtig
Der erste Einsatz
Versorge drei Häuser mit Strom
Die Gasse
Erreiche die fernen Häuser über die Masten
Abgelegene Landhäuser
Stelle Masten auf und verbinde die Häuser am Hang
Wohnblockviertel
Verteile die Last auf zwei Transformatoren
Das Süddorf
Verbinde das ganze Dorf mit wenig Leitung
Neubaugebiet
Hole Mittelspannung heran und stelle neue Transformatoren auf
Störung an der Schule
Trenne den gestörten Abschnitt und speise über die Reserveleitung
Straße der Behörden
Versorge zuerst Polizei und Feuerwehr
Allgemeines Krankenhaus
Versorge das Krankenhausviertel mit dem Notstromaggregat
Innenstadt
Verteile die großen Gebäude auf zwei Abgänge
""")

lang("pt-BR", "Português (Brasil)", "Portuguese (Brazil)", "terms", {"one": "{n} prédio voltou a ter energia", "other": "{n} prédios voltaram a ter energia"}, """
Devolva a luz a uma cidade às escuras
Continuar
Novo jogo
Idioma
Você pode mudar quando quiser em Configurações
Nv.{0}
Oferta
Demanda
Missão atual
Progresso da restauração
Todos os bairros foram restaurados
Empresa
Restaurar
Bairros a restaurar
Restaure primeiro o bairro anterior
Restaure todos os prédios obrigatórios
Gaste {0} ou menos
Use {0} m de cabo ou menos
Restaure também os prédios opcionais
Mantenha a carga dos equipamentos em {0} ou menos
Restaure em {0} segundos
Restaure sem consertos
Abandonar a restauração e voltar para a cidade?
Todos os prédios obrigatórios estão sendo atendidos
Ainda há prédios sem energia
Energizar
Testar
Pular
Trecho com defeito
Sobrecarga
Energia insuficiente
Sem conexão
Linha de baixa tensão
Linha reforçada de baixa tensão
Linha de média tensão
Instalar equipamento
Remover
Poste
Transformador
Transformador grande
Gerador de emergência
Consertar linha ({0})
Abrir chave
Fechar chave
Remover cabo
Energia restaurada
Restauração falhou
Gasto
Bônus da primeira restauração
O tempo acabou
Cidade
Tentar de novo
Próximo bairro
Ligado
Desligado
Cancelar
OK
Configurações
Versão {0}
Idioma
Efeitos sonoros
Som ambiente
Vibração
Qualidade gráfica
Reduzir movimento
Girar em passos de 90°
Dados salvos
Apagar
Todo o progresso será apagado. Continuar?
Privacidade e termos
Suporte
Automática
Baixa
Média
Alta
Ultra
Esta versão não coleta dados pessoais. O progresso fica salvo apenas neste aparelho. Anúncios e compras ainda não estão incluídos.
Contato: {0}
Empresa
Oficina elétrica individual
Pequena empreiteira elétrica
Companhia elétrica regional
Grande empresa de infraestrutura elétrica
Corporação nacional de energia
Grupo global de energia
Receita por hora com venda de energia
Receitas e gastos recentes
Ainda não há registros
Pagamento da obra
Recompensa diária
Venda de energia
Recompensa diária
Dia {0}
Receber
Receita com venda de energia acumulada na sua ausência
O arquivo salvo estava corrompido e foi restaurado do backup
Longe demais. Passe por um poste
Este equipamento não aceita cabo dessa tensão
Cada prédio aceita apenas um ramal de entrada
Orçamento insuficiente
Cabo insuficiente
Já estão conectados
Instale primeiro um equipamento neste ponto
O equipamento existente não pode ser removido
Remova primeiro os cabos ligados
Indisponível neste bairro
Essa ação não é possível
Arraste do transformador até uma casa para passar um cabo
Quando tudo estiver conectado, toque em Testar
O cabo de baixa tensão alcança só 40 m. Passe por um poste para as casas distantes
Ligue primeiro os postes e depois desça para as casas
Toque em um ponto amarelo para erguer um poste
Cada transformador tem uma capacidade. Divida a carga
O cabo é limitado. Encontre o caminho mais curto
Puxe uma linha de média tensão do alimentador. Prédios grandes recebem média tensão direto
Coloque um transformador em um ponto amarelo para sair com baixa tensão
Uma linha com defeito desliga todo o trecho em que está ligada
Toque na chave de uma linha para abrir ou fechar
Polícia, bombeiros e hospitais vêm primeiro
Restaure os prédios opcionais para ganhar mais estrelas
O alimentador está no limite. Procure outra fonte
O gerador é uma fonte de baixa tensão. Alimente direto os prédios próximos
Há limite de tempo. Corra
Cada alimentador tem sua capacidade. O poste mais próximo nem sempre é o certo
Primeira restauração
Leve energia a três casas
O beco
Chegue às casas distantes passando pelos postes
Casas de campo afastadas
Erga postes para conectar as casas da encosta
Bairro de prédios baixos
Divida a carga entre dois transformadores
Vila do sul
Conecte a vila inteira com pouco cabo
Condomínio novo
Traga média tensão e instale novos transformadores
Defeito em frente à escola
Isole o trecho com defeito e desvie pela linha reserva
Rua dos serviços públicos
Restaure primeiro a polícia e os bombeiros
Hospital geral
Use o gerador de emergência para restaurar a área do hospital
Centro da cidade
Divida os prédios grandes entre dois alimentadores
""")

lang("it", "Italiano", "Italian", "terms", {"one": "{n} edificio ha di nuovo la corrente", "other": "{n} edifici hanno di nuovo la corrente"}, """
Riporta la luce in una città al buio
Continua
Nuova partita
Lingua
Puoi cambiarla quando vuoi nelle Impostazioni
Lv.{0}
Fornitura
Domanda
Missione attuale
Avanzamento del ripristino
Tutti i quartieri sono stati ripristinati
Azienda
Ripristina
Quartieri da ripristinare
Ripristina prima il quartiere precedente
Ripristina tutti gli edifici obbligatori
Spendi al massimo {0}
Usa al massimo {0} m di cavo
Ripristina anche gli edifici facoltativi
Mantieni il carico degli impianti entro {0}
Ripristina entro {0} secondi
Ripristina senza riparazioni
Abbandonare il ripristino e tornare in città?
Tutti gli edifici obbligatori sono alimentati
Alcuni edifici sono ancora senza corrente
Dai tensione
Prova
Salta
Tratto guasto
Sovraccarico
Fornitura insufficiente
Non collegato
Linea a bassa tensione
Linea rinforzata a bassa tensione
Linea a media tensione
Installa impianto
Rimuovi
Palo
Trasformatore
Trasformatore grande
Generatore di emergenza
Ripara la linea ({0})
Apri l'interruttore
Chiudi l'interruttore
Rimuovi il cavo
Corrente ripristinata
Ripristino fallito
Spesa
Bonus del primo ripristino
Tempo scaduto
Città
Riprova
Quartiere successivo
Sì
No
Annulla
OK
Impostazioni
Versione {0}
Lingua
Effetti sonori
Suoni d'ambiente
Vibrazione
Qualità grafica
Riduci il movimento
Ruota a passi di 90°
Dati salvati
Elimina
Tutti i progressi verranno cancellati. Continuare?
Privacy e condizioni
Assistenza
Automatica
Bassa
Media
Alta
Ultra
Questa versione non raccoglie dati personali. I progressi sono salvati solo su questo dispositivo. Pubblicità e acquisti non sono ancora inclusi.
Contatto: {0}
Azienda
Elettricista in proprio
Piccola impresa di impianti elettrici
Azienda elettrica regionale
Grande gruppo di infrastrutture elettriche
Società energetica nazionale
Gruppo energetico globale
Ricavi orari dalla vendita di energia
Entrate e uscite recenti
Nessuna registrazione
Pagamento dei lavori
Premio giornaliero
Vendita di energia
Premio giornaliero
Giorno {0}
Ritira
Ricavi dalla vendita di energia accumulati in tua assenza
Il salvataggio era danneggiato ed è stato ripristinato dal backup
Troppo lontano. Passa da un palo
Questo impianto non accetta un cavo di quella tensione
Ogni edificio ha un solo allacciamento
Budget insufficiente
Cavo insufficiente
Sono già collegati
Installa prima un impianto in questo punto
Gli impianti esistenti non si possono rimuovere
Rimuovi prima i cavi collegati
Non disponibile in questo quartiere
Questa azione non è possibile
Trascina dal trasformatore a una casa per stendere un cavo
Quando tutto è collegato, tocca Prova
La bassa tensione arriva solo a 40 m. Passa da un palo per le case lontane
Collega prima i pali, poi scendi verso le case
Tocca un punto giallo per piantare un palo
Ogni trasformatore ha una capacità. Dividi il carico
Il cavo è limitato. Trova il percorso più breve
Porta una linea a media tensione dalla dorsale. I grandi edifici la ricevono direttamente
Metti un trasformatore su un punto giallo per far partire la bassa tensione
Una linea guasta fa scattare tutto il tratto a cui è collegata
Tocca l'interruttore di una linea per aprirlo o chiuderlo
Polizia, vigili del fuoco e ospedali vengono prima
Ripristina gli edifici facoltativi per ottenere più stelle
La dorsale è al limite. Cerca un'altra fonte
Il generatore è una fonte a bassa tensione. Alimenta direttamente gli edifici vicini
C'è un limite di tempo. Sbrigati
Ogni dorsale ha la sua capacità. Il palo più vicino non è sempre quello giusto
Primo ripristino
Porta la corrente a tre case
Il vicolo
Raggiungi le case lontane passando dai pali
Case di campagna isolate
Pianta dei pali per collegare le case sul pendio
Quartiere di palazzine
Dividi il carico tra due trasformatori
Borgo a sud
Collega tutto il borgo con poco cavo
Nuovo complesso residenziale
Porta la media tensione e installa nuovi trasformatori
Guasto davanti alla scuola
Isola il tratto guasto e devia sulla linea di riserva
Via dei servizi pubblici
Ripristina prima polizia e vigili del fuoco
Ospedale generale
Usa il generatore di emergenza per ripristinare la zona dell'ospedale
Centro città
Dividi i grandi edifici tra due dorsali
""")

lang("ru", "Русский", "Russian", "machine", {"one": "Свет вернулся в {n} здание", "few": "Свет вернулся в {n} здания", "many": "Свет вернулся в {n} зданий", "other": "Свет вернулся в {n} здания"}, """
Верните свет в погрузившийся во тьму город
Продолжить
Новая игра
Язык
Можно изменить в любой момент в настройках
Ур.{0}
Подача
Спрос
Текущее задание
Ход восстановления
Все районы восстановлены
Компания
На выезд
Районы без света
Сначала восстановите предыдущий район
Восстановить все обязательные здания
Потратить не больше {0}
Израсходовать не больше {0} м провода
Восстановить и дополнительные здания
Загрузка оборудования не выше {0}
Восстановить за {0} с
Восстановить без ремонта
Прервать работы и вернуться в город?
Все обязательные здания получают питание
Не все здания получают электричество
Подать питание
Проверка
Пропустить
Повреждённый участок
Перегрузка
Нехватка мощности
Не подключено
Линия низкого напряжения
Усиленная линия низкого напряжения
Высоковольтная линия
Установить оборудование
Снять
Опора
Трансформатор
Большой трансформатор
Аварийный генератор
Починить линию ({0})
Разомкнуть выключатель
Замкнуть выключатель
Снять провод
Питание восстановлено
Восстановление не удалось
Расходы
Бонус за первое восстановление
Время вышло
В город
Ещё раз
Следующий район
Вкл.
Выкл.
Отмена
ОК
Настройки
Версия {0}
Язык
Звуковые эффекты
Звуки окружения
Вибрация
Качество графики
Меньше движения
Поворот шагами по 90°
Сохранение
Удалить
Весь прогресс будет стёрт. Продолжить?
Конфиденциальность и условия
Поддержка
Авто
Низкое
Среднее
Высокое
Ультра
Эта версия не собирает личные данные. Прогресс хранится только на этом устройстве. Рекламы и покупок пока нет.
Контакт: {0}
Компания
Частный электрик
Небольшая электромонтажная фирма
Региональная энергокомпания
Крупная сетевая компания
Национальная энергетическая корпорация
Мировая энергетическая группа
Доход от продажи энергии в час
Недавние доходы и расходы
Записей пока нет
Оплата работ
Ежедневная награда
Продажа энергии
Ежедневная награда
День {0}
Забрать
Доход от продажи энергии, накопленный за время вашего отсутствия
Файл сохранения был повреждён и восстановлен из резервной копии
Слишком далеко. Ведите линию через опору
К этому оборудованию нельзя подключить провод такого напряжения
У здания может быть только один ввод
Не хватает бюджета
Не хватает провода
Они уже соединены
Сначала установите оборудование на этом месте
Существующее оборудование снять нельзя
Сначала снимите подключённые провода
В этом районе недоступно
Это действие невозможно
Проведите пальцем от трансформатора к дому, чтобы протянуть провод
Когда всё подключено, нажмите «Проверка»
Низковольтный провод тянется только на 40 м. К дальним домам ведите через опору
Сначала соедините опоры, затем спускайте линии к домам
Нажмите на жёлтое место, чтобы поставить опору
У каждого трансформатора своя мощность. Распределите нагрузку
Провода мало. Найдите кратчайший путь
Протяните высоковольтную линию от фидера. Крупные здания питаются от неё напрямую
Поставьте трансформатор на жёлтое место, чтобы вывести низкое напряжение
Повреждённая линия отключает весь участок, к которому подключена
Нажмите на выключатель линии, чтобы разомкнуть или замкнуть его
Полиция, пожарные и больницы — в первую очередь
Восстановите дополнительные здания, чтобы получить больше звёзд
Фидер перегружен. Найдите другой источник
Генератор — источник низкого напряжения. Питайте ближайшие здания напрямую
Время ограничено. Поторопитесь
У фидеров разная мощность. Ближайшая опора не всегда верный выбор
Первое восстановление
Дайте электричество трём домам
Переулок
Дотянитесь до дальних домов через опоры
Дальние загородные дома
Поставьте опоры и подключите дома на склоне
Квартал малоэтажек
Разделите нагрузку между двумя трансформаторами
Южная деревня
Подключите всю деревню, имея мало провода
Новый жилой комплекс
Подведите высокое напряжение и поставьте новые трансформаторы
Авария у школы
Отключите повреждённый участок и запитайте через резервную линию
Улица городских служб
Сначала восстановите полицию и пожарную часть
Городская больница
Восстановите район больницы с помощью аварийного генератора
Центр города
Распределите крупные здания между двумя фидерами
""")

lang("ar", "العربية", "Arabic", "terms", {"zero": "لم تعد الكهرباء إلى أي مبنى", "one": "عادت الكهرباء إلى مبنى واحد", "two": "عادت الكهرباء إلى مبنيين", "few": "عادت الكهرباء إلى {n} مبانٍ", "many": "عادت الكهرباء إلى {n} مبنى", "other": "عادت الكهرباء إلى {n} مبنى"}, """
أعد النور إلى مدينة غرقت في الظلام
متابعة
لعبة جديدة
اختيار اللغة
يمكنك تغييرها في أي وقت من الإعدادات
م.{0}
الإمداد
الطلب
المهمة الحالية
تقدم إعادة التيار
أعيد التيار إلى جميع الأحياء
الشركة
إعادة التيار
أحياء بلا كهرباء
أعد التيار إلى الحي السابق أولاً
أعد التيار إلى جميع المباني الإلزامية
أنفق {0} أو أقل
استخدم {0} م من الأسلاك أو أقل
أعد التيار إلى المباني الاختيارية أيضاً
أبقِ حمل المعدات عند {0} أو أقل
أعد التيار خلال {0} ثانية
أعد التيار دون إصلاحات
هل تريد إيقاف العمل والعودة إلى المدينة؟
جميع المباني الإلزامية تصلها الكهرباء
ما زالت بعض المباني بلا كهرباء
توصيل التيار
اختبار
تخطي
مقطع معطل
حمل زائد
نقص في الإمداد
غير موصول
خط جهد منخفض
خط جهد منخفض سميك
خط جهد عالٍ
تركيب معدة
إزالة
عمود
محول
محول كبير
مولد طوارئ
إصلاح الخط ({0})
فتح المفتاح
إغلاق المفتاح
إزالة السلك
عاد التيار
فشلت إعادة التيار
الإنفاق
مكافأة أول إعادة للتيار
انتهى الوقت المحدد
المدينة
إعادة المحاولة
الحي التالي
مفعّل
متوقف
إلغاء
موافق
الإعدادات
الإصدار {0}
اللغة
المؤثرات الصوتية
أصوات المحيط
الاهتزاز
جودة الرسوم
تقليل الحركة
التدوير بزوايا 90°
بيانات الحفظ
حذف
سيُمحى كل التقدم. هل تريد المتابعة؟
الخصوصية والشروط
الدعم
تلقائي
منخفضة
متوسطة
عالية
فائقة
هذا الإصدار لا يجمع بيانات شخصية، ويُحفظ تقدم اللعبة على هذا الجهاز فقط. لا يتضمن إعلانات أو مشتريات حتى الآن.
للتواصل: {0}
إدارة الشركة
ورشة كهرباء فردية
مقاول كهرباء صغير
شركة كهرباء إقليمية
شركة كبرى لبنية الكهرباء التحتية
مؤسسة الطاقة الوطنية
مجموعة الطاقة العالمية
دخل بيع الكهرباء في الساعة
آخر الإيرادات والمصروفات
لا توجد سجلات بعد
قيمة العقد
المكافأة اليومية
دخل بيع الكهرباء
المكافأة اليومية
اليوم {0}
استلام
دخل بيع الكهرباء المتراكم أثناء غيابك
كان ملف الحفظ تالفاً وتمت استعادته من النسخة الاحتياطية
المسافة بعيدة جداً. مرّ عبر عمود
هذه المعدة لا تقبل سلكاً بهذا الجهد
لكل مبنى خط تغذية واحد فقط
الميزانية غير كافية
الأسلاك غير كافية
هذان موصولان بالفعل
ركّب معدة في هذا الموضع أولاً
لا يمكن إزالة المعدات القائمة
أزل الأسلاك الموصولة أولاً
غير متاح في هذا الحي
هذا الإجراء غير ممكن
اسحب من المحول إلى المنزل لمد سلك
عند توصيل كل شيء اضغط على اختبار
سلك الجهد المنخفض يصل إلى 40 م فقط. مرّ عبر عمود للمنازل البعيدة
صِل الأعمدة أولاً ثم أنزل الخطوط إلى المنازل
اضغط على موضع أصفر لنصب عمود
لكل محول قدرة محددة. وزّع الأحمال
الأسلاك محدودة. ابحث عن أقصر مسار
اسحب خط جهد عالٍ من المغذي. المباني الكبيرة تأخذ الجهد العالي مباشرة
ضع محولاً على موضع أصفر لإخراج خطوط الجهد المنخفض
الخط المعطل يفصل المقطع المتصل به كاملاً
اضغط على مفتاح الخط لفتحه أو إغلاقه
الشرطة والإطفاء والمستشفيات أولاً
أعد التيار إلى المباني الاختيارية لتحصل على نجوم أكثر
قدرة المغذي لا تكفي. ابحث عن مصدر آخر
المولد مصدر جهد منخفض. غذِّ المباني القريبة مباشرة
الوقت محدود. أسرع
لكل مغذٍّ قدرته. أقرب عمود ليس دائماً الخيار الصحيح
أول إعادة للتيار
أوصل الكهرباء إلى ثلاثة منازل
الزقاق
صِل المنازل البعيدة عبر الأعمدة
منازل ريفية نائية
انصب أعمدة لتوصيل منازل سفح التل
حي العمارات الصغيرة
وزّع الحمل على محولين
القرية الجنوبية
صِل القرية كلها بأسلاك محدودة
مجمع سكني جديد
اسحب الجهد العالي وركّب محولات جديدة
عطل أمام المدرسة
اعزل المقطع المعطل وحوّل التغذية إلى الخط الاحتياطي
شارع المرافق العامة
أعد التيار إلى الشرطة والإطفاء أولاً
المستشفى العام
استخدم مولد الطوارئ لإعادة التيار إلى محيط المستشفى
وسط المدينة
وزّع المباني الكبيرة على مغذيين
""", rtl=True)

lang("hi", "हिन्दी", "Hindi", "machine", {"one": "{n} इमारत में बिजली लौट आई", "other": "{n} इमारतों में बिजली लौट आई"}, """
अंधेरे में डूबे शहर में फिर से रोशनी लाएँ
जारी रखें
नया गेम
भाषा चुनें
इसे सेटिंग में कभी भी बदला जा सकता है
Lv.{0}
आपूर्ति
माँग
मौजूदा मिशन
बहाली की प्रगति
सभी इलाकों में बिजली बहाल
कंपनी
बहाली
बहाल करने वाले इलाके
पहले पिछला इलाका बहाल करें
सभी ज़रूरी इमारतें बहाल करें
{0} या उससे कम खर्च करें
{0} मी या उससे कम तार लगाएँ
वैकल्पिक इमारतें भी बहाल करें
उपकरणों का भार {0} या उससे कम रखें
{0} सेकंड के भीतर बहाल करें
बिना मरम्मत के बहाल करें
बहाली रोककर शहर में लौटें?
सभी ज़रूरी इमारतों तक बिजली पहुँच रही है
कुछ इमारतों में अब भी बिजली नहीं है
बिजली चालू करें
जाँच
छोड़ें
खराब हिस्सा
ओवरलोड
आपूर्ति कम
जुड़ा नहीं
लो-वोल्टेज लाइन
मोटी लो-वोल्टेज लाइन
हाई-वोल्टेज लाइन
उपकरण लगाएँ
हटाएँ
खंभा
ट्रांसफ़ॉर्मर
बड़ा ट्रांसफ़ॉर्मर
आपातकालीन जनरेटर
लाइन की मरम्मत ({0})
स्विच खोलें
स्विच बंद करें
तार हटाएँ
बिजली बहाल
बहाली विफल
खर्च
पहली बहाली का बोनस
समय सीमा समाप्त
शहर
फिर कोशिश करें
अगला इलाका
चालू
बंद
रद्द करें
ठीक है
सेटिंग
संस्करण {0}
भाषा
ध्वनि प्रभाव
परिवेश ध्वनि
कंपन
ग्राफ़िक्स गुणवत्ता
गति कम करें
90° के चरणों में घुमाएँ
सेव डेटा
मिटाएँ
सारी प्रगति मिट जाएगी। जारी रखें?
गोपनीयता और शर्तें
सहायता
स्वचालित
कम
मध्यम
उच्च
अल्ट्रा
यह संस्करण कोई व्यक्तिगत जानकारी नहीं लेता। गेम की प्रगति केवल इसी डिवाइस में सहेजी जाती है। विज्ञापन और खरीदारी अभी शामिल नहीं हैं।
संपर्क: {0}
कंपनी प्रबंधन
अकेला बिजली मिस्त्री
छोटा विद्युत ठेकेदार
क्षेत्रीय बिजली कंपनी
बड़ी विद्युत अवसंरचना कंपनी
राष्ट्रीय ऊर्जा निगम
वैश्विक ऊर्जा समूह
प्रति घंटा बिजली बिक्री की आय
हाल की आय और खर्च
अभी कोई रिकॉर्ड नहीं
ठेके का भुगतान
दैनिक इनाम
बिजली बिक्री की आय
दैनिक इनाम
दिन {0}
लें
आपकी गैरमौजूदगी में जमा हुई बिजली बिक्री की आय
सेव फ़ाइल खराब थी, उसे बैकअप से बहाल किया गया
बहुत दूर है। खंभे से होकर जोड़ें
इस उपकरण पर उस वोल्टेज का तार नहीं लग सकता
हर इमारत में केवल एक सर्विस लाइन लग सकती है
बजट कम है
तार कम है
ये पहले से जुड़े हैं
पहले इस जगह उपकरण लगाएँ
मौजूदा उपकरण नहीं हटाए जा सकते
पहले जुड़े हुए तार हटाएँ
इस इलाके में उपलब्ध नहीं
यह काम संभव नहीं है
तार बिछाने के लिए ट्रांसफ़ॉर्मर से घर तक उँगली खींचें
सब जोड़ने के बाद जाँच दबाएँ
लो-वोल्टेज तार केवल 40 मी तक जाता है। दूर के घरों के लिए खंभे से होकर जाएँ
पहले खंभों को आपस में जोड़ें, फिर खंभों से घरों तक लाइन उतारें
खंभा लगाने के लिए पीली जगह दबाएँ
हर ट्रांसफ़ॉर्मर की एक क्षमता होती है। भार बाँटकर जोड़ें
तार सीमित है। सबसे छोटा रास्ता खोजें
फ़ीडर से हाई-वोल्टेज लाइन लाएँ। बड़ी इमारतें सीधे हाई वोल्टेज लेती हैं
लो-वोल्टेज लाइन निकालने के लिए पीली जगह पर ट्रांसफ़ॉर्मर लगाएँ
खराब लाइन जुड़ी हो तो पूरा हिस्सा बंद हो जाता है
लाइन के स्विच को दबाकर खोलें या बंद करें
पुलिस, दमकल और अस्पताल सबसे पहले
ज़्यादा सितारों के लिए वैकल्पिक इमारतें भी बहाल करें
फ़ीडर की क्षमता कम पड़ रही है। दूसरा स्रोत खोजें
जनरेटर लो-वोल्टेज स्रोत है। पास की इमारतों को सीधे जोड़ें
समय सीमित है। जल्दी करें
हर फ़ीडर की क्षमता अलग है। सबसे पास का खंभा हमेशा सही नहीं होता
पहली बहाली
तीन घरों तक बिजली पहुँचाएँ
गली
खंभों से होकर दूर के घरों तक पहुँचें
दूर के देहाती घर
खंभे लगाकर पहाड़ी के घरों को जोड़ें
फ़्लैटों का मोहल्ला
भार दो ट्रांसफ़ॉर्मरों में बाँटें
दक्षिणी गाँव
सीमित तार से पूरे गाँव को जोड़ें
नई आवासीय कॉलोनी
हाई वोल्टेज लाकर नए ट्रांसफ़ॉर्मर लगाएँ
स्कूल के सामने खराबी
खराब हिस्से को अलग करें और बैकअप लाइन से बिजली दें
सरकारी दफ़्तरों की सड़क
पहले पुलिस थाना और दमकल केंद्र बहाल करें
सामान्य अस्पताल
आपातकालीन जनरेटर से अस्पताल के आसपास बिजली बहाल करें
शहर का केंद्र
बड़ी इमारतों को दो फ़ीडरों में बाँटें
""")

lang("id", "Bahasa Indonesia", "Indonesian", "terms", {"other": "{n} bangunan kembali berlistrik"}, """
Nyalakan kembali kota yang gelap gulita
Lanjutkan
Permainan Baru
Pilih Bahasa
Dapat diubah kapan saja di Pengaturan
Lv.{0}
Pasokan
Kebutuhan
Misi Saat Ini
Kemajuan Pemulihan
Semua distrik sudah dipulihkan
Perusahaan
Pulihkan
Distrik yang Perlu Dipulihkan
Pulihkan distrik sebelumnya dahulu
Pulihkan semua bangunan wajib
Belanjakan paling banyak {0}
Gunakan kabel paling banyak {0} m
Pulihkan juga bangunan opsional
Jaga beban peralatan paling tinggi {0}
Pulihkan dalam {0} detik
Pulihkan tanpa perbaikan
Hentikan pemulihan dan kembali ke kota?
Semua bangunan wajib sudah mendapat pasokan
Masih ada bangunan yang belum berlistrik
Alirkan Listrik
Uji Pasokan
Lewati
Ruas bermasalah
Beban lebih
Pasokan kurang
Belum tersambung
Kabel tegangan rendah
Kabel tegangan rendah tebal
Kabel tegangan tinggi
Pasang Peralatan
Bongkar
Tiang listrik
Trafo
Trafo besar
Genset darurat
Perbaiki jaringan ({0})
Buka sakelar
Tutup sakelar
Bongkar kabel
Listrik Pulih
Pemulihan Gagal
Pengeluaran
Bonus pemulihan pertama
Batas waktu terlampaui
Kota
Coba Lagi
Distrik Berikutnya
Nyala
Mati
Batal
OK
Pengaturan
Versi {0}
Bahasa
Efek suara
Suara lingkungan
Getaran
Kualitas grafis
Kurangi gerakan
Putar per 90°
Data simpanan
Hapus
Semua kemajuan akan dihapus. Lanjutkan?
Privasi & Ketentuan
Bantuan
Otomatis
Rendah
Sedang
Tinggi
Ultra
Versi ini tidak mengumpulkan data pribadi. Kemajuan permainan hanya disimpan di perangkat ini. Iklan dan pembelian belum tersedia.
Kontak: {0}
Manajemen Perusahaan
Tukang listrik perorangan
Kontraktor listrik kecil
Perusahaan listrik daerah
Perusahaan besar infrastruktur kelistrikan
Perusahaan energi nasional
Grup energi global
Pendapatan penjualan listrik per jam
Pemasukan dan pengeluaran terbaru
Belum ada catatan
Pembayaran proyek
Hadiah harian
Pendapatan penjualan listrik
Hadiah Harian
Hari ke-{0}
Ambil
Pendapatan penjualan listrik yang terkumpul selama Anda pergi
Berkas simpanan rusak dan telah dipulihkan dari cadangan
Terlalu jauh. Lewatkan melalui tiang
Peralatan ini tidak dapat dipasangi kabel dengan tegangan itu
Setiap bangunan hanya boleh punya satu sambungan rumah
Anggaran tidak cukup
Kabel tidak cukup
Keduanya sudah tersambung
Pasang peralatan di titik ini dahulu
Peralatan lama tidak dapat dibongkar
Bongkar dahulu kabel yang tersambung
Tidak tersedia di distrik ini
Tindakan itu tidak dapat dilakukan
Seret dari trafo ke rumah untuk menarik kabel
Jika semua sudah tersambung, ketuk Uji Pasokan
Kabel tegangan rendah hanya sampai 40 m. Lewati tiang untuk rumah yang jauh
Sambungkan tiang-tiang dahulu, lalu turunkan kabel ke rumah
Ketuk titik kuning untuk mendirikan tiang
Setiap trafo punya kapasitas. Bagi bebannya
Kabel terbatas. Cari jalur terpendek
Tarik kabel tegangan tinggi dari penyulang. Bangunan besar langsung menerima tegangan tinggi
Pasang trafo di titik kuning untuk menarik kabel tegangan rendah
Jaringan yang rusak memutus seluruh ruas yang tersambung dengannya
Ketuk sakelar pada jaringan untuk membuka atau menutupnya
Polisi, pemadam kebakaran, dan rumah sakit lebih dahulu
Pulihkan bangunan opsional untuk bintang tambahan
Kapasitas penyulang tidak cukup. Cari sumber lain
Genset adalah sumber tegangan rendah. Pasok langsung bangunan terdekat
Ada batas waktu. Bergegaslah
Kapasitas tiap penyulang berbeda. Tiang terdekat belum tentu yang tepat
Pemulihan Pertama
Alirkan listrik ke tiga rumah
Gang Sempit
Jangkau rumah yang jauh melalui tiang
Rumah Pedesaan Terpencil
Dirikan tiang untuk menyambung rumah di kaki bukit
Kawasan Rumah Susun
Bagi beban ke dua trafo
Kampung Selatan
Sambungkan seluruh kampung dengan kabel terbatas
Kompleks Perumahan Baru
Tarik tegangan tinggi dan pasang trafo baru
Gangguan di Depan Sekolah
Pisahkan ruas bermasalah dan alihkan lewat jaringan cadangan
Jalan Kantor Publik
Pulihkan kantor polisi dan pemadam kebakaran dahulu
Rumah Sakit Umum
Gunakan genset darurat untuk memulihkan sekitar rumah sakit
Pusat Kota
Bagi bangunan besar ke dua penyulang
""")

lang("vi", "Tiếng Việt", "Vietnamese", "machine", {"other": "{n} tòa nhà đã có điện trở lại"}, """
Thắp sáng lại thành phố đang chìm trong bóng tối
Tiếp tục
Trò chơi mới
Chọn ngôn ngữ
Có thể đổi bất cứ lúc nào trong Cài đặt
Lv.{0}
Cấp điện
Nhu cầu
Nhiệm vụ hiện tại
Tiến độ khôi phục
Đã khôi phục mọi khu vực
Công ty
Khôi phục
Khu vực cần khôi phục
Hãy khôi phục khu vực trước đó trước
Khôi phục mọi tòa nhà bắt buộc
Chi không quá {0}
Dùng không quá {0} m dây
Khôi phục cả các tòa nhà tùy chọn
Giữ mức tải thiết bị không quá {0}
Khôi phục trong {0} giây
Khôi phục mà không sửa chữa
Dừng khôi phục và quay về thành phố?
Mọi tòa nhà bắt buộc đều được cấp điện
Vẫn còn nơi chưa có điện
Đóng điện
Thử cấp điện
Bỏ qua
Đoạn bị sự cố
Quá tải
Thiếu nguồn
Chưa nối
Dây hạ áp
Dây hạ áp cỡ lớn
Dây trung áp
Lắp thiết bị
Tháo dỡ
Cột điện
Máy biến áp
Máy biến áp lớn
Máy phát dự phòng
Sửa đường dây ({0})
Mở cầu dao
Đóng cầu dao
Tháo dây
Đã có điện trở lại
Khôi phục thất bại
Chi phí
Thưởng khôi phục lần đầu
Đã hết thời gian
Thành phố
Thử lại
Khu vực tiếp theo
Bật
Tắt
Hủy
OK
Cài đặt
Phiên bản {0}
Ngôn ngữ
Hiệu ứng âm thanh
Âm thanh môi trường
Rung
Chất lượng đồ họa
Giảm chuyển động
Xoay theo bước 90°
Dữ liệu đã lưu
Xóa
Toàn bộ tiến trình sẽ bị xóa. Tiếp tục?
Quyền riêng tư và điều khoản
Hỗ trợ
Tự động
Thấp
Trung bình
Cao
Cực cao
Phiên bản này không thu thập dữ liệu cá nhân. Tiến trình chỉ được lưu trên thiết bị này. Quảng cáo và mua hàng chưa được tích hợp.
Liên hệ: {0}
Quản lý công ty
Thợ điện cá nhân
Nhà thầu điện nhỏ
Công ty điện lực khu vực
Doanh nghiệp hạ tầng điện lớn
Tập đoàn năng lượng quốc gia
Tập đoàn năng lượng toàn cầu
Doanh thu bán điện mỗi giờ
Thu chi gần đây
Chưa có ghi chép
Tiền công trình
Thưởng hằng ngày
Doanh thu bán điện
Thưởng hằng ngày
Ngày {0}
Nhận
Doanh thu bán điện tích lũy khi bạn vắng mặt
Tệp lưu bị hỏng và đã được khôi phục từ bản sao lưu
Quá xa. Hãy đi qua cột điện
Thiết bị này không nhận dây có điện áp đó
Mỗi tòa nhà chỉ có một dây vào nhà
Không đủ ngân sách
Không đủ dây
Hai điểm này đã được nối
Hãy lắp thiết bị ở vị trí này trước
Không thể tháo dỡ thiết bị sẵn có
Hãy tháo các dây đang nối trước
Không dùng được ở khu vực này
Không thể thực hiện thao tác này
Kéo từ máy biến áp tới ngôi nhà để đi dây
Khi đã nối xong, hãy chạm Thử cấp điện
Dây hạ áp chỉ đi được 40 m. Hãy qua cột điện để tới nhà ở xa
Nối các cột với nhau trước, rồi kéo dây từ cột xuống nhà
Chạm vào vị trí màu vàng để dựng cột điện
Mỗi máy biến áp có công suất riêng. Hãy chia tải ra
Dây có hạn. Hãy tìm đường ngắn nhất
Kéo dây trung áp từ xuất tuyến. Tòa nhà lớn nhận trung áp trực tiếp
Đặt máy biến áp ở vị trí màu vàng để kéo dây hạ áp
Đường dây bị sự cố sẽ làm cả đoạn nối với nó bị cắt
Chạm vào cầu dao trên đường dây để mở hoặc đóng
Công an, cứu hỏa và bệnh viện được ưu tiên trước
Khôi phục cả tòa nhà tùy chọn để nhận thêm sao
Xuất tuyến đã hết công suất. Hãy tìm nguồn khác
Máy phát là nguồn hạ áp. Hãy cấp thẳng cho các tòa nhà gần đó
Có giới hạn thời gian. Nhanh lên
Mỗi xuất tuyến có công suất khác nhau. Cột gần nhất chưa chắc là đúng
Lần khôi phục đầu tiên
Cấp điện cho ba ngôi nhà
Con hẻm
Nối tới những ngôi nhà ở xa qua các cột điện
Nhà vườn hẻo lánh
Dựng cột điện để nối các ngôi nhà ven đồi
Khu chung cư thấp tầng
Chia tải cho hai máy biến áp
Làng phía nam
Nối cả làng với lượng dây có hạn
Khu dân cư mới
Kéo trung áp về và dựng máy biến áp mới
Sự cố trước trường học
Cô lập đoạn bị sự cố và chuyển sang đường dây dự phòng
Phố cơ quan công
Khôi phục đồn công an và trạm cứu hỏa trước
Bệnh viện đa khoa
Dùng máy phát dự phòng để khôi phục khu quanh bệnh viện
Trung tâm thành phố
Chia các tòa nhà lớn cho hai xuất tuyến
""")

lang("th", "ไทย", "Thai", "terms", {"other": "อาคาร {n} หลังกลับมามีไฟฟ้าใช้แล้ว"}, """
คืนแสงสว่างให้เมืองที่จมอยู่ในความมืด
เล่นต่อ
เกมใหม่
เลือกภาษา
เปลี่ยนได้ทุกเมื่อในการตั้งค่า
Lv.{0}
จ่ายไฟ
ความต้องการ
ภารกิจปัจจุบัน
ความคืบหน้าการกู้ไฟ
กู้ไฟครบทุกเขตแล้ว
บริษัท
ออกกู้ไฟ
เขตที่ต้องกู้ไฟ
กู้ไฟเขตก่อนหน้าให้เสร็จก่อน
กู้ไฟอาคารจำเป็นทั้งหมด
ใช้จ่ายไม่เกิน {0}
ใช้สายไฟไม่เกิน {0} ม.
กู้ไฟอาคารเสริมให้ครบด้วย
ให้อุปกรณ์รับโหลดไม่เกิน {0}
กู้ไฟให้เสร็จภายใน {0} วินาที
กู้ไฟโดยไม่ซ่อมแซม
หยุดกู้ไฟแล้วกลับไปที่เมืองหรือไม่
อาคารจำเป็นทั้งหมดได้รับไฟฟ้าแล้ว
ยังมีบางจุดที่ไฟฟ้าไปไม่ถึง
จ่ายไฟ
ทดสอบ
ข้าม
ช่วงที่ชำรุด
โหลดเกิน
ไฟไม่พอ
ยังไม่เชื่อมต่อ
สายแรงต่ำ
สายแรงต่ำขนาดใหญ่
สายแรงสูง
ติดตั้งอุปกรณ์
รื้อถอน
เสาไฟฟ้า
หม้อแปลง
หม้อแปลงขนาดใหญ่
เครื่องกำเนิดไฟฟ้าฉุกเฉิน
ซ่อมสายส่ง ({0})
เปิดสวิตช์
ปิดสวิตช์
รื้อสายไฟ
กู้ไฟสำเร็จ
กู้ไฟไม่สำเร็จ
ค่าใช้จ่าย
โบนัสกู้ไฟครั้งแรก
หมดเวลาที่กำหนด
กลับเมือง
ลองอีกครั้ง
เขตถัดไป
เปิด
ปิด
ยกเลิก
ตกลง
การตั้งค่า
เวอร์ชัน {0}
ภาษา
เสียงเอฟเฟกต์
เสียงบรรยากาศ
การสั่น
คุณภาพกราฟิก
ลดการเคลื่อนไหว
หมุนทีละ 90°
ข้อมูลที่บันทึก
ลบ
ความคืบหน้าทั้งหมดจะถูกลบ ต้องการดำเนินการต่อหรือไม่
ความเป็นส่วนตัวและข้อกำหนด
ฝ่ายช่วยเหลือ
อัตโนมัติ
ต่ำ
ปานกลาง
สูง
สูงสุด
เวอร์ชันนี้ไม่เก็บข้อมูลส่วนบุคคล ความคืบหน้าของเกมจะบันทึกไว้ในเครื่องนี้เท่านั้น ยังไม่มีโฆษณาและการซื้อในแอป
ติดต่อ: {0}
บริหารบริษัท
ช่างไฟฟ้าอิสระ
ผู้รับเหมางานไฟฟ้ารายย่อย
บริษัทไฟฟ้าระดับภูมิภาค
บริษัทโครงสร้างพื้นฐานไฟฟ้ารายใหญ่
รัฐวิสาหกิจพลังงานแห่งชาติ
กลุ่มพลังงานระดับโลก
รายได้จากการขายไฟต่อชั่วโมง
รายรับรายจ่ายล่าสุด
ยังไม่มีรายการ
ค่างานก่อสร้าง
รางวัลประจำวัน
รายได้จากการขายไฟ
รางวัลประจำวัน
วันที่ {0}
รับ
รายได้จากการขายไฟที่สะสมระหว่างที่คุณไม่อยู่
ไฟล์บันทึกเสียหายและกู้คืนจากข้อมูลสำรองแล้ว
ไกลเกินไป ให้เดินสายผ่านเสาไฟฟ้า
อุปกรณ์นี้ต่อสายที่มีแรงดันระดับนั้นไม่ได้
อาคารหนึ่งหลังต่อสายเข้าได้เส้นเดียว
งบประมาณไม่พอ
สายไฟไม่พอ
จุดนี้เชื่อมต่อกันอยู่แล้ว
ติดตั้งอุปกรณ์ที่จุดนี้ก่อน
รื้ออุปกรณ์เดิมไม่ได้
รื้อสายไฟที่ต่ออยู่ออกก่อน
ใช้ในเขตนี้ไม่ได้
ทำรายการนี้ไม่ได้
ลากนิ้วจากหม้อแปลงไปที่บ้านเพื่อเดินสายไฟ
เมื่อต่อครบแล้วให้แตะทดสอบ
สายแรงต่ำเดินได้ไกลสุด 40 ม. บ้านที่อยู่ไกลต้องเดินผ่านเสาไฟฟ้า
ต่อเสาไฟฟ้าเข้าด้วยกันก่อน แล้วค่อยเดินสายจากเสาเข้าบ้าน
แตะจุดสีเหลืองเพื่อปักเสาไฟฟ้า
หม้อแปลงแต่ละลูกมีพิกัดกำลัง ให้แบ่งโหลดกัน
สายไฟมีจำกัด ให้หาเส้นทางที่สั้นที่สุด
ดึงสายแรงสูงมาจากสายป้อน อาคารขนาดใหญ่รับไฟแรงสูงโดยตรง
ตั้งหม้อแปลงที่จุดสีเหลืองเพื่อจ่ายไฟแรงต่ำ
สายที่ชำรุดจะทำให้ทั้งช่วงที่ต่ออยู่ถูกตัดไฟ
แตะสวิตช์บนสายเพื่อเปิดหรือปิด
สถานีตำรวจ สถานีดับเพลิง และโรงพยาบาลต้องมาก่อน
กู้ไฟอาคารเสริมด้วยเพื่อรับดาวเพิ่ม
สายป้อนจ่ายไฟได้ไม่พอ ให้หาแหล่งจ่ายอื่น
เครื่องกำเนิดไฟฟ้าเป็นแหล่งจ่ายแรงต่ำ ให้จ่ายตรงไปยังอาคารใกล้เคียง
มีเวลาจำกัด รีบหน่อย
สายป้อนแต่ละเส้นจ่ายไฟได้ไม่เท่ากัน เสาที่ใกล้ที่สุดอาจไม่ใช่คำตอบ
กู้ไฟครั้งแรก
จ่ายไฟให้บ้านสามหลัง
ตรอกเล็ก
เดินสายผ่านเสาไฟฟ้าไปให้ถึงบ้านที่อยู่ไกล
บ้านสวนห่างไกล
ปักเสาไฟฟ้าเพื่อต่อไฟให้บ้านเชิงเขา
ย่านอาคารพักอาศัย
แบ่งโหลดให้หม้อแปลงสองลูก
หมู่บ้านทางใต้
ต่อไฟให้ทั้งหมู่บ้านด้วยสายไฟที่มีจำกัด
หมู่บ้านจัดสรรใหม่
ดึงไฟแรงสูงเข้ามาแล้วตั้งหม้อแปลงใหม่
เหตุขัดข้องหน้าโรงเรียน
แยกช่วงที่ชำรุดออกแล้วสลับไปใช้สายสำรอง
ถนนหน่วยงานราชการ
กู้ไฟสถานีตำรวจและสถานีดับเพลิงก่อน
โรงพยาบาลทั่วไป
ใช้เครื่องกำเนิดไฟฟ้าฉุกเฉินกู้ไฟรอบโรงพยาบาล
ใจกลางเมือง
แบ่งอาคารขนาดใหญ่ให้สายป้อนสองเส้น
""")

lang("tr", "Türkçe", "Turkish", "machine", {"one": "{n} binaya yeniden elektrik geldi", "other": "{n} binaya yeniden elektrik geldi"}, """
Karanlığa gömülen şehre ışığı geri getir
Devam Et
Yeni Oyun
Dil Seçimi
Ayarlar'dan istediğin zaman değiştirebilirsin
Sv.{0}
Arz
Talep
Mevcut Görev
Onarım İlerlemesi
Tüm bölgelere elektrik verildi
Şirket
Göreve Çık
Elektrik Verilecek Bölgeler
Önce bir önceki bölgeye elektrik ver
Tüm zorunlu binalara elektrik ver
En fazla {0} harca
En fazla {0} m kablo kullan
İsteğe bağlı binalara da elektrik ver
Ekipman yükünü {0} veya altında tut
{0} saniye içinde elektrik ver
Onarım yapmadan elektrik ver
Çalışmayı bırakıp şehre dönülsün mü?
Tüm zorunlu binalara elektrik ulaşıyor
Hâlâ elektriği olmayan binalar var
Enerji Ver
Test Et
Atla
Arızalı kısım
Aşırı yük
Yetersiz güç
Bağlı değil
Alçak gerilim hattı
Kalın alçak gerilim hattı
Yüksek gerilim hattı
Ekipman Kur
Sök
Direk
Trafo
Büyük trafo
Acil durum jeneratörü
Hattı onar ({0})
Şalteri aç
Şalteri kapat
Kabloyu sök
Elektrik Geldi
Görev Başarısız
Harcama
İlk başarı ikramiyesi
Süre doldu
Şehir
Tekrar Dene
Sonraki Bölge
Açık
Kapalı
İptal
Tamam
Ayarlar
Sürüm {0}
Dil
Ses efektleri
Ortam sesi
Titreşim
Grafik kalitesi
Hareketi azalt
90° adımlarla döndür
Kayıt verisi
Sil
Tüm ilerleme silinecek. Devam edilsin mi?
Gizlilik ve Koşullar
Destek
Otomatik
Düşük
Orta
Yüksek
Ultra
Bu sürüm kişisel veri toplamaz. Oyun ilerlemesi yalnızca bu cihazda saklanır. Reklam ve satın alma henüz yoktur.
İletişim: {0}
Şirket Yönetimi
Tek kişilik elektrik tamircisi
Küçük elektrik taahhüt firması
Bölgesel elektrik şirketi
Büyük elektrik altyapı şirketi
Ulusal enerji kuruluşu
Küresel enerji grubu
Saatlik elektrik satış geliri
Son gelir ve giderler
Henüz kayıt yok
İş bedeli
Günlük ödül
Elektrik satış geliri
Günlük Ödül
{0}. Gün
Al
Sen yokken biriken elektrik satış geliri
Kayıt dosyası bozulmuştu, yedekten geri yüklendi
Çok uzak. Hattı bir direkten geçir
Bu ekipmana o gerilimde kablo bağlanamaz
Bir binaya yalnızca tek bağlantı hattı çekilebilir
Bütçe yetersiz
Kablo yetersiz
Bunlar zaten bağlı
Önce bu noktaya ekipman kur
Mevcut ekipman sökülemez
Önce bağlı kabloları sök
Bu bölgede kullanılamaz
Bu işlem yapılamaz
Kablo çekmek için trafodan eve doğru sürükle
Hepsini bağlayınca Test Et'e dokun
Alçak gerilim kablosu yalnızca 40 m gider. Uzak evler için direkten geç
Önce direkleri birbirine bağla, sonra direklerden evlere in
Direk dikmek için sarı noktaya dokun
Her trafonun bir kapasitesi var. Yükü paylaştır
Kablo sınırlı. En kısa yolu bul
Fiderden yüksek gerilim hattı çek. Büyük binalar yüksek gerilimi doğrudan alır
Alçak gerilim çıkarmak için sarı noktaya trafo kur
Arızalı hat, bağlı olduğu kısmın tamamını devre dışı bırakır
Açmak veya kapatmak için hat üzerindeki şaltere dokun
Önce polis, itfaiye ve hastaneler
Daha fazla yıldız için isteğe bağlı binalara da elektrik ver
Fider kapasitesi yetmiyor. Başka bir kaynak bul
Jeneratör alçak gerilim kaynağıdır. Yakındaki binaları doğrudan besle
Süre sınırlı. Acele et
Fiderlerin kapasitesi farklıdır. En yakın direk her zaman doğru değildir
İlk Görev
Üç eve elektrik ver
Ara Sokak
Direkler üzerinden uzaktaki evlere ulaş
Uzak Kır Evleri
Direk dikip yamaçtaki evleri bağla
Apartman Mahallesi
Yükü iki trafoya paylaştır
Güney Köyü
Sınırlı kabloyla tüm köyü bağla
Yeni Konut Sitesi
Yüksek gerilim çek ve yeni trafolar kur
Okulun Önündeki Arıza
Arızalı kısmı ayır ve yedek hat üzerinden besle
Kamu Kurumları Caddesi
Önce karakol ve itfaiyeye elektrik ver
Devlet Hastanesi
Acil durum jeneratörüyle hastane çevresine elektrik ver
Şehir Merkezi
Büyük binaları iki fidere paylaştır
""")

lang("pl", "Polski", "Polish", "machine", {"one": "{n} budynek znów ma prąd", "few": "{n} budynki znów mają prąd", "many": "{n} budynków znów ma prąd", "other": "{n} budynku znów ma prąd"}, """
Przywróć światło miastu pogrążonemu w ciemności
Kontynuuj
Nowa gra
Język
Możesz to zmienić w każdej chwili w ustawieniach
Poz.{0}
Podaż
Popyt
Bieżące zadanie
Postęp przywracania
Zasilanie przywrócono we wszystkich dzielnicach
Firma
Do akcji
Dzielnice bez prądu
Najpierw przywróć zasilanie w poprzedniej dzielnicy
Zasil wszystkie wymagane budynki
Wydaj najwyżej {0}
Zużyj najwyżej {0} m przewodu
Zasil także budynki opcjonalne
Obciążenie urządzeń najwyżej {0}
Przywróć zasilanie w {0} s
Przywróć zasilanie bez napraw
Przerwać prace i wrócić do miasta?
Wszystkie wymagane budynki mają zasilanie
Niektóre budynki wciąż nie mają prądu
Załącz
Test
Pomiń
Uszkodzony odcinek
Przeciążenie
Za mało mocy
Niepodłączony
Linia niskiego napięcia
Gruba linia niskiego napięcia
Linia średniego napięcia
Ustaw urządzenie
Usuń
Słup
Transformator
Duży transformator
Agregat awaryjny
Napraw linię ({0})
Otwórz łącznik
Zamknij łącznik
Usuń przewód
Zasilanie przywrócone
Nie udało się
Wydatki
Premia za pierwsze przywrócenie
Czas minął
Miasto
Jeszcze raz
Następna dzielnica
Wł.
Wył.
Anuluj
OK
Ustawienia
Wersja {0}
Język
Efekty dźwiękowe
Dźwięki otoczenia
Wibracje
Jakość grafiki
Ogranicz ruch
Obrót co 90°
Zapis gry
Usuń
Cały postęp zostanie usunięty. Kontynuować?
Prywatność i regulamin
Pomoc
Auto
Niska
Średnia
Wysoka
Ultra
Ta wersja nie zbiera danych osobowych. Postęp gry jest zapisywany tylko na tym urządzeniu. Reklam i zakupów jeszcze nie ma.
Kontakt: {0}
Zarządzanie firmą
Jednoosobowy zakład elektryczny
Mała firma elektroinstalacyjna
Regionalny zakład energetyczny
Duża spółka infrastruktury sieciowej
Krajowy koncern energetyczny
Globalna grupa energetyczna
Przychód ze sprzedaży energii na godzinę
Ostatnie wpływy i wydatki
Brak wpisów
Zapłata za roboty
Nagroda dzienna
Sprzedaż energii
Nagroda dzienna
Dzień {0}
Odbierz
Przychód ze sprzedaży energii zebrany pod twoją nieobecność
Plik zapisu był uszkodzony i został przywrócony z kopii zapasowej
Za daleko. Poprowadź linię przez słup
Do tego urządzenia nie można podłączyć przewodu o tym napięciu
Budynek może mieć tylko jedno przyłącze
Za mały budżet
Za mało przewodu
Te punkty są już połączone
Najpierw ustaw w tym miejscu urządzenie
Istniejących urządzeń nie można usunąć
Najpierw usuń podłączone przewody
Niedostępne w tej dzielnicy
Tego nie da się zrobić
Przeciągnij od transformatora do domu, aby poprowadzić przewód
Gdy wszystko jest podłączone, dotknij Test
Niskie napięcie sięga tylko 40 m. Do dalekich domów prowadź przez słup
Najpierw połącz słupy, potem poprowadź przyłącza do domów
Dotknij żółtego miejsca, aby postawić słup
Każdy transformator ma swoją moc. Rozdziel obciążenie
Przewodu jest mało. Znajdź najkrótszą drogę
Poprowadź średnie napięcie z linii zasilającej. Duże budynki biorą je bezpośrednio
Ustaw transformator na żółtym miejscu, aby wyprowadzić niskie napięcie
Uszkodzona linia wyłącza cały odcinek, do którego jest podłączona
Dotknij łącznika na linii, aby go otworzyć lub zamknąć
Policja, straż pożarna i szpitale mają pierwszeństwo
Zasil też budynki opcjonalne, aby zdobyć więcej gwiazdek
Linia zasilająca jest przeciążona. Znajdź inne źródło
Agregat to źródło niskiego napięcia. Zasil bezpośrednio pobliskie budynki
Czas jest ograniczony. Pospiesz się
Linie zasilające mają różną moc. Najbliższy słup nie zawsze jest właściwy
Pierwsza akcja
Doprowadź prąd do trzech domów
Zaułek
Dotrzyj do dalekich domów przez słupy
Odległe domy na wsi
Postaw słupy i podłącz domy na zboczu
Osiedle niskich bloków
Rozdziel obciążenie na dwa transformatory
Południowa wieś
Podłącz całą wieś przy małym zapasie przewodu
Nowe osiedle
Doprowadź średnie napięcie i ustaw nowe transformatory
Awaria przy szkole
Odłącz uszkodzony odcinek i zasil przez linię rezerwową
Ulica urzędów
Najpierw zasil policję i straż pożarną
Szpital ogólny
Użyj agregatu awaryjnego, aby zasilić okolice szpitala
Śródmieście
Rozdziel duże budynki między dwie linie zasilające
""")

lang("ms", "Bahasa Melayu", "Malay", "machine", {"other": "{n} bangunan kembali mendapat bekalan elektrik"}, """
Kembalikan cahaya ke bandar yang bergelap
Sambung
Permainan Baharu
Pilih Bahasa
Boleh ditukar bila-bila masa dalam Tetapan
Lv.{0}
Bekalan
Permintaan
Misi Semasa
Kemajuan Pemulihan
Semua daerah telah dipulihkan
Syarikat
Pulihkan
Daerah untuk Dipulihkan
Pulihkan daerah sebelumnya dahulu
Pulihkan semua bangunan wajib
Belanja tidak lebih daripada {0}
Guna wayar tidak lebih daripada {0} m
Pulihkan bangunan pilihan juga
Kekalkan beban peralatan tidak lebih daripada {0}
Pulihkan dalam masa {0} saat
Pulihkan tanpa pembaikan
Hentikan pemulihan dan kembali ke bandar?
Semua bangunan wajib menerima bekalan
Masih ada bangunan tanpa elektrik
Hidupkan Bekalan
Uji Bekalan
Langkau
Bahagian rosak
Beban lampau
Bekalan tidak cukup
Belum disambung
Talian voltan rendah
Talian voltan rendah tebal
Talian voltan tinggi
Pasang Peralatan
Tanggalkan
Tiang elektrik
Pengubah
Pengubah besar
Penjana kecemasan
Baiki talian ({0})
Buka suis
Tutup suis
Tanggalkan wayar
Bekalan Pulih
Pemulihan Gagal
Perbelanjaan
Bonus pemulihan pertama
Had masa telah tamat
Bandar
Cuba Lagi
Daerah Seterusnya
Hidup
Mati
Batal
OK
Tetapan
Versi {0}
Bahasa
Kesan bunyi
Bunyi persekitaran
Getaran
Kualiti grafik
Kurangkan gerakan
Putar setiap 90°
Data simpanan
Padam
Semua kemajuan akan dipadamkan. Teruskan?
Privasi & Terma
Sokongan
Automatik
Rendah
Sederhana
Tinggi
Ultra
Versi ini tidak mengumpul data peribadi. Kemajuan permainan hanya disimpan pada peranti ini. Iklan dan pembelian belum disertakan.
Hubungi: {0}
Pengurusan Syarikat
Juruelektrik persendirian
Kontraktor elektrik kecil
Syarikat elektrik wilayah
Syarikat besar infrastruktur elektrik
Perbadanan tenaga nasional
Kumpulan tenaga global
Pendapatan jualan elektrik sejam
Pendapatan dan perbelanjaan terkini
Belum ada rekod
Bayaran kontrak
Ganjaran harian
Pendapatan jualan elektrik
Ganjaran Harian
Hari {0}
Tuntut
Pendapatan jualan elektrik yang terkumpul semasa anda tiada
Fail simpanan rosak dan telah dipulihkan daripada sandaran
Terlalu jauh. Lalukan melalui tiang
Peralatan ini tidak boleh menerima wayar dengan voltan itu
Setiap bangunan hanya boleh ada satu talian servis
Bajet tidak mencukupi
Wayar tidak mencukupi
Kedua-duanya sudah bersambung
Pasang peralatan di tempat ini dahulu
Peralatan sedia ada tidak boleh ditanggalkan
Tanggalkan dahulu wayar yang bersambung
Tidak tersedia di daerah ini
Tindakan itu tidak boleh dilakukan
Seret dari pengubah ke rumah untuk menarik wayar
Apabila semua sudah bersambung, ketik Uji Bekalan
Wayar voltan rendah hanya sampai 40 m. Lalui tiang untuk rumah yang jauh
Sambungkan tiang-tiang dahulu, kemudian turunkan talian ke rumah
Ketik tempat kuning untuk mendirikan tiang
Setiap pengubah ada kapasiti. Bahagikan bebannya
Wayar terhad. Cari laluan terpendek
Tarik talian voltan tinggi dari penyuap. Bangunan besar menerima voltan tinggi terus
Letakkan pengubah di tempat kuning untuk mengeluarkan talian voltan rendah
Talian yang rosak memutuskan seluruh bahagian yang bersambung dengannya
Ketik suis pada talian untuk membuka atau menutupnya
Polis, bomba dan hospital didahulukan
Pulihkan bangunan pilihan untuk bintang tambahan
Kapasiti penyuap tidak cukup. Cari punca lain
Penjana ialah punca voltan rendah. Bekalkan terus bangunan berdekatan
Ada had masa. Cepat
Setiap penyuap ada kapasiti berbeza. Tiang terdekat tidak semestinya betul
Pemulihan Pertama
Salurkan elektrik ke tiga buah rumah
Lorong Belakang
Sampai ke rumah yang jauh melalui tiang
Rumah Desa Terpencil
Dirikan tiang untuk menyambung rumah di kaki bukit
Kawasan Rumah Pangsa
Bahagikan beban kepada dua pengubah
Kampung Selatan
Sambungkan seluruh kampung dengan wayar terhad
Taman Perumahan Baharu
Tarik voltan tinggi dan pasang pengubah baharu
Kerosakan di Hadapan Sekolah
Asingkan bahagian rosak dan alihkan melalui talian simpanan
Jalan Pejabat Awam
Pulihkan balai polis dan balai bomba dahulu
Hospital Besar
Guna penjana kecemasan untuk memulihkan kawasan hospital
Pusat Bandar
Bahagikan bangunan besar kepada dua penyuap
""")

lang("fil", "Filipino", "Filipino", "machine", {"one": "Nagkakuryente muli ang {n} gusali", "other": "Nagkakuryente muli ang {n} gusali"}, """
Ibalik ang liwanag sa lungsod na nabalot ng dilim
Ituloy
Bagong Laro
Pumili ng Wika
Mapapalitan ito anumang oras sa Mga Setting
Lv.{0}
Suplay
Pangangailangan
Kasalukuyang Misyon
Pagsulong ng Pagbabalik
Naibalik na ang kuryente sa lahat ng distrito
Kompanya
Ibalik
Mga Distritong Ibabalik
Ibalik muna ang kuryente sa naunang distrito
Ibalik ang kuryente sa lahat ng kailangang gusali
Gumastos ng hindi hihigit sa {0}
Gumamit ng hindi hihigit sa {0} m na kawad
Ibalik din ang kuryente sa mga opsiyonal na gusali
Panatilihing {0} pababa ang karga ng kagamitan
Ibalik sa loob ng {0} segundo
Ibalik nang walang pagkukumpuni
Ihinto ang pagbabalik at bumalik sa lungsod?
May suplay na ang lahat ng kailangang gusali
May mga gusali pang walang kuryente
Buksan ang Kuryente
Subukin
Laktawan
Sirang bahagi
Sobrang karga
Kulang ang suplay
Hindi nakakabit
Linyang mababang boltahe
Makapal na linyang mababang boltahe
Linyang mataas na boltahe
Magkabit ng Kagamitan
Alisin
Poste
Transpormer
Malaking transpormer
Pang-emerhensiyang generator
Kumpunihin ang linya ({0})
Buksan ang switch
Isara ang switch
Alisin ang kawad
Naibalik ang Kuryente
Nabigo ang Pagbabalik
Gastos
Bonus sa unang pagbabalik
Lumampas sa takdang oras
Lungsod
Subukang Muli
Susunod na Distrito
Bukas
Sarado
Kanselahin
OK
Mga Setting
Bersiyon {0}
Wika
Mga sound effect
Tunog ng paligid
Vibration
Kalidad ng graphics
Bawasan ang galaw
Iikot nang tig-90°
Naka-save na data
Burahin
Mabubura ang lahat ng progreso. Ituloy?
Privacy at Mga Tuntunin
Suporta
Awtomatiko
Mababa
Katamtaman
Mataas
Ultra
Hindi nangongolekta ng personal na data ang bersiyong ito. Sa device na ito lang naka-save ang progreso. Wala pang ads at pagbili.
Makipag-ugnayan: {0}
Pamamahala ng Kompanya
Solong elektrisyan
Maliit na kontratista sa kuryente
Panrehiyong kompanya ng kuryente
Malaking kompanya ng imprastruktura ng kuryente
Pambansang korporasyon ng enerhiya
Pandaigdigang grupo ng enerhiya
Kita sa benta ng kuryente kada oras
Mga kamakailang kita at gastos
Wala pang tala
Bayad sa kontrata
Pang-araw-araw na gantimpala
Kita sa benta ng kuryente
Pang-araw-araw na Gantimpala
Araw {0}
Kunin
Kita sa benta ng kuryente na naipon habang wala ka
Nasira ang save file at naibalik ito mula sa backup
Masyadong malayo. Padaanin sa poste
Hindi tumatanggap ng kawad na may ganoong boltahe ang kagamitang ito
Isang linya ng serbisyo lang ang puwede sa bawat gusali
Kulang ang badyet
Kulang ang kawad
Magkakabit na ang mga ito
Magkabit muna ng kagamitan sa puwestong ito
Hindi maaalis ang dati nang kagamitan
Alisin muna ang mga nakakabit na kawad
Hindi magagamit sa distritong ito
Hindi magagawa ang aksiyong iyon
I-drag mula sa transpormer papunta sa bahay para magkabit ng kawad
Kapag nakakabit na ang lahat, i-tap ang Subukin
Hanggang 40 m lang ang kawad na mababang boltahe. Dumaan sa poste para sa malalayong bahay
Pagkabitin muna ang mga poste, saka ibaba ang linya sa mga bahay
I-tap ang dilaw na puwesto para magtayo ng poste
May kapasidad ang bawat transpormer. Hatiin ang karga
Limitado ang kawad. Hanapin ang pinakamaikling daan
Humila ng linyang mataas na boltahe mula sa feeder. Direktang kumukuha nito ang malalaking gusali
Maglagay ng transpormer sa dilaw na puwesto para makapaglabas ng mababang boltahe
Pinuputol ng sirang linya ang buong bahaging nakakabit dito
I-tap ang switch sa linya para buksan o isara ito
Una ang pulis, bumbero, at ospital
Ibalik din ang mga opsiyonal na gusali para sa dagdag na bituin
Kulang ang kapasidad ng feeder. Humanap ng ibang pagkukunan
Mababang boltahe ang generator. Direktang suplayan ang malalapit na gusali
May takdang oras. Bilisan
Magkakaiba ang kapasidad ng mga feeder. Hindi laging tama ang pinakamalapit na poste
Unang Pagbabalik
Dalhan ng kuryente ang tatlong bahay
Eskinita
Abutin ang malalayong bahay sa pamamagitan ng mga poste
Malalayong Bahay sa Probinsiya
Magtayo ng mga poste para ikabit ang mga bahay sa paanan ng burol
Hanay ng mga Apartment
Hatiin ang karga sa dalawang transpormer
Nayon sa Timog
Ikabit ang buong nayon gamit ang limitadong kawad
Bagong Pabahay
Humila ng mataas na boltahe at magkabit ng mga bagong transpormer
Sira sa Tapat ng Paaralan
Ihiwalay ang sirang bahagi at ilipat sa reserbang linya
Kalye ng mga Tanggapang Pampubliko
Unahin ang istasyon ng pulis at ng bumbero
Pangkalahatang Ospital
Gamitin ang pang-emerhensiyang generator para ibalik ang kuryente sa paligid ng ospital
Sentro ng Lungsod
Hatiin ang malalaking gusali sa dalawang feeder
""")


def merge_v2():
    """0.2.0 에서 늘어난 문구(strings_v2.py)를 각 언어팩에 붙인다."""
    import strings_v2 as v2
    for code, pack in LANGS.items():
        lines = v2.V2[code].strip("\n").split("\n")
        assert len(lines) == len(v2.KEYS2), "%s: 추가 문구 %d줄 (기대 %d)" % (code, len(lines), len(v2.KEYS2))
        for key, line in zip(v2.KEYS2, lines):
            assert key not in pack["strings"], key
            pack["strings"][key] = line
        for key, source in v2.ALIAS.items():
            pack["strings"][key] = pack["strings"][source]
    return len(v2.KEYS2) + len(v2.ALIAS)


def main():
    extra = merge_v2()
    os.makedirs(OUT, exist_ok=True)
    for code, pack in LANGS.items():
        with open(os.path.join(OUT, code + ".json"), "w", encoding="utf-8") as f:
            json.dump(pack, f, ensure_ascii=False, indent=1)
    print("languages:", len(LANGS), "keys:", len(KEYS) + 1 + extra)


if __name__ == "__main__":
    main()
