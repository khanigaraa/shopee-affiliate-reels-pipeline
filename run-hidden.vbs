' Menjalankan script tanpa memunculkan jendela hitam (dipakai Task Scheduler)
' Argumen: file script yang dijalankan, misalnya src\stats.js
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")

' Folder proyek = folder tempat file .vbs ini berada
sh.CurrentDirectory = fso.GetParentFolderName(WScript.ScriptFullName)

node = sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\nodejs\node.exe"
If Not fso.FileExists(node) Then node = "node"

If WScript.Arguments.Count > 0 Then script = WScript.Arguments(0)
If script = "" Then WScript.Quit 1
sh.Run """" & node & """ " & script, 0, True
