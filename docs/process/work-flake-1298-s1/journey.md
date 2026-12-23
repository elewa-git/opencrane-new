# kubectl patch reader test

Journey on a fresh dev stack: NOT RUN. This change only adjusts a test deadline and has no product journey.

- Date: 11 December 2026.
- Source: `d5620e0c2d90cd618367d45002385c344c3ee5ad`.
- Environment: local worktree; no dev stack used.
- Command: 20 separate runs of `nice -n 10 npx vitest run infra/package/pilot-restore-kube.test.ts --maxWorkers=1 --reporter=dot` while four CPU workers ran `yes`.
- Result: all 20 runs passed. Full command durations were 4,994; 9,548; 5,154; 7,118; 6,454; 5,093; 5,268; 5,578; 5,145; 5,199; 5,106; 6,135; 4,446; 4,291; 4,854; 5,211; 5,215; 5,234; 4,080; and 4,020 ms.
- The test body took 169 ms in an unloaded run. The full command includes Vitest start-up.
