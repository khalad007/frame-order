@echo off
for %%d in (cuts action static fade cartoon cuts_long action_hd) do (
  echo.
  echo ================= %%d =================
  node order.js testdata\%%d > out_%%d.txt 2>nul
  node tools\diagnose.js testdata\%%d.truth.json out_%%d.txt testdata\%%d
)