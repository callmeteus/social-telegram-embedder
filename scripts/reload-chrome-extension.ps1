$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$distPath = (Resolve-Path (Join-Path $repoRoot "dist")).Path
$securePrefs = Join-Path $env:LOCALAPPDATA "Google\Chrome\User Data\Default\Secure Preferences"

if (-not (Test-Path $securePrefs)) {
    throw "Chrome Default profile not found at $securePrefs"
}

# Fast path: a Chrome running with --remote-debugging-port can reload the extension
# with zero UI. See scripts/reload-extension-cdp.mjs.
$node = Get-Command node -ErrorAction SilentlyContinue

if ($node) {
    $cdpOutput = & node (Join-Path $PSScriptRoot "reload-extension-cdp.mjs") 2>&1
    $cdpExit = $LASTEXITCODE

    if ($cdpExit -eq 0) {
        Write-Host $cdpOutput
        exit 0
    }

    Write-Host "CDP not available, falling back to the extensions page."
}

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Win32Foreground {
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
}
"@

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

$uiRoot = [System.Windows.Automation.AutomationElement]::RootElement
$tabCondition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::TabItem)
$omniboxCondition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty, "view_1012")

function Get-ChromeWindows {
    $windows = @()

    foreach ($process in (Get-Process chrome -ErrorAction SilentlyContinue)) {
        if ($process.MainWindowHandle -eq 0) {
            continue
        }

        $condition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ProcessIdProperty, $process.Id)
        $windows += $uiRoot.FindAll([System.Windows.Automation.TreeScope]::Children, $condition)
    }

    return $windows
}

$windows = @(Get-ChromeWindows)

if ($windows.Count -eq 0) {
    throw "No Chrome window found. Open Chrome once, then run this script again."
}

# Reuse the current window: this opens a tab, it does not create a new window.
Start-Process $chromePath -ArgumentList @("--profile-directory=Default", "chrome://extensions/?id=$extensionId")
Start-Sleep -Seconds 2

$window = $windows | Where-Object {
    $tabs = $_.FindAll([System.Windows.Automation.TreeScope]::Descendants, $tabCondition)
    $tabs | Where-Object { $_.Current.Name -like "*Extens*" }
} | Select-Object -First 1

if (-not $window) {
    $window = $windows[0]
}

for ($attempt = 0; $attempt -lt 6; $attempt++) {
    $tabs = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, $tabCondition)
    $extensionsTab = $tabs | Where-Object { $_.Current.Name -like "*Extens*" } | Select-Object -First 1

    if ($extensionsTab) {
        try {
            $extensionsTab.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Select()
        }
        catch {
            # Selecting can be denied when the window is in the background.
        }

        break
    }

    Start-Sleep -Seconds 1
}

Start-Sleep -Milliseconds 800

$buttonCondition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty, "dev-reload-button")
$reloadButton = $null

for ($attempt = 0; $attempt -lt 12 -and -not $reloadButton; $attempt++) {
    foreach ($candidate in @(Get-ChromeWindows)) {
        $reloadButton = $candidate.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $buttonCondition)

        if ($reloadButton) {
            break
        }
    }

    if (-not $reloadButton) {
        Start-Sleep -Milliseconds 700
    }
}

if (-not $reloadButton) {
    throw "Extension reload button not found. Open chrome://extensions once and enable Developer mode."
}

$reloadButton.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
Write-Host "Reloaded $extensionId in the Chrome Default profile (extensions tab reused)"
