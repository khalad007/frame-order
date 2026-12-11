# Notes

I list the frames by name and print them in reverse. The names are random, so this is a
random order. It goes wrong everywhere.


# Notes (draft)

## Baseline (step 3)
- 32x32 RGB box-average features, mean abs difference, greedy edge path + 2-opt.
- Adjacent accuracy 0.95-1.0 on all my test clips, but directed accuracy and Kendall tau are poor on clips with cuts and fades.
- Pieces of the video are found well, but their orientation and order are not.