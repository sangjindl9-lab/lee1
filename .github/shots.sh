set -x
mkdir -p shots
adb shell settings put global hide_error_dialogs 1 || true
adb shell pm disable-user --user 0 com.google.android.apps.nexuslauncher || true
sleep 20
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS || true
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell appops set kr.eumsoft.filemanager2 MANAGE_EXTERNAL_STORAGE allow
adb shell 'mkdir -p /sdcard/Documents/현장사진 /sdcard/Documents/견적서 /sdcard/Download/자료 /sdcard/Music /sdcard/Movies /sdcard/Download/빈폴더1 /sdcard/Download/빈폴더2/안쪽'
for i in 1 2 3 4 5 6; do adb shell "screencap -p /sdcard/Pictures/photo_$i.png"; done
adb shell 'cp /sdcard/Pictures/photo_1.png /sdcard/Download/photo_1_복사본.png; cp /sdcard/Pictures/photo_2.png /sdcard/Documents/현장사진/photo_2.png'
adb shell 'echo 회의록 > /sdcard/Documents/회의록.txt; echo 메모 > /sdcard/Download/메모.txt'
adb shell 'dd if=/dev/urandom of=/sdcard/Download/백업.zip bs=1024 count=20480; dd if=/dev/urandom of=/sdcard/Movies/현장영상.mp4 bs=1024 count=40960; dd if=/dev/urandom of=/sdcard/Documents/견적서/견적서_2026.pdf bs=1024 count=900'
adb shell content call --uri content://media --method scan_volume --arg external_primary || true
sleep 5
W=$(adb shell wm size | grep -o '[0-9]*x[0-9]*' | tail -1); X=${W%x*}; Y=${W#*x}
tap() { adb shell input tap $((X*$1/100)) $((Y*$2/100)); }
shot() { adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null; sleep 4; adb exec-out screencap -p > shots/$1.png; }
start() { adb shell am force-stop kr.eumsoft.filemanager2; adb shell am start -n kr.eumsoft.filemanager2/.MainActivity; sleep 5; }
taptext() {
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  local b
  b=$(adb shell cat /sdcard/ui.xml | sed 's/>/>\n/g' | grep "text=\"$1\"" | head -1 | grep -o 'bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"' | grep -o '[0-9]*' | tr '\n' ' ')
  local x1 y1 x2 y2
  read -r x1 y1 x2 y2 <<< "$b"
  if [ -n "$y2" ]; then adb shell input tap $(( (x1+x2)/2 )) $(( (y1+y2)/2 )); else echo "taptext: '$1' not found"; return 1; fi
}

# 01 홈
start; shot 01_home
# 02 폴더 탐색
start; tap 50 30; sleep 2; shot 02_browse
# 03 사진 카테고리
start; taptext "이미지" || tap 15 58; sleep 4; shot 03_images
# 04 저장소 분석 - 큰 파일
start; taptext "공간 정리하기" || tap 46 89; sleep 8; shot 04_analysis_large
# 05 중복 파일
taptext "중복 파일"; sleep 3; taptext "검사 시작" || true; sleep 30; shot 05_duplicates
# 06 빈 폴더
taptext "빈 폴더"; sleep 10; shot 06_empty_folders
# 07 종류별 용량
taptext "종류별 용량"; sleep 8; shot 07_types
# 08 검색 + 유형 필터
start; taptext "파일 이름으로 검색" || tap 50 22; sleep 3
adb shell input text "photo"; sleep 1; adb shell input keyevent 66; sleep 6
shot 08_search_all
taptext "사진" || true; sleep 3; shot 09_search_photo
# 10 PC 연결
start; taptext "PC 연결" && sleep 4 && shot 10_connect
# 11 클라우드
start; taptext "클라우드" && sleep 4 && shot 11_cloud
ls -la shots
