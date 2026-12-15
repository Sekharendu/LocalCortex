# Full model run: progress

Updated 2026-12-10T15:53:39.733Z (rewritten after every run by report.mts).

Answers per model. "Refused" = the answer matches the app's refusal sentences (src/generation/refusal.ts); it is not a correctness grade (grading comes after the run).

| Model | Answered | Empty | Failed calls | Refused | Avg neurons | Avg in / out tokens | Avg seconds | Cut at 512 |
|---|---|---|---|---|---|---|---|---|
| granite | 1676 / 1676 | 0 | 11 | 373 (22.3%) | 4.8 | 2845 / 43 | 2.7 | 0 |
| glm | 1676 / 1676 | 0 | 15 | 181 (10.8%) | 17.7 | 2864 / 54 | 4.6 | 6 |
| gemma | 1676 / 1676 | 0 | 6 | 252 (15.0%) | 30.3 | 3122 / 73 | 3.1 | 5 |

By set (answered / questions):

| Set | Questions | granite | glm | gemma |
|---|---|---|---|---|
| qasper-dev | 610 | 610 | 610 | 610 |
| qasper-test | 261 | 261 | 261 | 261 |
| ragbench-dev | 565 | 565 | 565 | 565 |
| ragbench-test | 240 | 240 | 240 | 240 |

Neurons by UTC day (from ledger.jsonl, every call counted):

| UTC day | Calls | granite | glm | gemma | Total |
|---|---|---|---|---|---|
| 2026-11-23 | 569 | 914.8 | 3310.6 | 5747.0 | 9972.4 |
| 2026-11-24 | 525 | 840.4 | 3089.5 | 5223.9 | 9153.8 |
| 2026-11-25 | 285 | 460.9 | 1648.0 | 2856.7 | 4965.6 |
| 2026-11-26 | 202 | 314.4 | 1199.5 | 1987.1 | 3501.0 |
| 2026-11-27 | 398 | 636.2 | 2363.8 | 3962.6 | 6962.6 |
| 2026-11-28 | 280 | 447.8 | 1640.2 | 2854.4 | 4942.3 |
| 2026-11-29 | 320 | 456.6 | 1657.3 | 2854.7 | 4968.6 |
| 2026-11-30 | 294 | 454.9 | 1671.1 | 2848.3 | 4974.3 |
| 2026-12-01 | 390 | 632.5 | 2323.1 | 3992.9 | 6948.5 |
| 2026-12-02 | 279 | 449.1 | 1702.7 | 2811.2 | 4963.0 |
| 2026-12-03 | 399 | 638.1 | 2324.4 | 4006.4 | 6968.9 |
| 2026-12-04 | 284 | 452.6 | 1652.7 | 2852.9 | 4958.1 |
| 2026-12-05 | 278 | 451.8 | 1629.1 | 2889.8 | 4970.6 |
| 2026-12-06 | 285 | 453.2 | 1680.5 | 2841.1 | 4974.8 |
| 2026-12-07 | 289 | 462.0 | 1665.6 | 2853.2 | 4980.9 |
| 2026-12-08 | 20 | 26.0 | 108.0 | 182.3 | 316.2 |

Total so far: 88521.7 neurons. Estimated left at the current averages: 0 neurons (~0 days at 5,000).

Runs (runs.jsonl):

| Started (UTC) | Cap | Spent this run | Day total | Answered | Stopped because |
|---|---|---|---|---|---|
| 2026-11-23 16:52 | 10000 | 9972.4 | 9972.4 | 568 | cap: spent 9972.4 of 10000; next glm call could cost 32.1 |
| 2026-11-23 18:19 | 5000 | 0.0 | 9972.4 | 0 | cap: spent 9972.4 of 5000; next glm call could cost 32.1 |
| 2026-11-24 05:54 | 5000 | 0.0 | 0.0 | 0 | HTTP 429 from Cloudflare |
| 2026-11-24 07:59 | 5000 | 0.0 | 0.0 | 0 | HTTP 429 from Cloudflare |
| 2026-11-24 08:05 | 5000 | 0.0 | 0.0 | 0 | HTTP 429 from Cloudflare |
| 2026-11-24 10:30 | 5000 | 0.0 | 0.0 | 0 | HTTP 429 from Cloudflare |
| 2026-11-24 12:30 | 5000 | 0.0 | 0.0 | 0 | HTTP 429 from Cloudflare |
| 2026-11-24 15:26 | 5000 | 0.0 | 0.0 | 0 | HTTP 429 from Cloudflare |
| 2026-11-24 15:31 | 5000 | 0.0 | 0.0 | 0 | HTTP 429 from Cloudflare |
| 2026-11-24 16:30 | 5000 | 0.0 | 0.0 | 0 | HTTP 429 from Cloudflare |
| 2026-11-24 17:32 | 5000 | 4968.6 | 4968.6 | 279 | cap: spent 4968.6 of 5000; next glm call could cost 36.9 |
| 2026-11-24 18:30 | 5000 | 0.0 | 9153.8 | 0 | cap: spent 9153.8 of 5000; next gemma call could cost 56.9 |
| 2026-11-25 05:52 | 5000 | 2432.0 | 2432.0 | 143 | HTTP 429 from Cloudflare |
| 2026-11-25 15:44 | 5000 | 0.0 | 2432.0 | 0 | HTTP 429 from Cloudflare |
| 2026-11-25 15:52 | 5000 | 0.0 | 2432.0 | 0 | HTTP 429 from Cloudflare |
| 2026-11-25 19:18 | 5000 | 2533.6 | 4965.6 | 138 | cap: spent 4965.6 of 5000; next glm call could cost 44.4 |
| 2026-11-25 19:52 | 5000 | 0.0 | 4965.6 | 0 | cap: spent 4965.6 of 5000; next glm call could cost 44.4 |
| 2026-11-26 06:20 | 5000 | 3501.0 | 3501.0 | 197 | HTTP 429 from Cloudflare |
| 2026-11-26 12:20 | 5000 | 0.0 | 3501.0 | 0 | HTTP 429 from Cloudflare |
| 2026-11-26 14:20 | 5000 | 0.0 | 3501.0 | 0 | HTTP 429 from Cloudflare |
| 2026-11-26 16:20 | 5000 | 0.0 | 3501.0 | 0 | HTTP 429 from Cloudflare |
| 2026-11-26 18:20 | 5000 | 0.0 | 3501.0 | 0 | HTTP 429 from Cloudflare |
| 2026-11-27 05:50 | 5000 | 4960.8 | 4960.8 | 283 | cap: spent 4960.8 of 5000; next glm call could cost 44.4 |
| 2026-11-27 07:50 | 5000 | 0.0 | 4960.8 | 0 | cap: spent 4960.8 of 5000; next glm call could cost 44.4 |
| 2026-11-27 09:50 | 5000 | 0.0 | 4960.8 | 0 | cap: spent 4960.8 of 5000; next glm call could cost 44.4 |
| 2026-11-27 15:35 | 5000 | 0.0 | 4960.8 | 0 | cap: spent 4960.8 of 5000; next glm call could cost 44.4 |
| 2026-11-27 15:50 | 5000 | 0.0 | 4960.8 | 0 | cap: spent 4960.8 of 5000; next glm call could cost 44.4 |
| 2026-11-27 17:50 | 5000 | 0.0 | 4960.8 | 0 | cap: spent 4960.8 of 5000; next glm call could cost 44.4 |
| 2026-11-27 18:17 | 7000 | 2001.7 | 6962.6 | 115 | cap: spent 6962.6 of 7000; next gemma call could cost 59.7 |
| 2026-11-28 11:40 | 5000 | 4942.3 | 4942.3 | 279 | cap: spent 4942.3 of 5000; next gemma call could cost 59.7 |
| 2026-11-28 14:03 | 5000 | 0.0 | 4942.3 | 0 | cap: spent 4942.3 of 5000; next gemma call could cost 59.7 |
| 2026-11-28 15:40 | 5000 | 0.0 | 4942.3 | 0 | cap: spent 4942.3 of 5000; next gemma call could cost 59.7 |
| 2026-11-29 07:40 | 5000 | 3754.8 | 4968.6 | 215 | cap: spent 4968.6 of 5000; next gemma call could cost 59.7 |
| 2026-11-29 09:46 | 5000 | 0.0 | 4968.6 | 0 | cap: spent 4968.6 of 5000; next gemma call could cost 59.7 |
| 2026-11-29 11:46 | 5000 | 0.0 | 4968.6 | 0 | cap: spent 4968.6 of 5000; next gemma call could cost 59.7 |
| 2026-11-29 14:55 | 5000 | 0.0 | 4968.6 | 0 | cap: spent 4968.6 of 5000; next gemma call could cost 59.7 |
| 2026-11-29 15:46 | 5000 | 0.0 | 4968.6 | 0 | cap: spent 4968.6 of 5000; next gemma call could cost 59.7 |
| 2026-11-30 14:47 | 5000 | 4974.3 | 4974.3 | 294 | cap: spent 4974.3 of 5000; next gemma call could cost 59.7 |
| 2026-12-01 05:52 | 5000 | 4973.1 | 4973.1 | 281 | cap: spent 4973.1 of 5000; next glm call could cost 44.4 |
| 2026-12-01 06:47 | 5000 | 0.0 | 4973.1 | 0 | cap: spent 4973.1 of 5000; next glm call could cost 44.4 |
| 2026-12-01 07:51 | 5000 | 0.0 | 4973.1 | 0 | cap: spent 4973.1 of 5000; next glm call could cost 44.4 |
| 2026-12-01 09:54 | 5000 | 0.0 | 4973.1 | 0 | cap: spent 4973.1 of 5000; next glm call could cost 44.4 |
| 2026-12-01 10:47 | 5000 | 0.0 | 4973.1 | 0 | cap: spent 4973.1 of 5000; next glm call could cost 44.4 |
| 2026-12-01 12:05 | 5000 | 0.0 | 4973.1 | 0 | cap: spent 4973.1 of 5000; next glm call could cost 44.4 |
| 2026-12-01 15:49 | 5000 | 0.0 | 4973.1 | 0 | cap: spent 4973.1 of 5000; next glm call could cost 44.4 |
| 2026-12-01 15:51 | 5000 | 0.0 | 4973.1 | 0 | cap: spent 4973.1 of 5000; next glm call could cost 44.4 |
| 2026-12-01 18:40 | 5000 | 0.0 | 4973.1 | 0 | cap: spent 4973.1 of 5000; next glm call could cost 44.4 |
| 2026-12-01 18:40 | 7000 | 1975.4 | 6948.5 | 109 | cap: spent 6948.5 of 7000; next gemma call could cost 59.7 |
| 2026-12-02 05:57 | 5000 | 4963.0 | 4963.0 | 279 | cap: spent 4963.0 of 5000; next gemma call could cost 59.7 |
| 2026-12-02 07:57 | 5000 | 0.0 | 4963.0 | 0 | cap: spent 4963.0 of 5000; next gemma call could cost 59.7 |
| 2026-12-02 09:57 | 5000 | 0.0 | 4963.0 | 0 | cap: spent 4963.0 of 5000; next gemma call could cost 59.7 |
| 2026-12-02 15:03 | 5000 | 0.0 | 4963.0 | 0 | cap: spent 4963.0 of 5000; next gemma call could cost 59.7 |
| 2026-12-02 18:09 | 5000 | 0.0 | 4963.0 | 0 | cap: spent 4963.0 of 5000; next gemma call could cost 59.7 |
| 2026-12-03 07:24 | 5000 | 4954.5 | 4954.5 | 285 | cap: spent 4954.5 of 5000; next gemma call could cost 59.7 |
| 2026-12-03 11:24 | 5000 | 0.0 | 4954.5 | 0 | cap: spent 4954.5 of 5000; next gemma call could cost 59.7 |
| 2026-12-03 13:24 | 5000 | 0.0 | 4954.5 | 0 | cap: spent 4954.5 of 5000; next gemma call could cost 59.7 |
| 2026-12-03 15:24 | 5000 | 0.0 | 4954.5 | 0 | cap: spent 4954.5 of 5000; next gemma call could cost 59.7 |
| 2026-12-03 17:24 | 5000 | 0.0 | 4954.5 | 0 | cap: spent 4954.5 of 5000; next gemma call could cost 59.7 |
| 2026-12-03 18:50 | 7000 | 2014.3 | 6968.9 | 111 | cap: spent 6968.9 of 7000; next gemma call could cost 59.7 |
| 2026-12-04 05:48 | 5000 | 4892.8 | 4892.8 | 272 | HTTP 429 from Cloudflare |
| 2026-12-04 07:56 | 5000 | 0.0 | 4892.8 | 0 | HTTP 429 from Cloudflare |
| 2026-12-04 09:54 | 5000 | 65.3 | 4958.1 | 4 | cap: spent 4958.1 of 5000; next gemma call could cost 59.7 |
| 2026-12-04 12:13 | 5000 | 0.0 | 4958.1 | 0 | cap: spent 4958.1 of 5000; next gemma call could cost 59.7 |
| 2026-12-04 15:25 | 5000 | 0.0 | 4958.1 | 0 | cap: spent 4958.1 of 5000; next gemma call could cost 59.7 |
| 2026-12-04 15:54 | 5000 | 0.0 | 4958.1 | 0 | cap: spent 4958.1 of 5000; next gemma call could cost 59.7 |
| 2026-12-05 09:28 | 5000 | 4375.4 | 4970.6 | 245 | cap: spent 4970.6 of 5000; next glm call could cost 44.4 |
| 2026-12-05 09:56 | 5000 | 0.0 | 4970.6 | 0 | cap: spent 4970.6 of 5000; next glm call could cost 44.4 |
| 2026-12-05 11:56 | 5000 | 0.0 | 4970.6 | 0 | cap: spent 4970.6 of 5000; next glm call could cost 44.4 |
| 2026-12-05 17:07 | 5000 | 0.0 | 4970.6 | 0 | cap: spent 4970.6 of 5000; next glm call could cost 44.4 |
| 2026-12-05 17:56 | 5000 | 0.0 | 4970.6 | 0 | cap: spent 4970.6 of 5000; next glm call could cost 44.4 |
| 2026-12-06 11:08 | 5000 | 4974.8 | 4974.8 | 285 | cap: spent 4974.8 of 5000; next glm call could cost 44.4 |
| 2026-12-06 13:12 | 5000 | 0.0 | 4974.8 | 0 | cap: spent 4974.8 of 5000; next glm call could cost 44.4 |
| 2026-12-06 15:19 | 5000 | 0.0 | 4974.8 | 0 | cap: spent 4974.8 of 5000; next glm call could cost 44.4 |
| 2026-12-06 18:12 | 5000 | 0.0 | 4974.8 | 0 | cap: spent 4974.8 of 5000; next glm call could cost 44.4 |
| 2026-12-06 19:12 | 5000 | 0.0 | 4974.8 | 0 | cap: spent 4974.8 of 5000; next glm call could cost 44.4 |
| 2026-12-07 08:27 | 5000 | 4980.9 | 4980.9 | 288 | cap: spent 4980.9 of 5000; next glm call could cost 44.4 |
| 2026-12-07 08:44 | 5000 | 0.0 | 4980.9 | 0 | cap: spent 4980.9 of 5000; next glm call could cost 44.4 |
| 2026-12-07 11:32 | 5000 | 0.0 | 4980.9 | 0 | cap: spent 4980.9 of 5000; next glm call could cost 44.4 |
| 2026-12-07 12:44 | 5000 | 0.0 | 4980.9 | 0 | cap: spent 4980.9 of 5000; next glm call could cost 44.4 |
| 2026-12-07 18:09 | 5000 | 0.0 | 4980.9 | 0 | cap: spent 4980.9 of 5000; next glm call could cost 44.4 |
| 2026-12-07 18:44 | 5000 | 0.0 | 4980.9 | 0 | cap: spent 4980.9 of 5000; next glm call could cost 44.4 |
| 2026-12-08 05:55 | 5000 | 316.3 | 316.3 | 20 | all prompts answered |
| 2026-12-08 07:54 | 5000 | 0.0 | 316.3 | 0 | all prompts answered |
| 2026-12-08 09:54 | 5000 | 0.0 | 316.3 | 0 | all prompts answered |
| 2026-12-08 11:54 | 5000 | 0.0 | 316.3 | 0 | all prompts answered |
| 2026-12-08 18:24 | 5000 | 0.0 | 316.3 | 0 | all prompts answered |
| 2026-12-09 13:04 | 5000 | 0.0 | 0.0 | 0 | all prompts answered |
| 2026-12-09 15:26 | 5000 | 0.0 | 0.0 | 0 | all prompts answered |
| 2026-12-09 17:27 | 5000 | 0.0 | 0.0 | 0 | all prompts answered |
| 2026-12-10 05:48 | 5000 | 0.0 | 0.0 | 0 | all prompts answered |
| 2026-12-10 05:53 | 5000 | 0.0 | 0.0 | 0 | all prompts answered |
| 2026-12-10 07:04 | 5000 | 0.0 | 0.0 | 0 | all prompts answered |
| 2026-12-10 07:53 | 5000 | 0.0 | 0.0 | 0 | all prompts answered |
| 2026-12-10 12:23 | 5000 | 0.0 | 0.0 | 0 | all prompts answered |
| 2026-12-10 15:37 | 5000 | 0.0 | 0.0 | 0 | all prompts answered |
| 2026-12-10 15:53 | 5000 | 0.0 | 0.0 | 0 | all prompts answered |
