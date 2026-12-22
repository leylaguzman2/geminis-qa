# Captura de TODA la pantalla de Windows (como Impr Pant) para la evidencia de las pruebas.
# La usa test/utils/reglas.ts (capturar). Variables de entorno:
#   CAPTURA_RUTA    archivo .jpg donde se guarda (obligatoria)
#   CAPTURA_X/Y     un punto (píxeles reales) dentro de la ventana del navegador: se captura ese monitor
#   CAPTURA_TITULO  título de la pestaña: esa ventana se trae al frente antes de capturar
# Prueba manual: npm run captura:probar
$ErrorActionPreference = 'Stop'
$ayuda = $false
try {
  Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class VentanaQA { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n); [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e); }'
  [void][VentanaQA]::SetProcessDPIAware()
  $ayuda = $true
} catch { [Console]::Error.WriteLine("Aviso: sin ayuda de ventanas ($($_.Exception.Message))") }
# Trae al frente la ventana del navegador de la prueba (por el título de la pestaña) para que no la tape otra.
if ($ayuda -and $env:CAPTURA_TITULO) {
  try {
    $v = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like ($env:CAPTURA_TITULO + '*') } | Select-Object -First 1
    if ($v) { [VentanaQA]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [VentanaQA]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero); [void][VentanaQA]::ShowWindow($v.MainWindowHandle, 3); [void][VentanaQA]::SetForegroundWindow($v.MainWindowHandle); Start-Sleep -Milliseconds 400 }
  } catch { }
}
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$punto = New-Object System.Drawing.Point ([int]$env:CAPTURA_X), ([int]$env:CAPTURA_Y)
$area = [System.Windows.Forms.Screen]::FromPoint($punto).Bounds
if (-not $ayuda) {
  # Sin SetProcessDPIAware, Windows da el tamaño "escalado" (125 %, 150 %...): se usa la resolución real.
  try { $vc = Get-CimInstance Win32_VideoController | Where-Object { $_.CurrentHorizontalResolution } | Select-Object -First 1
        if ($vc -and $vc.CurrentHorizontalResolution -gt $area.Width) { $area = New-Object System.Drawing.Rectangle 0, 0, $vc.CurrentHorizontalResolution, $vc.CurrentVerticalResolution } } catch { }
}
$bmp = New-Object System.Drawing.Bitmap $area.Width, $area.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($area.Left, $area.Top, 0, 0, $bmp.Size)
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$param = New-Object System.Drawing.Imaging.EncoderParameters 1
$param.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]70)
$bmp.Save($env:CAPTURA_RUTA, $codec, $param)
$g.Dispose(); $bmp.Dispose()
Write-Output "OK $($area.Width)x$($area.Height)"
