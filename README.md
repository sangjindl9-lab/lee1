# 이음 PC가드 (EUM PC GUARD) V2.0

Windows 10/11 (x64·ARM64) 무단 사용 방지 및 문서 접근 보호 프로그램.
PC 주인이 자리를 비운 동안 다른 사람이 엑셀·업무 문서·지정 프로그램·USB 에 접근하지 못하도록 **NTFS 파일 권한**으로 차단합니다.

- 관리자 단축키 `Ctrl+Alt+Shift+F12` (설정에서 변경 가능)
- 공용 기본 비밀번호는 없습니다. 설치 후 처음 관리자 화면을 열면 아이디·비밀번호를 직접 정합니다.
- 설치 파일: GitHub Releases `pcguard-v2.0.*` (EumPcGuard-Installer.exe, x64/ARM64 MSI)
- 문서: `docs/관리자사용설명서.md`, `docs/비상복구설명서.md`, `docs/기술설계서.md`, `docs/테스트결과보고서.md`

## 빌드
```
dotnet build EumPcGuard.sln -c Release
dotnet run --project tests/Guard.Tests -c Release          # 관리자 권한 PowerShell 에서 실행하면 실제 ACL 테스트 포함
```
설치 패키지는 `.github/workflows/eum-pcguard.yml` 이 Windows 러너에서 자동으로 만듭니다.
