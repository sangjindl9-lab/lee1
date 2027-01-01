using System;
using System.IO;

namespace Blackout.Tests
{
    public static class Program
    {
        public static int Main(string[] args)
        {
            string root = args.Length > 0 ? args[0] : Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..");
            root = Path.GetFullPath(root);
            CoreTests.Run();
            EmpireTests.Run(root);
            DataTests.Run(root);
            T.Flush();
            Console.WriteLine();
            Console.WriteLine("합계: 통과 " + T.Passed + ", 실패 " + T.Failed);
            string report = Path.Combine(root, "Docs", "generated");
            Directory.CreateDirectory(report);
            File.WriteAllLines(Path.Combine(report, "domain-tests.txt"), T.Lines);
            return T.Failed == 0 ? 0 : 1;
        }
    }
}
