@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js bulunamadi. https://nodejs.org adresinden LTS surumunu kur. & pause & exit /b 1)
start "" http://127.0.0.1:4161
node sunucu.js
pause
