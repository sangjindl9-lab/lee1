using System;
using System.Collections.Generic;

namespace Blackout.Tests
{
    /// <summary>외부 패키지 없이 쓰는 아주 작은 테스트 도구.</summary>
    public static class T
    {
        public static int Passed, Failed;
        public static readonly List<string> Lines = new List<string>();
        static string section = "";
        static int sectionPassed, sectionFailed;

        public static void Section(string name)
        {
            Flush();
            section = name;
        }

        public static void Flush()
        {
            if (section.Length > 0)
            {
                string line = (sectionFailed == 0 ? "통과" : "실패") + " | " + section + " | " + sectionPassed + "/" + (sectionPassed + sectionFailed);
                Lines.Add(line);
                Console.WriteLine(line);
            }
            section = "";
            sectionPassed = sectionFailed = 0;
        }

        public static void Check(bool condition, string what)
        {
            if (condition) { Passed++; sectionPassed++; return; }
            Failed++; sectionFailed++;
            Console.WriteLine("  ✗ [" + section + "] " + what);
        }

        public static void Eq<TValue>(TValue actual, TValue expected, string what)
        {
            Check(EqualityComparer<TValue>.Default.Equals(actual, expected), what + " — 기대 " + expected + ", 실제 " + actual);
        }

        public static void Near(double actual, double expected, string what)
        {
            Check(Math.Abs(actual - expected) < 1e-6, what + " — 기대 " + expected + ", 실제 " + actual);
        }
    }
}
