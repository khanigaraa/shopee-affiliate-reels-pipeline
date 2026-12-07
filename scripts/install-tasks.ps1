# Daftarkan jadwal Windows Task Scheduler untuk proyek ini:
#   "Affiliate FB Statistik"  -> update statistik Reels jam 12:00 dan 23:30
#   "Affiliate FB Cek Upload" -> tandai video yang sudah diupload via Shopee, setiap 15 menit
#
# Jalankan dari folder proyek:
#   powershell -ExecutionPolicy Bypass -File scripts\install-tasks.ps1
#
# Untuk menghapus:
#   powershell -ExecutionPolicy Bypass -File scripts\install-tasks.ps1 -Uninstall

param([switch]$Uninstall)

$root = Split-Path -Parent $PSScriptRoot
$vbs = Join-Path $root "run-hidden.vbs"
$statName = "Affiliate FB Statistik"
$cekName = "Affiliate FB Cek Upload"
$names = @($statName, $cekName)

if ($Uninstall) {
  foreach ($n in $names) { Unregister-ScheduledTask -TaskName $n -Confirm:$false -ErrorAction SilentlyContinue }
  Write-Host "Jadwal dihapus."
  return
}

$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

# Statistik 2x sehari
$statAction = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$vbs`" src\stats.js" -WorkingDirectory $root
$statTriggers = @((New-ScheduledTaskTrigger -Daily -At "12:00"), (New-ScheduledTaskTrigger -Daily -At "23:30"))
Register-ScheduledTask -TaskName $statName -Description "Update statistik Reels ke Google Sheet" `
  -Action $statAction -Trigger $statTriggers -Settings $settings -Principal $principal -Force | Out-Null

# Cek upload Shopee setiap 15 menit
$cekAction = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$vbs`" src\cek-upload.js" -WorkingDirectory $root
$cekTrigger = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 15)
Register-ScheduledTask -TaskName $cekName -Description "Tandai video yang sudah diupload lewat aplikasi Shopee" `
  -Action $cekAction -Trigger $cekTrigger -Settings $settings -Principal $principal -Force | Out-Null


foreach ($n in $names) {
  $info = Get-ScheduledTaskInfo -TaskName $n
  Write-Host ("{0}: berikutnya {1}" -f $n, $info.NextRunTime)
}
