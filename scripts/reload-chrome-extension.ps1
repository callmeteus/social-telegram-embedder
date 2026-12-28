$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$distPath = (Resolve-Path (Join-Path $repoRoot "dist")).Path
$securePrefs = Join-Path $env:LOCALAPPDATA "Google\Chrome\User Data\Default\Secure Preferences"

if (-not (Test-Path $securePrefs)) {
    throw "Chrome Default profile not found at $securePrefs"
}

# Fast path: a Chrome running with --remote-debugging-port on a non-default
# profile can reload the extension with zero UI. See scripts/reload-extension-cdp.mjs.
$node = Get-Command node -ErrorAction SilentlyContinue

if ($node) {
    $cdpOutput = & node (Join-Path $PSScriptRoot "reload-extension-cdp.mjs") 2>&1
    $cdpExit = $LASTEXITCODE

    if ($cdpExit -eq 0) {
        Write-Host $cdpOutput
        exit 0
    }

    Write-Host "CDP not available, reloading through the extension page."
}

$prefs = Get-Content $securePrefs -Raw | ConvertFrom-Json
$extensionId = $null

foreach ($entry in $prefs.extensions.settings.PSObject.Properties) {
    $path = $entry.Value.path

    if (-not $path) {
        continue
    }

    $resolved = Resolve-Path -Path $path -ErrorAction SilentlyContinue

    if ($resolved -and $resolved.Path -eq $distPath) {
        $extensionId = $entry.Name
        break
    }
}

if (-not $extensionId) {
    throw "Extension from $distPath is not installed in the Chrome Default profile"
}

$chromePath = "C:\Program Files\Google\Chrome\Application\chrome.exe"

if (-not (Test-Path $chromePath)) {
    $chromePath = "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
}

if (-not (Test-Path $chromePath)) {
    throw "Chrome executable not found"
}

$chromeWindow = Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1

if (-not $chromeWindow) {
    throw "No Chrome window found. Open Chrome once, then run this script again."
}

# The reload page asks the service worker to close its own tab and call
# chrome.runtime.reload(), avoiding chrome://extensions and UI Automation.
Start-Process $chromePath -ArgumentList @("--profile-directory=Default", "chrome-extension://$extensionId/reload.html")
Start-Sleep -Milliseconds 1200
Write-Host "Requested reload of $extensionId in the Chrome Default profile (reload page)"
