# Remaining verification and follow-up

1. Test the native download and picker on the target desktop. Save a colored build with 9, edit it, cancel 0, then reopen the saved file. Check coordinates, camera movement, colors and transparency. The browser fixture exercises the file events with a generated File, bypassing OS dialogs.
2. Compare overlapping high-opacity colors from several angles. The browser test checks shared-square opacity and insertion order. Weighted blending still approximates color. Compare an exact per-pixel reference before taking on the cost of a different method.
3. Measure sustained editing on real builds. See PROFILING.md for incremental edit results. Profile full scene replacement and scattered deletions before adding any more indexing or upload complexity.
4. Recheck device recovery and rendering on other GPU drivers and display densities. Keep the slider-era appearance and control timing as the reference.
