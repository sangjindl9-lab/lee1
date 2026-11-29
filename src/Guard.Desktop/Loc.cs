using System.Collections.Generic;

namespace Guard.Desktop;

/// <summary>화면 문자열 (한국어 기본, 영어 추가). 메뉴·주요 버튼·제목을 번역한다.</summary>
public static class Loc
{
    public static string Lang { get; set; } = "ko";

    static readonly Dictionary<string, string> En = new()
    {
        ["메인 대시보드"] = "Dashboard", ["엑셀 문서 보호"] = "Excel Protection", ["전체 업무 문서 보호"] = "Business Documents", ["파일 및 폴더 보호"] = "Files & Folders",
        ["프로그램 실행 제한"] = "Program Control", ["USB 및 외부장치 보호"] = "USB & Devices", ["드라이브 보호"] = "Drive Protection", ["사용자 계정별 권한"] = "Accounts",
        ["자동 보호 설정"] = "Auto Protection", ["엑셀 접근 기록"] = "Excel Access Log", ["전체 접근 기록"] = "Full Access Log", ["관리자 비밀번호 설정"] = "Admin Password",
        ["단축키 설정"] = "Hotkey", ["암호화 저장소"] = "Encrypted Vault", ["백업 및 복구"] = "Backup & Recovery", ["시스템 상태 점검"] = "System Check",
        ["프로그램 업데이트"] = "Update", ["설정 관리자"] = "Settings Manager",
        ["보호 켜기"] = "Protect now", ["보호 해제"] = "Turn off", ["임시 해제"] = "Unlock temporarily", ["로그인"] = "Sign in", ["저장"] = "Save",
        ["보호 중"] = "PROTECTED", ["정상 모드"] = "NORMAL MODE", ["보호 미완료"] = "INCOMPLETE", ["임시 해제 중"] = "TEMPORARILY UNLOCKED",
        ["추가"] = "Add", ["삭제"] = "Remove", ["새로고침"] = "Refresh", ["로그아웃"] = "Sign out",
    };

    public static string T(string ko) => Lang == "en" && En.TryGetValue(ko, out var e) ? e : ko;
}
