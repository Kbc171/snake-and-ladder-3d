@echo off
title Snakes and Ladders 3D - Captive Hotspot Server
cd /d "%~dp0"
echo Starting Snakes & Ladders 3D Captive & Hotspot Server...
echo Note: If Windows Defender Firewall asks for access, click "Allow access" so hotspot devices can connect!
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server\HotspotServer.ps1" -Port 80 -SecondaryPort 8080 -EnableDns
pause
