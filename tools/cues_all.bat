@echo off
for %%d in (cuts action static fade cartoon cuts_long action_hd cuts_native action_native) do (
  echo.
  echo ===== %%d =====
  node tools\cues.js testdata\%%d.truth.json testdata\%%d 2>nul
)
for %%d in (cuts cuts_long cuts_native) do (
  echo.
  echo ===== segorder %%d =====
  node tools\segorder.js testdata\%%d.truth.json testdata\%%d 2>nul
)