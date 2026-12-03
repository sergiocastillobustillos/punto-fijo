@echo off
title Punto Fijo
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0servidor.ps1" -Abrir
if errorlevel 1 pause
