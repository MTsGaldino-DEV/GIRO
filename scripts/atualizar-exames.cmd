@echo off
rem Atalho "Atualizar exames do GIRO": baixa do SharePoint e manda os exames novos para o GIRO.
chcp 65001 >nul
title Atualizar exames do GIRO
cd /d "%~dp0.."

rem Liga o leitor local (Ollama) se estiver desligado. Sem ele a rotina segue, só sem sugerir datas de ASO.
curl -s -o nul --max-time 3 http://127.0.0.1:11434/api/version || if exist "%LOCALAPPDATA%\Programs\Ollama\ollama app.exe" start "" "%LOCALAPPDATA%\Programs\Ollama\ollama app.exe"

echo Atualizando os exames. Se abrir a janela do Microsoft, faça o login nela.
echo A leitura pode demorar. Não feche esta janela.
echo.
call npm run aso:sincronizar
if errorlevel 1 (echo. & echo Terminou com erro. Veja a mensagem acima.) else (echo. & echo Pronto. Abra a Conferência de exames no GIRO para confirmar as datas.)
echo.
pause
