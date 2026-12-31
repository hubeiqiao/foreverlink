// Windows locks the running executable. Wait for the confirmation window and both
// PyInstaller processes to quit before removing the program and its Apps entry.
var files = new ActiveXObject("Scripting.FileSystemObject");
var shell = new ActiveXObject("WScript.Shell");
var home = files.GetParentFolderName(WScript.ScriptFullName);
var exe = files.BuildPath(home, "ForeverLink.exe");
var child = shell.Exec('"' + exe + '" --remove');
while (child.Status === 0) WScript.Sleep(200);
if (child.ExitCode !== 0) WScript.Quit(child.ExitCode);
for (var i = 0; i < 50 && files.FileExists(exe); i++) {
    try { files.DeleteFile(exe); } catch (busy) { WScript.Sleep(200); }
}
if (files.FileExists(exe)) {
    shell.Popup("Close ForeverLink and try again.\n\u8bf7\u5173\u95ed ForeverLink \u540e\u91cd\u8bd5\u3002", 0, "ForeverLink", 48);
    WScript.Quit(1);
}
shell.RegDelete("HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\ForeverLink\\");
files.DeleteFile(WScript.ScriptFullName);
// Kept settings or anything else in the folder keep the folder too.
var folder = files.GetFolder(home);
if (folder.Files.Count + folder.SubFolders.Count === 0) {
    shell.CurrentDirectory = folder.ParentFolder.Path;
    try { folder.Delete(); } catch (busy) {}
}
