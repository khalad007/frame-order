@echo off
for %%d in (cuts_long mid_count big_count big_res fmt_gray fmt_rgb48 fmt_rgba fmt_pal fmt_tiny16 fmt_tiny5 edge0 edge1 edge2 edge_dup edge_mixed) do (
  echo.
  echo ===== %%d =====
  echo start %time%
  node order.js testdata\%%d > out_%%d.txt 2> err_%%d.txt
  if errorlevel 1 (echo RUN FAILED) else (echo run ok)
  echo end %time%
  node tools\validate.js testdata\%%d out_%%d.txt
  if exist testdata\%%d.truth.json node tools\score.js testdata\%%d.truth.json out_%%d.txt | findstr /B "Adjacent"
  findstr /C:"Total" /C:"rror" err_%%d.txt
)