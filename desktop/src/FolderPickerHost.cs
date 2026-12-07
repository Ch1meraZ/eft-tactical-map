using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace EftTacticalMap.Desktop
{
    [ComVisible(true)]
    [ClassInterface(ClassInterfaceType.AutoDual)]
    public sealed class FolderPickerHost
    {
        public string PickFolder(string initial)
        {
            string result = null;
            Exception error = null;
            Thread thread = new Thread(delegate()
            {
                try
                {
                    result = PickFolderOnSta(initial);
                }
                catch (Exception ex)
                {
                    error = ex;
                }
            });
            thread.SetApartmentState(ApartmentState.STA);
            thread.IsBackground = true;
            thread.Start();
            thread.Join();
            if (error != null)
            {
                throw error;
            }
            return result;
        }

        private static string PickFolderOnSta(string initial)
        {
            IFileDialog dialog = null;
            try
            {
                dialog = (IFileDialog)Activator.CreateInstance(
                    Type.GetTypeFromCLSID(new Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")));
                dialog.SetOptions(
                    0x00000020 | // FOS_PICKFOLDERS
                    0x00000040 | // FOS_FORCEFILESYSTEM
                    0x00000008 | // FOS_NOCHANGEDIR
                    0x00000800); // FOS_PATHMUSTEXIST
                dialog.SetTitle("选择文件夹");

                if (!string.IsNullOrEmpty(initial))
                {
                    try
                    {
                        IShellItem folder;
                        Guid iid = typeof(IShellItem).GUID;
                        if (SHCreateItemFromParsingName(initial, IntPtr.Zero, ref iid, out folder) == 0
                            && folder != null)
                        {
                            dialog.SetFolder(folder);
                            Marshal.ReleaseComObject(folder);
                        }
                    }
                    catch (Exception)
                    {
                    }
                }

                IntPtr owner = GetForegroundWindow();
                int hr = dialog.Show(owner);
                if (hr != 0)
                {
                    return null;
                }
                IShellItem item;
                if (dialog.GetResult(out item) != 0 || item == null)
                {
                    return null;
                }
                try
                {
                    string path;
                    if (item.GetDisplayName(0x80058000, out path) == 0) // SIGDN_FILESYSPATH
                    {
                        return path;
                    }
                }
                finally
                {
                    Marshal.ReleaseComObject(item);
                }
                return null;
            }
            catch (COMException)
            {
                return PickFolderFallback(initial);
            }
            finally
            {
                if (dialog != null)
                {
                    Marshal.ReleaseComObject(dialog);
                }
            }
        }

        private static string PickFolderFallback(string initial)
        {
            using (FolderBrowserDialog dialog = new FolderBrowserDialog())
            {
                dialog.Description = "选择文件夹";
                dialog.ShowNewFolderButton = true;
                if (!string.IsNullOrEmpty(initial) && System.IO.Directory.Exists(initial))
                {
                    dialog.SelectedPath = initial;
                }
                return dialog.ShowDialog() == DialogResult.OK ? dialog.SelectedPath : null;
            }
        }

        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        private static extern int SHCreateItemFromParsingName(
            string pszPath, IntPtr pbc, ref Guid riid,
            [MarshalAs(UnmanagedType.Interface)] out IShellItem ppv);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [ComImport]
        [Guid("42f85136-db7e-439c-85f1-e4075d135fc8")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IFileDialog
        {
            [PreserveSig] int Show(IntPtr parent);
            [PreserveSig] int SetFileTypes(uint cFileTypes, IntPtr rgFilterSpec);
            [PreserveSig] int SetFileTypeIndex(uint iFileType);
            [PreserveSig] int GetFileTypeIndex(out uint piFileType);
            [PreserveSig] int Advise(IntPtr pfde, out uint pdwCookie);
            [PreserveSig] int Unadvise(uint dwCookie);
            [PreserveSig] int SetOptions(uint fos);
            [PreserveSig] int GetOptions(out uint pfos);
            [PreserveSig] int SetDefaultFolder(IShellItem psi);
            [PreserveSig] int SetFolder(IShellItem psi);
            [PreserveSig] int GetFolder(out IShellItem ppsi);
            [PreserveSig] int GetCurrentSelection(out IShellItem ppsi);
            [PreserveSig] int SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
            [PreserveSig] int GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
            [PreserveSig] int SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
            [PreserveSig] int SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
            [PreserveSig] int SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
            [PreserveSig] int GetResult(out IShellItem ppsi);
            [PreserveSig] int AddPlace(IShellItem psi, int fdap);
            [PreserveSig] int SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string pszDefaultExtension);
            [PreserveSig] int Close(int hr);
            [PreserveSig] int SetClientGuid(ref Guid guid);
            [PreserveSig] int ClearClientData();
            [PreserveSig] int SetFilter(IntPtr pFilter);
        }

        [ComImport]
        [Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IShellItem
        {
            [PreserveSig] int BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
            [PreserveSig] int GetParent(out IShellItem ppsi);
            [PreserveSig] int GetDisplayName(uint sigdnName,
                [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
            [PreserveSig] int GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
            [PreserveSig] int Compare(IShellItem psi, uint hint, out int piOrder);
        }
    }
}
