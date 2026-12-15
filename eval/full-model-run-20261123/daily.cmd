@echo off
rem Daily full-model run, started by the Windows scheduled task "LocalCortex full model run" (06:00 IST = 00:30 UTC,
rem runs on wake if the PC was asleep). Cap 5,000 neurons per UTC day; the ledger stops any second run the same day
rem from going over it. Output goes to daily.log. Only Cloudflare is needed (prompts are frozen in prompts.jsonl).
cd /d "%~dp0..\.."
echo ===== %DATE% %TIME% >> "eval\full-model-run-20261123\daily.log"
"C:\nvm4w\nodejs\node.exe" --env-file=.env --import tsx eval/full-model-run-20261123/run.mts --cap 5000 >> "eval\full-model-run-20261123\daily.log" 2>&1
