' Double-click: starts Vite+Electron in background, no leftover windows.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
sh.CurrentDirectory = root
' Show a brief console for progress; it closes automatically when node exits.
sh.Run "cmd /c node build\restart.js", 1, True
