Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName WindowsBase

$outDir = "d:\Game\SPLIT\assets-dev\classroom\textures"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$w = 2048
$h = 1024
$rtb = New-Object System.Windows.Media.Imaging.RenderTargetBitmap($w, $h, 96, 96, [System.Windows.Media.PixelFormats]::Pbgra32)
$dv = New-Object System.Windows.Media.DrawingVisual
$dc = $dv.RenderOpen()

$chalkBrush = New-Object System.Windows.Media.SolidColorBrush([System.Windows.Media.Color]::FromArgb(235, 240, 238, 228))
$softBrush = New-Object System.Windows.Media.SolidColorBrush([System.Windows.Media.Color]::FromArgb(195, 226, 224, 212))
$pen = New-Object System.Windows.Media.Pen($softBrush, 3.2)
$typeface = New-Object System.Windows.Media.Typeface("Nirmala UI")
$culture = [System.Globalization.CultureInfo]::GetCultureInfo("en-US")

function Draw-ChalkText($text, $x, $y, $size, $brush, $center=$false) {
    $ft = New-Object System.Windows.Media.FormattedText(
        $text, $culture, [System.Windows.FlowDirection]::LeftToRight, $typeface, $size, $brush, 1.0
    )
    $px = if ($center) { $x - ($ft.Width / 2.0) } else { $x }
    $dc.DrawText($ft, (New-Object System.Windows.Point($px, $y)))
    return $ft.Width
}

# Center Malayalam lesson header & proverb
$w1 = Draw-ChalkText "മലയാളം" 1024 140 76 $chalkBrush $true
$dc.DrawLine($pen, (New-Object System.Windows.Point((1024 - $w1/2 - 12), 240)), (New-Object System.Windows.Point((1024 + $w1/2 + 12), 240)))

Draw-ChalkText "പാഠം 4" 1024 275 56 $softBrush $true
Draw-ChalkText "വിദ്യയാണ് ഏറ്റവും വലിയ സമ്പത്ത്." 1024 415 58 $chalkBrush $true

# Date top-right
Draw-ChalkText "തീയതി : 12/01" 1590 120 40 $softBrush $false

# Left column rollover arithmetic
$eqs = @("2 + 2 = 4", "2 + 3 = 0", "4 + 2 = 1", "4 + 3 = 2")
for ($i = 0; $i -lt $eqs.Count; $i++) {
    $ey = 145 + $i * 92
    Draw-ChalkText $eqs[$i] 105 $ey 44 $softBrush $false
    $dc.DrawLine($pen, (New-Object System.Windows.Point(95, ($ey + 64))), (New-Object System.Windows.Point(340, ($ey + 64))))
}

# Right triangle diagram & Pythagorean equation
$triPen = New-Object System.Windows.Media.Pen($softBrush, 3.5)
$pA = New-Object System.Windows.Point(1620, 480)
$pB = New-Object System.Windows.Point(1620, 720)
$pC = New-Object System.Windows.Point(1880, 720)
$dc.DrawLine($triPen, $pA, $pB)
$dc.DrawLine($triPen, $pB, $pC)
$dc.DrawLine($triPen, $pA, $pC)
$dc.DrawRectangle($null, $triPen, (New-Object System.Windows.Rect(1620, 692, 28, 28)))
Draw-ChalkText "a² + b² = c²" 1630 760 40 $softBrush $false

$dc.Close()
$rtb.Render($dv)

$enc = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
$enc.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($rtb))
$fs = [System.IO.File]::Open("$outDir\chalk_text_raw.png", [System.IO.FileMode]::Create)
$enc.Save($fs)
$fs.Close()
Write-Output "RENDERED_MALAYALAM_CHALK"
