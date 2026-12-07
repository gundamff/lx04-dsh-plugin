<#
.SYNOPSIS
  Start the LX04 OneBot v11 -> official DSH headless temporary bridge on Windows (no hardcoded secrets or personal paths).

.DESCRIPTION
  Runs python/onebot_dsh_bridge.py on parallel ports (default OneBot WS :6203,
  local reply HTTP :6204) so an existing AstrBot reverse-WS (:6200) is untouched.
  Calls official `dsh --profile headless --permission-mode read-only --approval-policy never --json`
  with prompts passed via stdin (`-`) to avoid Windows argv truncation at newlines.
  Not DSH Tavern.

  Environment variables (or pass matching parameters):
    LX04_DSH_CMD         Path to dsh.cmd / dsh executable (fallback: DSH_CMD)
    DSH_HOME             Optional DSH home directory
    LX04_GROKBOT_PYTHON  Optional path to lx04-grokbot-plugin/python (defaults to sibling checkout)
    LX04_DSH_PROXY       Optional proxy URL (fallbacks: HTTPS_PROXY, HTTP_PROXY)

.EXAMPLE
  $env:LX04_DSH_CMD = "<path-to-dsh>\dsh.cmd"
  .\scripts\start_dsh_bridge.ps1 -VerboseLog
#>
[CmdletBinding()]
param(
    [string]$BindHost = "127.0.0.1",
    [int]$Port = 6203,
    [string]$ReplyHost = "127.0.0.1",
    [int]$ReplyPort = 6204,
    [double]$Timeout = 90,
    [string]$DshCmd = "",
    [string]$DshHome = "",
    [string]$GrokbotPython = "",
    [string]$Proxy = "",
    [switch]$VerboseLog
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot

$PythonCmd = Get-Command python -ErrorAction SilentlyContinue
if (-not $PythonCmd) {
    $PythonCmd = Get-Command py -ErrorAction SilentlyContinue
}
if (-not $PythonCmd) {
    Write-Error "Python 3 not found in PATH. Install Python 3.11+ and retry."
    exit 1
}

if ($DshCmd) { $env:LX04_DSH_CMD = $DshCmd }
if ($DshHome) { $env:DSH_HOME = $DshHome }
if ($GrokbotPython) { $env:LX04_GROKBOT_PYTHON = $GrokbotPython }
if ($Proxy) { $env:LX04_DSH_PROXY = $Proxy }

$EffectiveDshCmd = if ($env:LX04_DSH_CMD) { $env:LX04_DSH_CMD } elseif ($env:DSH_CMD) { $env:DSH_CMD } else { "" }
if (-not $EffectiveDshCmd -or -not (Test-Path -LiteralPath $EffectiveDshCmd)) {
    Write-Error "LX04_DSH_CMD (or DSH_CMD) is not set or does not point to an existing dsh executable."
    exit 1
}

$BridgeScript = Join-Path $RepoRoot "python\onebot_dsh_bridge.py"
$RuntimeDir = Join-Path $RepoRoot "runtime"
$ArgsList = @(
    $BridgeScript,
    "--host", $BindHost,
    "--port", "$Port",
    "--reply-host", $ReplyHost,
    "--reply-port", "$ReplyPort",
    "--timeout", "$Timeout",
    "--runtime-dir", $RuntimeDir
)
if ($VerboseLog) {
    $ArgsList += "-v"
}

Write-Host "[info] Starting LX04 OneBot -> official DSH headless bridge on ws://${BindHost}:${Port}/ws" -ForegroundColor Cyan
Write-Host "[info] AstrBot default port 6200 is untouched. Switch lx04-onebot back to :6200 after testing. Press Ctrl+C to stop." -ForegroundColor Cyan

Push-Location $RepoRoot
try {
    & $PythonCmd.Source @ArgsList
    exit $LASTEXITCODE
}
finally {
    Pop-Location
}
