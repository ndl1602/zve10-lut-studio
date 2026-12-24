@echo off
title Sony ZV-E10 LUT Studio
cd /d "D:\AGENT LUONG\Projects\zve10-lut-studio"
start "" http://localhost:8787
"D:\AGENT LUONG\Installs\zve10-studio-venv\Scripts\python.exe" "D:\AGENT LUONG\Projects\zve10-lut-studio\server.py"
pause
