@echo off
for %%d in (cuts action static fade cartoon cuts_long action_hd) do (
  echo.
  echo ===== %%d =====
  dir /b testdata\%%d\*.png | find /c /v ""
  node order.js testdata\%%d > out.txt
  node tools\score.js testdata\%%d.truth.json out.txt
)