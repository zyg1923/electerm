' Desktop fast start: reuse Vite/Electron if already up (build/start.js).
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
sh.CurrentDirectory = root
' 0 = hide console window
sh.Run "cmd /c node build\start.js", 0, False
