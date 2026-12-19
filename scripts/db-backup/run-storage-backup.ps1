<#
.SYNOPSIS
  Secure single-command runner for authorized read-only encrypted Approvefy Supabase Storage backup.
.DESCRIPTION
  - Prompts masked for the Supabase Secret Key (`sb_secret_...` or legacy `service_role` JWT)
    using a native Windows masked dialog (`UseSystemPasswordChar = $true`) with automatic
    multi-line paste cleanup (Ctrl+V and "Paste from Clipboard" strip accidental CR/LF/spaces).
  - Never prints or writes the key to disk, `.env`, or Git.
  - Writes a strictly redacted non-secret execution log to `_approvefy-v2-backups\_logs\storage-backup-last-run.log`.
  - Automatically loads SUPABASE_URL & DIRECT_URL read-only from `.env` and verifies project ref match.
  - Executes scripts/db-backup/prepare-storage-backup.cjs (AES-256-GCM encryption + reconciliation + decryption verify).
  - Restricts Windows NTFS ACLs on the output directory and clears all temporary env vars in `finally`.
#>
[CmdletBinding()]
param(
  [string]$OutDir = "D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-backups\prod-storage",
  [string]$PassphraseFile = "D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-backups\_keys\approvefy-backup-passphrase.key",
  [switch]$UseConsolePrompt,
  [switch]$SelfTest
)

$ErrorActionPreference = "Stop"
$isWin = ($PSVersionTable.PSEdition -eq "Desktop") -or ($IsWindows -eq $true)
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$logDir = "D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-backups\_logs"
$logFile = Join-Path $logDir "storage-backup-last-run.log"
New-Item -ItemType Directory -Path $logDir -Force | Out-Null

function Format-RedactedLine {
  param([string]$Line)
  if ($null -eq $Line) { return "" }
  return ($Line `
    -replace 'sb_(secret|publishable)_[A-Za-z0-9_-]+', 'sb_$1_<redacted>' `
    -replace 'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+', '<jwt-redacted>')
}

function Write-SafeLog {
  param([string]$Line)
  $redacted = Format-RedactedLine $Line
  Add-Content -LiteralPath $logFile -Value ("[" + (Get-Date).ToUniversalTime().ToString("o") + "] " + $redacted)
  Write-Host $redacted
}

function Get-KeyFormatSummary {
  param([string]$Cleaned)
  $len = if ($null -eq $Cleaned) { 0 } else { $Cleaned.Length }
  if ($len -eq 0) {
    return "Key length: 0 chars (waiting for paste)"
  }
  $fmt = if ($Cleaned.StartsWith("sb_secret_")) {
    "sb_secret_... (ready)"
  } elseif ($Cleaned.StartsWith("sb_publishable_")) {
    "sb_publishable_... (INVALID: publishable key cannot be used)"
  } elseif ($Cleaned.StartsWith("eyJ") -and (($Cleaned -split '\.').Count -eq 3)) {
    "JWT (ready)"
  } else {
    "unrecognized prefix (check copied key)"
  }
  return "Key length: $len chars | Format: $fmt"
}

Set-Content -LiteralPath $logFile -Value ("[" + (Get-Date).ToUniversalTime().ToString("o") + "] START run-storage-backup.ps1 (PSEdition=$($PSVersionTable.PSEdition), PSVersion=$($PSVersionTable.PSVersion), SelfTest=$SelfTest)")

if (-not (Test-Path -LiteralPath $PassphraseFile)) {
  Write-SafeLog "ERROR: Off-repo backup passphrase file not found: $PassphraseFile"
  throw "Off-repo backup passphrase file not found: $PassphraseFile"
}

if ($SelfTest) {
  Write-SafeLog "SELFTEST: Passphrase file exists."
  if ($isWin) {
    Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
    Add-Type -AssemblyName System.Drawing -ErrorAction Stop
    Write-SafeLog "SELFTEST: WinForms loaded OK (Apartment=$([System.Threading.Thread]::CurrentThread.GetApartmentState()))."
  }
  Push-Location $repoRoot
  try {
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    if (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
      $prevNative = $PSNativeCommandUseErrorActionPreference
      $PSNativeCommandUseErrorActionPreference = $false
    }
    try {
      $dryOut = & node scripts/db-backup/prepare-storage-backup.cjs --all-buckets --out-dir="$OutDir" 2>&1
      $dryCode = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $prevEap
      if (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
        $PSNativeCommandUseErrorActionPreference = $prevNative
      }
    }
    foreach ($line in $dryOut) { Write-SafeLog ([string]$line) }
    if ($dryCode -ne 0) {
      throw "Dry-run self-test failed with exit code $dryCode."
    }
  } finally {
    Pop-Location
  }
  Write-SafeLog "STATUS=SELFTEST_OK"
  exit 0
}

$winFormsLoaded = $false
function Read-MaskedSecretKey {
  param([bool]$ForceConsole)

  if (-not $ForceConsole -and $isWin) {
    try {
      Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
      Add-Type -AssemblyName System.Drawing -ErrorAction Stop
      $script:winFormsLoaded = $true

      $form = New-Object System.Windows.Forms.Form
      $form.Text = "Approvefy Phase 02D Stage B - Supabase Secret Key"
      $form.Size = New-Object System.Drawing.Size(580, 245)
      $form.StartPosition = "CenterScreen"
      $form.FormBorderStyle = "FixedDialog"
      $form.MaximizeBox = $false
      $form.MinimizeBox = $false
      $form.TopMost = $true

      $label = New-Object System.Windows.Forms.Label
      $label.Location = New-Object System.Drawing.Point(16, 16)
      $label.Size = New-Object System.Drawing.Size(536, 48)
      $label.Text = "Paste your Supabase Secret Key (sb_secret_... or service_role JWT) below using Ctrl+V or the 'Paste from Clipboard' button. Line breaks are cleaned automatically and input is fully masked:"
      $form.Controls.Add($label)

      # Single-line TextBox with UseSystemPasswordChar guarantees OS-level masking
      $textBox = New-Object System.Windows.Forms.TextBox
      $textBox.Location = New-Object System.Drawing.Point(16, 72)
      $textBox.Size = New-Object System.Drawing.Size(536, 28)
      $textBox.Multiline = $false
      $textBox.UseSystemPasswordChar = $true
      $textBox.MaxLength = 4096
      $form.Controls.Add($textBox)

      $statusLabel = New-Object System.Windows.Forms.Label
      $statusLabel.Location = New-Object System.Drawing.Point(16, 108)
      $statusLabel.Size = New-Object System.Drawing.Size(536, 22)
      $statusLabel.Text = Get-KeyFormatSummary ""
      $form.Controls.Add($statusLabel)

      $updateStatus = {
        $cleaned = ($textBox.Text -replace '\s+', '')
        $statusLabel.Text = Get-KeyFormatSummary $cleaned
      }

      $pasteCleanFromClipboard = {
        try {
          if ([System.Windows.Forms.Clipboard]::ContainsText()) {
            $clip = [System.Windows.Forms.Clipboard]::GetText()
            $cleaned = if ($null -eq $clip) { "" } else { ($clip -replace '\s+', '') }
            $textBox.Text = $cleaned
            $textBox.SelectionStart = $textBox.Text.Length
            & $updateStatus
          }
        } catch {
          $statusLabel.Text = "Clipboard read failed; try Ctrl+V or console mode (-UseConsolePrompt)."
        }
      }

      $textBox.Add_TextChanged($updateStatus)
      $textBox.Add_KeyDown({
        param($sender, $e)
        if ($e.Control -and $e.KeyCode -eq [System.Windows.Forms.Keys]::V) {
          $e.SuppressKeyPress = $true
          $e.Handled = $true
          & $pasteCleanFromClipboard
        }
      })

      $pasteButton = New-Object System.Windows.Forms.Button
      $pasteButton.Location = New-Object System.Drawing.Point(16, 152)
      $pasteButton.Size = New-Object System.Drawing.Size(155, 32)
      $pasteButton.Text = "Paste from Clipboard"
      $pasteButton.Add_Click($pasteCleanFromClipboard)
      $form.Controls.Add($pasteButton)

      $okButton = New-Object System.Windows.Forms.Button
      $okButton.Location = New-Object System.Drawing.Point(350, 152)
      $okButton.Size = New-Object System.Drawing.Size(98, 32)
      $okButton.Text = "Run Backup"
      $okButton.DialogResult = [System.Windows.Forms.DialogResult]::OK
      $form.AcceptButton = $okButton
      $form.Controls.Add($okButton)

      $cancelButton = New-Object System.Windows.Forms.Button
      $cancelButton.Location = New-Object System.Drawing.Point(456, 152)
      $cancelButton.Size = New-Object System.Drawing.Size(96, 32)
      $cancelButton.Text = "Cancel"
      $cancelButton.DialogResult = [System.Windows.Forms.DialogResult]::Cancel
      $form.CancelButton = $cancelButton
      $form.Controls.Add($cancelButton)

      $form.Add_Shown({
        $form.Activate()
        $textBox.Focus()
      })

      try {
        $dialogResult = $form.ShowDialog()
        if ($dialogResult -ne [System.Windows.Forms.DialogResult]::OK) {
          throw "Backup canceled by owner."
        }
        $val = $textBox.Text
        if ($null -eq $val) { $val = "" }
        return ($val -replace '\s+', '')
      } finally {
        $textBox.Text = ""
        $form.Dispose()
      }
    } catch {
      if ($_.Exception.Message -eq "Backup canceled by owner.") { throw }
      Write-SafeLog "WARN: Masked GUI prompt unavailable ($($_.Exception.Message)); falling back to console prompt."
    }
  }

  $sec = Read-Host -AsSecureString "Enter Supabase Secret Key (sb_secret_... or service_role JWT, masked)"
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
  try {
    $val = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
    if ($null -eq $val) { $val = "" }
    return ($val -replace '\s+', '')
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  }
}

try {
  $rawKey = Read-MaskedSecretKey -ForceConsole:$UseConsolePrompt
  Write-SafeLog "KEY_INPUT_RECEIVED $(Get-KeyFormatSummary $rawKey)"

  if ($rawKey.Length -lt 20) {
    throw "Entered key is too short ($($rawKey.Length) chars). Copy the full sb_secret_... or service_role JWT key and try again."
  }

  $env:BACKUP_SUPABASE_SERVICE_ROLE_KEY = $rawKey
  $rawKey = ""
  $env:APPROVEFY_BACKUP_PASSPHRASE_FILE = $PassphraseFile
  $env:APPROVEFY_ALLOW_STORAGE_BACKUP = "1"

  Push-Location $repoRoot
  try {
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $hasNativePref = $null -ne (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue)
    if ($hasNativePref) {
      $prevNative = $PSNativeCommandUseErrorActionPreference
      $PSNativeCommandUseErrorActionPreference = $false
    }
    try {
      $outputLines = & node scripts/db-backup/prepare-storage-backup.cjs `
        --execute `
        --all-buckets `
        --confirm-read-only-storage-backup `
        --out-dir="$OutDir" 2>&1
      $exitCode = $LASTEXITCODE
    } finally {
      $ErrorActionPreference = $prevEap
      if ($hasNativePref) {
        $PSNativeCommandUseErrorActionPreference = $prevNative
      }
    }

    $capturedLines = @()
    foreach ($line in $outputLines) {
      $text = Format-RedactedLine ([string]$line)
      $capturedLines += $text
      Write-SafeLog $text
    }
    if ($exitCode -ne 0) {
      $tailDetail = ($capturedLines | Where-Object { $_ -and $_.Trim() } | Select-Object -Last 6) -join "`n"
      throw "Storage backup script exited with code $exitCode.`n$tailDetail"
    }
  } finally {
    Pop-Location
  }

  if (Test-Path -LiteralPath $OutDir) {
    $currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    icacls "$OutDir" /inheritance:r /grant:r "${currentUser}:(OI)(CI)(F)" | Out-Null
    Write-SafeLog "[APPROVEFY STORAGE BACKUP] NTFS ACL restricted to $currentUser."
  }

  Write-SafeLog "STATUS=SUCCESS"
  if ($winFormsLoaded) {
    [System.Windows.Forms.MessageBox]::Show(
      "Encrypted Supabase Storage backup completed and verified!`nYou can now reply 'done' in Cursor.",
      "Approvefy Phase 02D Stage B - Backup Complete",
      [System.Windows.Forms.MessageBoxButtons]::OK,
      [System.Windows.Forms.MessageBoxIcon]::Information
    ) | Out-Null
  }
} catch {
  $errMsg = Format-RedactedLine $_.Exception.Message
  Write-SafeLog "STATUS=FAILED ERROR=$errMsg"
  if ($winFormsLoaded) {
    [System.Windows.Forms.MessageBox]::Show(
      "Storage backup did NOT complete:`n`n$errMsg`n`nRedacted log saved to:`n$logFile",
      "Approvefy Phase 02D Stage B - Backup Failed",
      [System.Windows.Forms.MessageBoxButtons]::OK,
      [System.Windows.Forms.MessageBoxIcon]::Error
    ) | Out-Null
  }
  throw
} finally {
  Remove-Item Env:BACKUP_SUPABASE_SERVICE_ROLE_KEY -ErrorAction SilentlyContinue
  Remove-Item Env:BACKUP_SUPABASE_URL -ErrorAction SilentlyContinue
  Remove-Item Env:APPROVEFY_ALLOW_STORAGE_BACKUP -ErrorAction SilentlyContinue
  Remove-Item Env:APPROVEFY_BACKUP_PASSPHRASE_FILE -ErrorAction SilentlyContinue
  Write-SafeLog "[APPROVEFY STORAGE BACKUP] Process-scoped credentials cleared."
}
