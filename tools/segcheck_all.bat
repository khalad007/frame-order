@echo off
for %%d in (cuts action static fade cartoon cuts_long action_hd) do (
  echo.
  echo ===== %%d =====
  node tools\segcheck.js testdata\%%d.truth.json testdata\%%d 2>nul
)