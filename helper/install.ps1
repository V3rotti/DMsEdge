# Installiert den DMsEdge-Helfer für den angemeldeten Benutzer (ohne Adminrechte).
# Er startet unsichtbar mit Windows. Deinstallation: uninstall.ps1
param([string]$Target = "$env:LOCALAPPDATA\DMsEdge\app", [switch]$NoAutostart)
$ErrorActionPreference = 'Stop'
$node = (Get-Command node -ErrorAction Stop).Source
$repo = Split-Path $PSScriptRoot -Parent

# Ein laufender Helfer muss weg, sonst liefert der alte Prozess die neuen Dateien aus.
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -like "*$Target\helper\server.mjs*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Confirm:$false }

# Außerhalb von OneDrive, damit nichts synchronisiert oder gesperrt wird.
New-Item -ItemType Directory -Force "$Target\helper", "$Target\scripts" | Out-Null
Copy-Item "$PSScriptRoot\*.mjs", "$PSScriptRoot\page.html", "$PSScriptRoot\package.json" "$Target\helper" -Force
Copy-Item "$repo\scripts\*.mjs" "$Target\scripts" -Force
Copy-Item "$repo\style.css" $Target -Force
Push-Location "$Target\helper"
try {
  & npm install --omit=dev --no-fund --no-audit
  if ($LASTEXITCODE -ne 0) { throw 'npm install ist fehlgeschlagen.' }
} finally { Pop-Location }

if ($NoAutostart) { Write-Host "Kopiert nach $Target (ohne Autostart)."; return }

$link = (New-Object -ComObject WScript.Shell).CreateShortcut("$([Environment]::GetFolderPath('Startup'))\DMsEdge Helper.lnk")
$link.TargetPath = "$env:SystemRoot\System32\conhost.exe"
$link.Arguments = "--headless `"$node`" `"$Target\helper\server.mjs`""
$link.WorkingDirectory = "$Target\helper"
$link.Save()
Start-Process $link.TargetPath -ArgumentList $link.Arguments -WorkingDirectory $link.WorkingDirectory
Start-Sleep -Seconds 2
Start-Process 'http://127.0.0.1:47800/setup'
Write-Host 'Fertig. Der Helfer läuft und startet künftig mit Windows.'
