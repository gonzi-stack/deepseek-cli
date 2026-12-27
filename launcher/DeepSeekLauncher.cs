using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace DeepSeekCLI
{
    static class Program
    {
        private const int STD_OUTPUT_HANDLE = -11;
        private const uint ENABLE_VIRTUAL_TERMINAL_PROCESSING = 0x0004;

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GetStdHandle(int nStdHandle);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GetConsoleMode(IntPtr hConsoleHandle, out uint lpMode);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool SetConsoleMode(IntPtr hConsoleHandle, uint dwMode);

        static void EnableAnsi()
        {
            try
            {
                IntPtr handle = GetStdHandle(STD_OUTPUT_HANDLE);
                uint mode;
                if (GetConsoleMode(handle, out mode))
                {
                    SetConsoleMode(handle, mode | ENABLE_VIRTUAL_TERMINAL_PROCESSING);
                }
            }
            catch
            {
                // Ignorar si no es una consola interactiva
            }
        }

        [STAThread]
        static int Main(string[] args)
        {
            Console.Title = "DeepSeek Code CLI";
            Console.OutputEncoding = Encoding.UTF8;
            Console.InputEncoding = Encoding.UTF8;
            EnableAnsi();

            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            string cliEntry = Path.Combine(exeDir, "bin", "ds.mjs");

            if (!File.Exists(cliEntry))
            {
                cliEntry = Path.GetFullPath(Path.Combine(exeDir, "..", "bin", "ds.mjs"));
            }

            if (!File.Exists(cliEntry))
            {
                Console.Error.WriteLine("No se encontró bin\\ds.mjs junto al ejecutable.");
                Console.WriteLine("Presiona Enter para salir...");
                Console.ReadLine();
                return 1;
            }

            string extraArgs = "";
            if (args.Length > 0)
            {
                var sb = new StringBuilder();
                foreach (var a in args)
                {
                    sb.Append(' ').Append(a.Contains(" ") ? "\"" + a + "\"" : a);
                }
                extraArgs = sb.ToString();
            }

            var nodePsi = new ProcessStartInfo
            {
                FileName = "node",
                Arguments = string.Format("\"{0}\"{1}", cliEntry, extraArgs),
                WorkingDirectory = Directory.Exists(Environment.CurrentDirectory)
                    ? Environment.CurrentDirectory
                    : Path.GetDirectoryName(Path.GetDirectoryName(cliEntry)),
                UseShellExecute = false
            };

            try
            {
                using (var proc = Process.Start(nodePsi))
                {
                    proc.WaitForExit();
                    return proc.ExitCode;
                }
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("Error iniciando node: " + ex.Message);
                Console.WriteLine("Presiona Enter para salir...");
                Console.ReadLine();
                return 1;
            }
        }
    }
}
