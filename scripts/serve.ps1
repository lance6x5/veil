# Veil · © 2026 Silverlight DevTech. All rights reserved.
# Local static server for Windows computers without Node.js, using only
# what ships with Windows (PowerShell 5.1 and .NET's HttpListener). Serves
# this folder at http://localhost:5183/ to this computer only. start.cmd runs this
# when Node isn't installed.
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\serve.ps1 [-Port 5183] [-Open]
param([int]$Port = 5183, [switch]$Open)

$ErrorActionPreference = "Stop"
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))

$mime = @{
  ".html" = "text/html; charset=utf-8"; ".js" = "text/javascript; charset=utf-8"
  ".mjs" = "text/javascript; charset=utf-8"; ".css" = "text/css; charset=utf-8"
  ".json" = "application/json; charset=utf-8"; ".webmanifest" = "application/manifest+json"
  ".svg" = "image/svg+xml"; ".png" = "image/png"; ".jpg" = "image/jpeg"; ".jpeg" = "image/jpeg"
  ".webp" = "image/webp"; ".woff2" = "font/woff2"
  ".md" = "text/plain; charset=utf-8"
}

# Try the port, then the next few if it's taken.
$listener = $null
foreach ($p in $Port..($Port + 9)) {
  $l = New-Object System.Net.HttpListener
  $l.Prefixes.Add("http://localhost:$p/")
  try { $l.Start(); $listener = $l; $Port = $p; break } catch { $l.Close() }
}
if (-not $listener) {
  Write-Host "Ports $Port to $($Port + 9) are all in use, or this computer doesn't allow a local server."
  Write-Host "Install Node.js 22 or later from https://nodejs.org/ and run start.cmd again."
  exit 1
}

$url = "http://localhost:$Port/"
Write-Host "Serving on this computer only: $url"
Write-Host "Close this window to stop."
if ($Open) { Start-Process $url }

function Send-Text($res, [int]$code, [string]$text) {
  $bytes = [Text.Encoding]::UTF8.GetBytes($text)
  $res.StatusCode = $code
  $res.ContentType = "text/plain; charset=utf-8"
  $res.ContentLength64 = $bytes.Length
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
}

try {
  while ($listener.IsListening) {
    # Wait in short steps so Ctrl+C can stop the server.
    $pending = $listener.GetContextAsync()
    while (-not $pending.Wait(500)) {}
    $ctx = $pending.Result
    $res = $ctx.Response
    try {
      $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
      if ($rel.EndsWith("/")) { $rel += "index.html" }
      $parts = $rel.TrimStart("/").Split("/")
      $file = [IO.Path]::GetFullPath((Join-Path $root ($parts -join "\")))
      # Stay inside the folder, and never serve dotfiles (.cert, .git, ...).
      $inside = $file.StartsWith($root + "\", [StringComparison]::OrdinalIgnoreCase)
      $hidden = @($parts | Where-Object { $_.StartsWith(".") }).Count -gt 0
      if ($ctx.Request.HttpMethod -ne "GET" -and $ctx.Request.HttpMethod -ne "HEAD") {
        Send-Text $res 405 "Method not allowed"
      } elseif (-not $inside -or $hidden -or -not [IO.File]::Exists($file)) {
        Send-Text $res 404 "Not found"
      } else {
        $type = $mime[[IO.Path]::GetExtension($file).ToLowerInvariant()]
        if (-not $type) { $type = "application/octet-stream" }
        $res.ContentType = $type
        $res.Headers.Add("Cache-Control", "no-store")
        $res.Headers.Add("X-Content-Type-Options", "nosniff")
        $res.Headers.Add("Referrer-Policy", "no-referrer")
        $stream = [IO.File]::OpenRead($file)
        try {
          $res.ContentLength64 = $stream.Length
          if ($ctx.Request.HttpMethod -eq "GET") { $stream.CopyTo($res.OutputStream) }
        } finally { $stream.Dispose() }
      }
    } catch {
      # The browser gave up on this request (a reload, say). Keep serving.
    } finally {
      try { $res.Close() } catch {}
    }
  }
} finally {
  $listener.Stop()
  $listener.Close()
}
