#Requires -Version 7.2
param(
    [Parameter(Mandatory)]
    [string]$Baseline,
    [string]$Commit = 'HEAD'
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$inputs = @(
    'HtPiano'
    ':(exclude)HtPiano/Assets/Piano.svg'
    'sdk/PianoNative/htpiano.dll'
    'sdk/PianoNative/htpiano.h'
    'sdk/PianoNative/DLL-LICENSE.txt'
    'Directory.Build.props'
    'Directory.Build.targets'
    'Directory.Packages.props'
    'global.json'
    'solution/Publish-WindowsPackage.ps1'
    'NuGet.Config'
    '.gitattributes'
    'LICENSE'
    'ATTRIBUTION.md'
)

$changed = git -C $repoRoot diff --name-only --no-ext-diff --no-textconv "${Baseline}^{commit}" "${Commit}^{commit}" -- @inputs
if ($LASTEXITCODE -ne 0) { throw "Could not compare Windows package inputs: git diff exited $LASTEXITCODE." }
return [bool]$changed
