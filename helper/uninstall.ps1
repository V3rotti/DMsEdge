$target = "$env:LOCALAPPDATA\DMsEdge\app"
Remove-Item "$([Environment]::GetFolderPath('Startup'))\DMsEdge Helper.lnk" -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -like "*$target\helper\server.mjs*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Confirm:$false }
Remove-Item -Recurse -Force $target -ErrorAction SilentlyContinue
Write-Host 'Helfer entfernt. Einstellungen und Soundboard in %APPDATA%\DMsEdge bleiben.'
