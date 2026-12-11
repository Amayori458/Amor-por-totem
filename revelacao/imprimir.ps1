# Imprime fotos direto pelo Windows, sem passar pelo navegador: escolhe a impressora
# pelo nome e o papel pela medida, entre os papeis que o driver oferece.
#
# Cada folha vai num TRABALHO DE IMPRESSAO SEPARADO. Impressoras de sublimacao (como a
# ASK-400) podem fazer o Windows reiniciar um trabalho do comeco quando algo falha no
# meio; com uma folha por trabalho, isso nunca repete o pedido inteiro.
#
# Entrada (variaveis de ambiente):
#   TOTEM_IMPRESSORA   nome da impressora (vazio = padrao do Windows)
#   TOTEM_LARGURA_MM   lado menor do papel, em mm
#   TOTEM_ALTURA_MM    lado maior do papel, em mm
#   TOTEM_TRABALHO     arquivo JSON: [{"arquivo":"C:\\...\\001.jpg","copias":2}, ...]
#   TOTEM_TITULO       nome dos trabalhos na fila do Windows (ex.: "Pedido 0007")
#   TOTEM_SO_PAPEIS    "1" = so lista os papeis do driver, nao imprime
# Saida: linhas JSON. Antes de cada folha sai {"enviando":n}; no fim, uma linha com "ok".
# "fase" diz se a falha foi antes ("preparo") ou depois ("impressao") de mandar algo
# para a impressora, e "enviadas" quantas folhas ja tinham sido entregues ao Windows.

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$fase = 'preparo'
$enviadas = 0
$total = 0

function Responder($dados) {
    $dados | ConvertTo-Json -Compress -Depth 5 | Write-Output
    [Console]::Out.Flush()
}

try {
    Add-Type -AssemblyName System.Drawing
    $doc = New-Object System.Drawing.Printing.PrintDocument
    if ($env:TOTEM_IMPRESSORA) { $doc.PrinterSettings.PrinterName = $env:TOTEM_IMPRESSORA }
    if (-not $doc.PrinterSettings.IsValid) {
        Responder @{ ok = $false; fase = $fase; codigo = 'sem-impressora'; erro = 'Impressora nao encontrada no Windows.' }
        exit 0
    }
    $nome = $doc.PrinterSettings.PrinterName

    # Impressora "sendo removida" pelo Windows (ExtendedPrinterStatus 16): costuma acontecer quando
    # a fila ficou com documentos presos e o Windows recriou a impressora com outro nome.
    # Qualquer trabalho novo nela falha com "A impressora especificada foi excluida".
    if ($env:TOTEM_SO_PAPEIS -ne '1') {
        try {
            $cim = Get-CimInstance Win32_Printer | Where-Object { $_.Name -eq $nome } | Select-Object -First 1
            if ($cim -and $cim.ExtendedPrinterStatus -eq 16) {
                Responder @{ ok = $false; fase = $fase; codigo = 'impressora-excluida'; erro = 'O Windows esta removendo esta impressora.'; impressora = $nome; enviadas = 0 }
                exit 0
            }
        } catch {}
    }

    # medidas do driver vem em centesimos de polegada (x 0.254 = mm)
    $papeis = @()
    foreach ($p in $doc.PrinterSettings.PaperSizes) {
        $papeis += @{ nome = [string]$p.PaperName; largura = [math]::Round($p.Width * 0.254, 1); altura = [math]::Round($p.Height * 0.254, 1) }
    }
    if ($env:TOTEM_SO_PAPEIS -eq '1') {
        Responder @{ ok = $true; impressora = $nome; papeis = $papeis }
        exit 0
    }

    # papel do driver mais proximo da medida pedida (em pe ou deitado), com ate 8 mm de folga
    $lado1 = [double]$env:TOTEM_LARGURA_MM
    $lado2 = [double]$env:TOTEM_ALTURA_MM
    $melhor = $null
    $menor = 100000
    foreach ($p in $doc.PrinterSettings.PaperSizes) {
        $w = $p.Width * 0.254
        $h = $p.Height * 0.254
        $d = [math]::Max([math]::Abs([math]::Min($w, $h) - $lado1), [math]::Abs([math]::Max($w, $h) - $lado2))
        if ($d -lt $menor) { $menor = $d; $melhor = $p }
    }
    if (($null -eq $melhor) -or ($menor -gt 8)) {
        Responder @{ ok = $false; fase = $fase; codigo = 'sem-papel'; erro = 'O driver da impressora nao tem papel nesta medida.'; impressora = $nome; papeis = $papeis }
        exit 0
    }

    $itens = Get-Content -Raw -Encoding UTF8 -Path $env:TOTEM_TRABALHO | ConvertFrom-Json
    $fila = New-Object System.Collections.ArrayList
    foreach ($it in $itens) {
        for ($c = 0; $c -lt [int]$it.copias; $c++) { [void]$fila.Add([string]$it.arquivo) }
    }
    $total = $fila.Count
    if ($total -eq 0) {
        Responder @{ ok = $false; fase = $fase; codigo = 'falha'; erro = 'Nenhuma foto para imprimir.' }
        exit 0
    }
    foreach ($arquivo in $fila) {
        if (-not (Test-Path -LiteralPath $arquivo)) { throw "Arquivo nao encontrado: $arquivo" }
    }

    $titulo = if ($env:TOTEM_TITULO) { $env:TOTEM_TITULO } else { 'Amor por Fotos' }
    $doc.DefaultPageSettings.PaperSize = $melhor
    $doc.DefaultPageSettings.Landscape = $false
    $doc.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)
    $doc.OriginAtMargins = $false
    # uma copia por trabalho: as copias pedidas ja estao na fila, uma folha cada
    $doc.PrinterSettings.Copies = 1
    # sem a janelinha "Imprimindo..."
    $doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController

    $script:atual = $null
    $script:falha = $null
    $script:paginou = $false
    $doc.add_PrintPage({
        param($remetente, $e)
        $script:paginou = $true
        try {
            $img = [System.Drawing.Image]::FromFile($script:atual)
            try {
                $pagina = $e.PageBounds
                # foto e papel na mesma orientacao
                if (($pagina.Width -gt $pagina.Height) -ne ($img.Width -gt $img.Height)) {
                    $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipNone)
                }
                # cobre a folha inteira mantendo a proporcao (sem margem)
                $escala = [math]::Max($pagina.Width / $img.Width, $pagina.Height / $img.Height)
                $w = $img.Width * $escala
                $h = $img.Height * $escala
                $x = ($pagina.Width - $w) / 2 - $e.PageSettings.HardMarginX
                $y = ($pagina.Height - $h) / 2 - $e.PageSettings.HardMarginY
                $e.Graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                $e.Graphics.DrawImage($img, [single]$x, [single]$y, [single]$w, [single]$h)
            } finally {
                $img.Dispose()
            }
        } catch {
            $script:falha = $_.Exception.Message
        }
        # uma folha por trabalho
        $e.HasMorePages = $false
    })

    foreach ($arquivo in $fila) {
        $script:atual = $arquivo
        $script:falha = $null
        $script:paginou = $false
        $doc.DocumentName = "$titulo - folha $($enviadas + 1) de $total"
        # a partir daqui algo pode ja estar na impressora: nada de reimprimir automaticamente
        $fase = 'impressao'
        Responder @{ enviando = $enviadas + 1; total = $total }
        $doc.Print()
        if ($null -ne $script:falha) { throw $script:falha }
        $enviadas++
    }
    Responder @{ ok = $true; impressora = $nome; papel = [string]$melhor.PaperName; folhas = $enviadas; enviadas = $enviadas; total = $total }
} catch {
    # codigo de erro do Windows por baixo da excecao do PowerShell
    $ex = $_.Exception
    while ($ex.InnerException) { $ex = $ex.InnerException }
    $win = if ($ex -is [System.ComponentModel.Win32Exception]) { $ex.NativeErrorCode } else { 0 }
    # 1905 = impressora excluida; 1801 = nome de impressora invalido
    $codigo = if (($win -eq 1905) -or ($win -eq 1801)) { 'impressora-excluida' } else { 'falha' }
    # o Windows recusou o trabalho antes de desenhar qualquer pagina: nada foi impresso
    if (($enviadas -eq 0) -and (-not $script:paginou)) { $fase = 'preparo' }
    Responder @{ ok = $false; fase = $fase; codigo = $codigo; erro = [string]$_.Exception.Message; enviadas = $enviadas; total = $total; impressora = $nome }
}
