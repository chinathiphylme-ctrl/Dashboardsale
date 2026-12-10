# Used by SYNC_PANCAKE_NOW.bat: wait for the task "Hylme Pancake Sync", show elapsed time and new log lines.
# Keep this file ASCII (Windows PowerShell 5.1 reads a BOM-less script as ANSI).
param([int]$Before = 0)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$log = Join-Path $PSScriptRoot '..\private\pancake_sync.log'
$t0 = Get-Date
$n = $Before
Start-Sleep 2
function Show-New {
  if (-not (Test-Path $log)) { return }
  $all = @(Get-Content -Encoding UTF8 $log)
  if ($all.Count -gt $script:n) {
    Write-Host ("`r" + (' ' * 30) + "`r") -NoNewline
    $all[$script:n..($all.Count - 1)] | ForEach-Object { Write-Host ('  ' + $_) }
    $script:n = $all.Count
  }
}
while ((Get-ScheduledTask -TaskName 'Hylme Pancake Sync').State -eq 'Running') {
  Show-New
  Write-Host ("`r  ... {0:mm\:ss}" -f ((Get-Date) - $t0)) -NoNewline
  Start-Sleep 2
}
Show-New
Write-Host ("`r  ({0:mm\:ss})          " -f ((Get-Date) - $t0))
