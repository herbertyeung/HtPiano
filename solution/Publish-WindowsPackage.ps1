#Requires -Version 7.2
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^[a-z0-9][a-z0-9.-]*$')]
    [string]$PackageId,
    [Parameter(Mandatory)]
    [string]$Version,
    [Parameter(Mandatory)]
    [string]$OutputDirectory
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$destination = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
if (Test-Path -LiteralPath $destination) { throw "Output directory already exists: $destination" }
New-Item -ItemType Directory -Path $destination | Out-Null
$staging = Join-Path $destination '.publish'
$name = "HtPiano-$PackageId-win-x64.zip"
$archive = Join-Path $destination $name

dotnet publish (Join-Path $repoRoot 'HtPiano/HtPiano.csproj') -c Release -r win-x64 --self-contained false `
    -p:Platform=x64 "-p:Version=$Version" -p:DebugType=None -p:DebugSymbols=false -o $staging --nologo
if ($LASTEXITCODE -ne 0) { throw "dotnet publish exited $LASTEXITCODE." }

[IO.Compression.ZipFile]::CreateFromDirectory($staging, $archive, [IO.Compression.CompressionLevel]::Optimal, $false)
$zip = [IO.Compression.ZipFile]::OpenRead($archive)
try {
    $required = @(
        'HtPiano.exe', 'HtPiano.dll', 'HtPiano.deps.json', 'HtPiano.runtimeconfig.json'
        'instruments.htbank', 'native/htpiano.dll', 'native/DLL-LICENSE.txt'
        'LICENSE', 'ATTRIBUTION.md', 'Languages/en.json', 'Languages/zh-CN.json', 'Languages/README.md'
        'licenses/BANK-NOTICE.txt', 'licenses/Versilian/ATTRIBUTION.txt', 'licenses/Versilian/LICENSE.txt'
        'licenses/YamahaC5/ATTRIBUTION.txt', 'licenses/YamahaC5/LICENSE.txt'
    )
    foreach ($path in $required) {
        $entry = $zip.GetEntry($path)
        if ($null -eq $entry -or $entry.Length -eq 0) { throw "Missing or empty package file: $path" }
    }
    $dll = $zip.GetEntry('native/htpiano.dll').Open()
    try {
        if ((Get-FileHash -InputStream $dll).Hash -ne
            (Get-FileHash -LiteralPath (Join-Path $repoRoot 'sdk/PianoNative/htpiano.dll')).Hash) {
            throw 'The bundled PianoNative DLL differs from the original.'
        }
    } finally { $dll.Dispose() }
} finally { $zip.Dispose() }

$hash = (Get-FileHash -LiteralPath $archive).Hash.ToLowerInvariant()
[IO.File]::WriteAllText((Join-Path $destination 'SHA256SUMS.txt'), "$hash  $name`n", [Text.Encoding]::ASCII)
Write-Host "Verified $name ($hash)."
