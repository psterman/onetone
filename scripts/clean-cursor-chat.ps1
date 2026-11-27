[CmdletBinding()]
param(
  [switch]$Execute,
  [string]$BackupRoot = "D:\cursor备份"
)

$ErrorActionPreference = 'Stop'
$cursorRoot = Join-Path $env:APPDATA 'Cursor'
$global = Join-Path $cursorRoot 'User\globalStorage'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backup = Join-Path $BackupRoot "cursor-chat-$stamp"

if (-not (Test-Path $global)) { throw "Cursor globalStorage not found: $global" }
$cursor = Get-Process Cursor -ErrorAction SilentlyContinue
if ($cursor) { throw 'Please fully exit Cursor before running this script.' }

$dbs = @(
  (Join-Path $global 'state.vscdb'),
  (Join-Path $global 'conversation-search.db')
) | Where-Object { Test-Path $_ }

Write-Host "Backup destination: $backup"
Write-Host "Databases found:"
$dbs | ForEach-Object { Write-Host ("  {0} ({1:N1} MB)" -f $_, ((Get-Item $_).Length / 1MB)) }

if (-not $Execute) {
  Write-Host ''
  Write-Host 'DRY RUN: no files changed.' -ForegroundColor Yellow
  Write-Host 'Run again with -Execute to create the backup and clean chat data.'
  exit 0
}

New-Item -ItemType Directory -Force -Path $backup | Out-Null
foreach ($db in $dbs) {
  Copy-Item $db $backup -Force
  foreach ($suffix in @('-wal','-shm')) {
    $sidecar = "$db$suffix"
    if (Test-Path $sidecar) { Copy-Item $sidecar $backup -Force }
  }
}
Copy-Item (Join-Path $env:USERPROFILE '.cursor') (Join-Path $backup 'cursor-user') -Recurse -Force -ErrorAction SilentlyContinue
@("Created: $(Get-Date -Format o)", "Original Cursor root: $cursorRoot", "This backup contains the databases before chat cleanup.", "Restore by copying the backed-up files back while Cursor is closed.") |
  Set-Content (Join-Path $backup 'README.txt') -Encoding UTF8

$helper = Join-Path $PSScriptRoot 'clean-cursor-chat.py'
if (-not (Test-Path $helper)) { throw "Missing helper: $helper" }
py $helper --state (Join-Path $global 'state.vscdb') --search (Join-Path $global 'conversation-search.db')
if ($LASTEXITCODE -ne 0) { throw 'Database cleanup failed. The backup is still available.' }

Write-Host "Chat cleanup completed. Backup kept at: $backup" -ForegroundColor Green
