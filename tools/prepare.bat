@echo off
rem Dev tool: convert AdaFace .ckpt to ONNX and make Python reference values
cd /d "%~dp0\.."
set PY=python
if exist ".venv\Scripts\python.exe" set PY=.venv\Scripts\python.exe
if exist "..\.venv\Scripts\python.exe" set PY=..\.venv\Scripts\python.exe
set LOG=tools\prepare_log.txt
echo [1/3] pip install onnx onnxscript > %LOG%
%PY% -m pip install --disable-pip-version-check -q onnx onnxscript >> %LOG% 2>&1
echo [2/3] export AdaFace to ONNX >> %LOG%
%PY% -X utf8 tools\export_adaface_onnx.py >> %LOG% 2>&1
echo [3/3] make reference values >> %LOG%
%PY% -X utf8 tools\make_reference.py >> %LOG% 2>&1
echo DONE >> %LOG%
echo Finished. See tools\prepare_log.txt
timeout /t 5 >nul
