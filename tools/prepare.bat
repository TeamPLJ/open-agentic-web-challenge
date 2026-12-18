@echo off
rem Dev tool: download YuNet, AuraFace, SFace into models\ and make reference values
cd /d "%~dp0\.."
set PY=python
if exist ".venv\Scripts\python.exe" set PY=.venv\Scripts\python.exe
if exist "..\.venv\Scripts\python.exe" set PY=..\.venv\Scripts\python.exe
set LOG=tools\prepare_log.txt
echo [1/2] download models > %LOG%
%PY% -X utf8 tools\download_models.py >> %LOG% 2>&1
echo [2/2] make reference values >> %LOG%
%PY% -X utf8 tools\make_reference.py >> %LOG% 2>&1
echo DONE >> %LOG%
echo Finished. See tools\prepare_log.txt
timeout /t 5 >nul
