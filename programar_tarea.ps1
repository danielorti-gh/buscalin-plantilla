# Registra una tarea de Windows que corre Buscalin cada 30 minutos.
# Ejecutar una vez:  powershell -ExecutionPolicy Bypass -File .\programar_tarea.ps1
# Para quitarla:     Unregister-ScheduledTask -TaskName Buscalin -Confirm:$false

$dir    = $PSScriptRoot
$python = (Get-Command python).Source
New-Item -ItemType Directory -Force "$dir\logs" | Out-Null

$accion = New-ScheduledTaskAction -Execute "cmd.exe" `
    -Argument "/c `"`"$python`" `"$dir\main.py`" >> `"$dir\logs\buscalin.log`" 2>&1`"" `
    -WorkingDirectory $dir
$disparador = New-ScheduledTaskTrigger -Once -At (Get-Date) `
    -RepetitionInterval (New-TimeSpan -Minutes 30)
$ajustes = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries `
    -AllowStartIfOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10)

Register-ScheduledTask -TaskName "Buscalin" -Action $accion -Trigger $disparador `
    -Settings $ajustes -Description "Busca ofertas laborales nuevas" -Force
Write-Host "Tarea 'Buscalin' registrada: corre cada 30 minutos."
