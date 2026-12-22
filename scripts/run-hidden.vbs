Set sh = CreateObject("WScript.Shell")
If WScript.Arguments.Count > 0 Then
  psFile = WScript.Arguments(0)
  sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & psFile & """", 0, False
End If
