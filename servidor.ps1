# Servidor local de Punto Fijo. Solo responde a esta computadora.
param([int]$Puerto = 8123, [switch]$Abrir)
$raiz = [IO.Path]::GetFullPath($PSScriptRoot) + '\'
$url = "http://localhost:$Puerto/"
$tipos = @{
  '.html' = 'text/html; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
  '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'
  '.webmanifest' = 'application/manifest+json'; '.png' = 'image/png'
}
$s = New-Object Net.HttpListener
$s.Prefixes.Add($url)
try { $s.Start() } catch {
  # Ya estaba abierto en otra ventana.
  if ($Abrir) { Start-Process $url; exit 0 }
  throw
}
if ($Abrir) { Start-Process $url }
Write-Host "Punto Fijo esta abierto en $url"
Write-Host 'Cierra esta ventana cuando termines.'
while ($s.IsListening) {
  $c = $s.GetContext()
  try {
    $r = $c.Response
    $ruta = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath).TrimStart('/')
    if (-not $ruta) { $ruta = 'index.html' }
    $f = [IO.Path]::GetFullPath([IO.Path]::Combine($raiz, $ruta))
    $tipo = $tipos[[IO.Path]::GetExtension($f).ToLower()]
    if ($tipo -and $f.StartsWith($raiz) -and [IO.File]::Exists($f)) {
      $b = [IO.File]::ReadAllBytes($f)
      $r.ContentType = $tipo
      $r.Headers.Add('Cache-Control', 'no-cache')
      $r.ContentLength64 = $b.Length
      if ($c.Request.HttpMethod -ne 'HEAD') { $r.OutputStream.Write($b, 0, $b.Length) }
    } else { $r.StatusCode = 404 }
  } catch { Write-Host $_.Exception.Message } finally { try { $c.Response.Close() } catch {} }
}
