@echo off
rem Dev tool: static file hosting for local testing
cd /d "%~dp0\.."
set PY=python
if exist ".venv\Scripts\python.exe" set PY=.venv\Scripts\python.exe
if exist "..\.venv\Scripts\python.exe" set PY=..\.venv\Scripts\python.exe
%PY% -X utf8 tools\serve.py 8080 %*
