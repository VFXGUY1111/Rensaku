[CmdletBinding()]
param(
    [switch]$SkipValidation,
    [switch]$KeepIntermediate
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$Repository = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Version = "1.6.0"
$GoversioninfoVersion = "v1.7.0"
$OutputDirectory = Join-Path $Repository "build\bin"
$Portable = Join-Path $OutputDirectory "Rensaku.exe"
$Installer = Join-Path $OutputDirectory "Rensaku-$Version-Setup.exe"
$Checksums = Join-Path $OutputDirectory "Rensaku-$Version-SHA256SUMS.txt"
$TemporaryRoot = Join-Path ([System.IO.Path]::GetTempPath()) "Rensaku-Release-$PID"
$ToolRoot = Join-Path $TemporaryRoot "tools"
$GoBin = Join-Path $ToolRoot "bin"
$GoModCache = Join-Path $ToolRoot "gomodcache"
$GoCache = Join-Path $ToolRoot "gocache"
$GoPath = Join-Path $ToolRoot "gopath"
$Resource = Join-Path $Repository "resource_windows_amd64.syso"
$RenderedManifest = Join-Path $TemporaryRoot "Rensaku.exe.manifest"
$VersionInfo = Join-Path $TemporaryRoot "versioninfo.json"

function Write-Status {
    param([string]$Label, [string]$Message, [ConsoleColor]$Color = [ConsoleColor]::Cyan)
    Write-Host "[$Label] $Message" -ForegroundColor $Color
}

function Invoke-Checked {
    param([string]$FilePath, [string[]]$Arguments, [string]$Label)
    Write-Status "RUN" "$FilePath $($Arguments -join ' ')"
    & $FilePath @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Label failed with exit code $LASTEXITCODE."
    }
}

function Get-RequiredCommand {
    param([string]$Name)
    $Command = Get-Command $Name -ErrorAction SilentlyContinue
    if (-not $Command) { throw "Required command is unavailable: $Name" }
    return $Command.Source
}

function Test-VersionMetadata {
    param([string]$Path, [hashtable]$Expected, [string]$Label)
    $Info = (Get-Item -LiteralPath $Path).VersionInfo
    foreach ($Entry in $Expected.GetEnumerator()) {
        $Actual = ([string]$Info.($Entry.Key)).TrimEnd(" ", "`0")
        if ($Actual -ne $Entry.Value) {
            throw "$Label $($Entry.Key) mismatch. Expected '$($Entry.Value)', found '$Actual'."
        }
    }
    Write-Status "OK" "$Label metadata passed." Green
}

Set-Location -LiteralPath $Repository

try {
    Write-Status "PROJECT" "Rensaku"
    Write-Status "VERSION" $Version
    Write-Status "OUTPUT" $OutputDirectory

    foreach ($Command in @("go", "node", "npm", "wails")) {
        [void](Get-RequiredCommand $Command)
    }

    $WailsVersion = (& go list -m -f '{{.Version}}' github.com/wailsapp/wails/v2 | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $WailsVersion -notmatch '^v\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$') {
        throw "Failed to resolve valid Wails version from go.mod. Found: '$WailsVersion'"
    }
    Write-Status "WAILS" "$WailsVersion (resolved from go.mod)"

    $NSISCandidates = [System.Collections.Generic.List[string]]::new()
    $NSISCommand = Get-Command makensis.exe -ErrorAction SilentlyContinue
    if ($NSISCommand) { $NSISCandidates.Add($NSISCommand.Source) }
    $NSISCandidates.Add("${env:ProgramFiles(x86)}\NSIS\makensis.exe")
    $NSISCandidates.Add("$env:ProgramFiles\NSIS\makensis.exe")
    $NSIS = $NSISCandidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
    if (-not $NSIS) { throw "NSIS makensis.exe is required." }

    New-Item -ItemType Directory -Force -Path $TemporaryRoot,$GoBin,$GoModCache,$GoCache,$GoPath,$OutputDirectory | Out-Null
    $env:GOBIN = $GoBin
    $env:GOMODCACHE = $GoModCache
    $env:GOCACHE = $GoCache
    $env:GOPATH = $GoPath
    $env:PATH = "$(Split-Path -Parent $NSIS);$env:PATH"

    $WailsOutput = & wails version 2>&1 | Out-String
    $ExpectedWailsVersion = $WailsVersion.TrimStart("v")
    if ($WailsOutput -notmatch [regex]::Escape($ExpectedWailsVersion)) {
        throw "Wails $WailsVersion is required. Found: $WailsOutput"
    }

    if (-not $SkipValidation) {
        Invoke-Checked npm @("ci", "--prefix", "frontend") "npm ci"
        # Windows checkouts may use CRLF while CI/Linux uses LF. Preserve the repository files
        # and validate all other Prettier formatting rules without treating checkout EOLs as edits.
        Invoke-Checked npm @("run", "format:check", "--prefix", "frontend", "--", "--end-of-line", "auto") "Frontend formatting"
        foreach ($Script in @(
            "test:season-verification", "test:season-metadata", "test:season-override",
            "test:filename-template", "test:kitsu-release-verification", "test:folder-refresh",
            "test:show-details"
        )) {
            Invoke-Checked npm @("run", $Script, "--prefix", "frontend") $Script
        }
        Invoke-Checked npm @("run", "build", "--prefix", "frontend") "Frontend build"
        Invoke-Checked npm @("audit", "--prefix", "frontend", "--audit-level=high") "Frontend audit"
        Invoke-Checked go @("test", "./...", "-count=1") "Go tests"
        Invoke-Checked go @("vet", "./...") "Go vet"
    }

    Write-Status "PHASE" "Generating Wails assets and NSIS helper files"
    Invoke-Checked wails @(
        "build", "-platform", "windows/amd64", "-nsis", "-installscope", "machine",
        "-trimpath", "-webview2", "download", "-nocolour"
    ) "Wails asset generation"

    Write-Status "PHASE" "Installing pinned goversioninfo $GoversioninfoVersion"
    Invoke-Checked go @(
        "install", "github.com/josephspurrier/goversioninfo/cmd/goversioninfo@$GoversioninfoVersion"
    ) "goversioninfo installation"
    $Goversioninfo = Join-Path $GoBin "goversioninfo.exe"
    if (-not (Test-Path -LiteralPath $Goversioninfo -PathType Leaf)) {
        throw "goversioninfo was not created: $Goversioninfo"
    }

    $ManifestTemplate = Get-Content "build\windows\wails.exe.manifest" -Raw -Encoding UTF8
    $Manifest = $ManifestTemplate.Replace("{{.Name}}", "Rensaku").Replace("{{.Info.ProductVersion}}", $Version)
    if ($Manifest -match "{{|}}") { throw "Unresolved Wails template token remains in manifest." }
    if ($Manifest -notmatch 'name="com\.wails\.Rensaku"' -or $Manifest -notmatch 'version="1\.6\.0\.0"') {
        throw "Rendered manifest identity is incorrect."
    }
    [IO.File]::WriteAllText($RenderedManifest, $Manifest, [Text.UTF8Encoding]::new($false))

    $VersionPayload = [ordered]@{
        FixedFileInfo = [ordered]@{
            FileVersion = [ordered]@{ Major = 1; Minor = 6; Patch = 0; Build = 0 }
            ProductVersion = [ordered]@{ Major = 1; Minor = 6; Patch = 0; Build = 0 }
            FileFlagsMask = "3f"; FileFlags = "00"; FileOS = "040004"; FileType = "01"; FileSubType = "00"
        }
        StringFileInfo = [ordered]@{
            Comments = "Match, rename, and organize anime and TV episodes safely."
            CompanyName = "VFXGuy Labs"; FileDescription = "Rensaku"; FileVersion = $Version
            InternalName = "Rensaku.exe"; LegalCopyright = "Copyright (c) 2026 VFXGuy Labs"
            LegalTrademarks = ""; OriginalFilename = "Rensaku.exe"; PrivateBuild = ""
            ProductName = "Rensaku"; ProductVersion = $Version; SpecialBuild = ""
        }
        VarFileInfo = [ordered]@{ Translation = [ordered]@{ LangID = "0409"; CharsetID = "04B0" } }
        IconPath = (Resolve-Path "build\windows\icon.ico").Path
        ManifestPath = $RenderedManifest
    }
    $VersionPayload | ConvertTo-Json -Depth 10 | Set-Content $VersionInfo -Encoding UTF8

    Remove-Item -LiteralPath $Resource -Force -ErrorAction SilentlyContinue
    Invoke-Checked $Goversioninfo @("-64", "-o", $Resource, $VersionInfo) "Windows resource generation"
    if (-not (Test-Path -LiteralPath $Resource -PathType Leaf)) { throw "Windows .syso was not generated." }

    Remove-Item -LiteralPath $Portable -Force -ErrorAction SilentlyContinue
    Invoke-Checked go @(
        "build", "-tags", "desktop,production", "-trimpath", "-buildvcs=false",
        "-ldflags", "-w -s -H windowsgui", "-o", $Portable, "."
    ) "Portable build"
    Remove-Item -LiteralPath $Resource -Force

    Test-VersionMetadata $Portable @{
        FileVersion = $Version; ProductVersion = $Version; CompanyName = "VFXGuy Labs"
        FileDescription = "Rensaku"; ProductName = "Rensaku"
        LegalCopyright = "Copyright (c) 2026 VFXGuy Labs"
        Comments = "Match, rename, and organize anime and TV episodes safely."
        OriginalFilename = "Rensaku.exe"; InternalName = "Rensaku.exe"
    } "Portable"

    $PortableProcess = Start-Process -FilePath $Portable -WorkingDirectory $OutputDirectory -PassThru
    Start-Sleep -Seconds 5
    if ($PortableProcess.HasExited) { throw "Portable Rensaku exited early with code $($PortableProcess.ExitCode)." }
    Stop-Process -Id $PortableProcess.Id -Force
    Write-Status "OK" "Portable launch passed." Green

    Remove-Item -LiteralPath $Installer -Force -ErrorAction SilentlyContinue
    Push-Location "build\windows\installer"
    try {
        Invoke-Checked $NSIS @(
            "-DARG_WAILS_AMD64_BINARY=$Portable", "-DWAILS_INSTALL_SCOPE=machine",
            "-DREQUEST_EXECUTION_LEVEL=admin", "project.nsi"
        ) "NSIS installer build"
    }
    finally { Pop-Location }

    Test-VersionMetadata $Installer @{
        FileVersion = $Version; ProductVersion = $Version; CompanyName = "VFXGuy Labs"
        FileDescription = "Rensaku Installer"; ProductName = "Rensaku"
        LegalCopyright = "Copyright (c) 2026 VFXGuy Labs"
    } "Installer"

    $PortableHash = (Get-FileHash $Portable -Algorithm SHA256).Hash
    $InstallerHash = (Get-FileHash $Installer -Algorithm SHA256).Hash
    @(
        "$PortableHash  Rensaku.exe"
        "$InstallerHash  Rensaku-$Version-Setup.exe"
    ) | Set-Content $Checksums -Encoding ASCII

    if (Test-Path -LiteralPath $Resource) { throw "Temporary .syso remains in repository root." }
    Write-Status "SUCCESS" "Windows release artifacts built and validated." Green
    Write-Status "PORTABLE" "$Portable | $PortableHash" Green
    Write-Status "INSTALLER" "$Installer | $InstallerHash" Green
    Write-Status "CHECKSUMS" $Checksums Green
}
finally {
    Remove-Item -LiteralPath $Resource -Force -ErrorAction SilentlyContinue
    if (-not $KeepIntermediate) {
        Remove-Item -LiteralPath $TemporaryRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}
