@echo off
for %%d in (l1 l2) do (
  for %%f in (rgb32 gray64 grad32 mix norm32) do (
    set DIST_MODE=%%d
    set FEATURE_MODE=%%f
    echo Running %%f with %%d
    call tools\score_all.bat > result_%%d_%%f.txt 2>nul
  )
)
set DIST_MODE=
set FEATURE_MODE=
echo Done