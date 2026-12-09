# Double-click Boot-BlkSpace.bat. This file is the engine behind that button.
# A child should never open this file.
$ErrorActionPreference = "Stop"

function Show-Note {
  param(
    [string]$Text,
    [string]$Title,
    [ValidateSet("Info", "Warn")]
    [string]$Kind = "Info"
  )
  Add-Type -AssemblyName System.Windows.Forms
  $icon = [System.Windows.Forms.MessageBoxIcon]::Information
  if ($Kind -eq "Warn") {
    $icon = [System.Windows.Forms.MessageBoxIcon]::Warning
  }
  [System.Windows.Forms.MessageBox]::Show(
    $Text,
    $Title,
    [System.Windows.Forms.MessageBoxButtons]::OK,
    $icon
  ) | Out-Null
}

function Get-BunExe {
  $known = Join-Path $env:USERPROFILE ".bun\bin\bun.exe"
  if (Test-Path -LiteralPath $known) {
    return $known
  }
  $cmd = Get-Command bun.exe -ErrorAction SilentlyContinue
  if ($cmd) {
    return $cmd.Source
  }
  return $null
}

function Test-YardUp {
  param([string]$Url)
  try {
    $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3
    return ($response.StatusCode -eq 200)
  } catch {
    return $false
  }
}

function Wait-YardUp {
  param(
    [string]$Url,
    [int]$Seconds
  )
  $deadline = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $deadline) {
    if (Test-YardUp -Url $Url) {
      return $true
    }
    Start-Sleep -Milliseconds 500
  }
  return $false
}

function Open-Yard {
  param([string]$Url)
  Start-Process $Url | Out-Null
}

# Captured at script scope. Inside Main, MyInvocation is the function, not this file.
$BootScriptPath = $MyInvocation.MyCommand.Path

function Main {
  $bootDir = Split-Path -Parent $BootScriptPath
  $repo = (Resolve-Path (Join-Path $bootDir "..")).Path
  $code = Join-Path $repo "Code-Companion"
  $url = "http://127.0.0.1:24442/"

  $bun = Get-BunExe
  if (-not $bun) {
    Show-Note -Kind Warn -Title "Ask a grown-up" -Text "BlkSpace did not turn on.`r`n`r`nBun is not on this computer.`r`nA grown-up installs Bun from bun.sh, then you double-click Boot BlkSpace again."
    exit 1
  }

  if (-not (Test-Path -LiteralPath (Join-Path $code "package.json"))) {
    Show-Note -Kind Warn -Title "Ask a grown-up" -Text "BlkSpace did not turn on.`r`n`r`nThe BlkSpace folder is not next to this button.`r`nShow this message to a grown-up."
    exit 1
  }

  if (Test-YardUp -Url $url) {
    Open-Yard -Url $url
    Show-Note -Title "You did it" -Text "BlkSpace is already on.`r`n`r`nA page just opened.`r`nYou did it when the big words say:`r`nA page for your campus`r`n`r`nThe browser tab starts with BKSPC.`r`nClick OK."
    exit 0
  }

  if (-not (Test-Path -LiteralPath (Join-Path $code "node_modules"))) {
    Write-Host ""
    Write-Host "  FIRST TIME."
    Write-Host "  Leave this window open."
    Write-Host "  This can take a few minutes."
    Write-Host ""
    & $bun install --frozen-lockfile
    if ($LASTEXITCODE -ne 0) {
      Show-Note -Kind Warn -Title "Ask a grown-up" -Text "The first-time download did not finish.`r`n`r`nLeave this window open and show it to a grown-up."
      exit 1
    }
  }

  $helper = Join-Path $bootDir "start-yard-window.bat"
  $argLine = '"' + $code + '" "' + $bun + '"'
  Start-Process -FilePath $helper -ArgumentList $argLine | Out-Null

  Write-Host ""
  Write-Host "  Starting the yard. Please wait."
  Write-Host "  Do not close the window that says LEAVE THIS OPEN."
  Write-Host ""

  if (-not (Wait-YardUp -Url $url -Seconds 120)) {
    Show-Note -Kind Warn -Title "Ask a grown-up" -Text "The yard did not turn on.`r`n`r`nLook at the black window named LEAVE THIS OPEN.`r`nShow that window to a grown-up.`r`nDo not close it."
    exit 1
  }

  Open-Yard -Url $url
  Show-Note -Title "You did it" -Text "The yard is on.`r`n`r`nYou did it when the big words say:`r`nA page for your campus`r`n`r`nThe browser tab starts with BKSPC.`r`n`r`nLeave the black window open.`r`nIts title says LEAVE THIS OPEN.`r`nClosing that window turns the yard off."
  exit 0
}

if ($MyInvocation.InvocationName -ne ".") {
  Main
}
