# OCR 100% local (Windows.Media.Ocr, pt-BR) para o identificar-aso.mjs.
# PowerShell 5.1 + WinRT; PDF renderizado com Windows.Data.Pdf. Nada sai da máquina.
#
# Uso: powershell -NoProfile -ExecutionPolicy Bypass -File ocr-windows.ps1 -Lista <txt com um caminho por linha> -Saida <jsonl>
# Saída: uma linha JSON por arquivo: { arquivo, paginas, rotacao, texto, erro }.
#   texto = linhas da melhor rotação de cada página (0/90/180/270), separadas por "\n";
#   páginas separadas por "\f". Só as primeiras $MaxPaginas páginas são lidas.
# Com -PastaPng, cada página também é salva como PNG já na rotação escolhida
# (lado maior = $LadoPng px), para o leitor de data por modelo local; a saída
# ganha "pngs" com os caminhos. Quem chama apaga a pasta.
param(
  [Parameter(Mandatory = $true)][string]$Lista,
  [Parameter(Mandatory = $true)][string]$Saida,
  [int]$MaxPaginas = 3,
  [string]$PastaPng = '',
  [int]$LadoPng = 1400
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapTransform, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapEncoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]

$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
$asTaskAcao = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncActionWithProgress`1' -eq $false -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
function Await($op, [Type]$tipo) {
  $t = $asTask.MakeGenericMethod($tipo).Invoke($null, @($op))
  $t.Wait(-1) | Out-Null
  $t.Result
}

$lang = [Windows.Globalization.Language]::new('pt-BR')
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
if (-not $engine) { throw 'Idioma de OCR pt-BR não instalado no Windows.' }

# Palavras-âncora de um ASO: a rotação certa é a que reconhece mais delas.
$ancoras = 'ATESTADO|SA[UÚ]DE|OCUPACIONAL|EXAME|DATA|M[EÉ]DICO|APTO|CL[IÍ]NICO|TRABALHADOR|EMPRESA|RISCOS|FUNC[AÃ]O|ADMISSIONAL|PERI[OÓ]DICO'
function Pontos([string]$t) { ([regex]::Matches($t.ToUpperInvariant(), $ancoras)).Count }

function LerBitmap($stream, $graus) {
  $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $tr = New-Object Windows.Graphics.Imaging.BitmapTransform
  switch ($graus) {
    90 { $tr.Rotation = [Windows.Graphics.Imaging.BitmapRotation]::Clockwise90Degrees }
    180 { $tr.Rotation = [Windows.Graphics.Imaging.BitmapRotation]::Clockwise180Degrees }
    270 { $tr.Rotation = [Windows.Graphics.Imaging.BitmapRotation]::Clockwise270Degrees }
  }
  $bmp = Await ($dec.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $tr, [Windows.Graphics.Imaging.ExifOrientationMode]::IgnoreExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $res = Await ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
  ($res.Lines | ForEach-Object { $_.Text }) -join "`n"
}

# Salva a página girada e reduzida como PNG (só com -PastaPng).
$script:nPng = 0
function SalvarPng($stream, $graus) {
  $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $escala = [Math]::Min(1.0, $LadoPng / [Math]::Max($dec.PixelWidth, $dec.PixelHeight))
  $tr = New-Object Windows.Graphics.Imaging.BitmapTransform
  $tr.ScaledWidth = [uint32][Math]::Max(1, [Math]::Round($dec.PixelWidth * $escala))
  $tr.ScaledHeight = [uint32][Math]::Max(1, [Math]::Round($dec.PixelHeight * $escala))
  $tr.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Fant
  switch ($graus) {
    90 { $tr.Rotation = [Windows.Graphics.Imaging.BitmapRotation]::Clockwise90Degrees }
    180 { $tr.Rotation = [Windows.Graphics.Imaging.BitmapRotation]::Clockwise180Degrees }
    270 { $tr.Rotation = [Windows.Graphics.Imaging.BitmapRotation]::Clockwise270Degrees }
  }
  $bmp = Await ($dec.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $tr, [Windows.Graphics.Imaging.ExifOrientationMode]::IgnoreExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $mem = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  $enc = Await ([Windows.Graphics.Imaging.BitmapEncoder]::CreateAsync([Windows.Graphics.Imaging.BitmapEncoder]::PngEncoderId, $mem)) ([Windows.Graphics.Imaging.BitmapEncoder])
  $enc.SetSoftwareBitmap($bmp)
  $null = $asTaskAcao.Invoke($null, @($enc.FlushAsync())).Wait(-1)
  $script:nPng++
  $destino = Join-Path $PastaPng ("p{0:D5}.png" -f $script:nPng)
  $null = $mem.Seek(0)
  $origem = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($mem)
  $arquivo = [System.IO.File]::Create($destino)
  try { $origem.CopyTo($arquivo) } finally { $arquivo.Dispose(); $origem.Dispose(); $mem.Dispose() }
  $destino
}

# Melhor rotação para um fluxo de imagem (PNG/JPG): para cedo se já achou âncoras demais.
function LerPagina($abrirStream) {
  $melhor = ''; $melhorPts = -1; $melhorGraus = 0
  foreach ($g in 0, 90, 180, 270) {
    $s = (& $abrirStream)
    try { $texto = LerBitmap $s $g } finally { $s.Dispose() }
    $p = Pontos $texto
    if ($p -gt $melhorPts) { $melhor = $texto; $melhorPts = $p; $melhorGraus = $g }
    if ($melhorPts -ge 5) { break }
  }
  $png = ''
  if ($PastaPng) {
    $s = (& $abrirStream)
    try { $png = SalvarPng $s $melhorGraus } finally { $s.Dispose() }
  }
  [pscustomobject]@{ texto = $melhor; graus = $melhorGraus; png = $png }
}

$escritor = New-Object System.IO.StreamWriter($Saida, $false, (New-Object System.Text.UTF8Encoding $false))
try {
  foreach ($linha in (Get-Content -LiteralPath $Lista -Encoding UTF8)) {
    [string]$caminho = $linha
    if (-not $caminho.Trim()) { continue }
    $r = [ordered]@{ arquivo = $caminho; paginas = 0; rotacao = @(); texto = ''; erro = ''; pngs = @() }
    try {
      $ext = [IO.Path]::GetExtension($caminho).ToLowerInvariant()
      $arq = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($caminho)) ([Windows.Storage.StorageFile])
      $textos = @()
      if ($ext -eq '.pdf') {
        $pdf = Await ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($arq)) ([Windows.Data.Pdf.PdfDocument])
        $r.paginas = $pdf.PageCount
        $n = [Math]::Min($pdf.PageCount, $MaxPaginas)
        for ($i = 0; $i -lt $n; $i++) {
          $pag = $pdf.GetPage($i)
          $opc = New-Object Windows.Data.Pdf.PdfPageRenderOptions
          # ~200 dpi equivalente: lê melhor texto pequeno de formulário escaneado.
          $escala = [Math]::Min(2800 / [Math]::Max($pag.Size.Width, $pag.Size.Height), 3.0)
          $opc.DestinationWidth = [uint32]($pag.Size.Width * $escala)
          $opc.DestinationHeight = [uint32]($pag.Size.Height * $escala)
          # Renderiza uma vez para PNG em memória e reaproveita nas rotações.
          $mem = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
          $null = $asTaskAcao.Invoke($null, @($pag.RenderToStreamAsync($mem, $opc))).Wait(-1)
          $pag.Dispose()
          $pg = LerPagina { $null = $mem.Seek(0); , $mem.CloneStream() }
          $mem.Dispose()
          $textos += $pg.texto; $r.rotacao += $pg.graus
          if ($pg.png) { $r.pngs += $pg.png }
        }
      } else {
        $r.paginas = 1
        $pg = LerPagina { Await ($arq.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType]) }
        $textos += $pg.texto; $r.rotacao += $pg.graus
        if ($pg.png) { $r.pngs += $pg.png }
      }
      $r.texto = $textos -join "`f"
    } catch {
      $r.erro = ($_.Exception.Message -split "`n")[0]
    }
    $escritor.WriteLine(($r | ConvertTo-Json -Compress))
    $escritor.Flush()
  }
} finally { $escritor.Dispose() }
