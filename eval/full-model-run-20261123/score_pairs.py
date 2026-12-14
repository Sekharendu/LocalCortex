"""Full model run (Nov 23): local int8 bge-reranker-v2-m3 score for every (question, top-20 candidate) pair, as in
eval/final-test-20261117/score_pairs.py. Saved scores from earlier runs are reused when the question id, chunk index and
query text are identical (the score depends only on query + chunk text); everything else is scored here on CPU.
Resumable: skips ids already in scores.jsonl. No Cloudflare calls.
Run (repo root): X:/LocalCortex-rerank-test/venv/Scripts/python.exe -X utf8 eval/full-model-run-20261123/score_pairs.py
"""
import json, sys, time
from pathlib import Path
HERE = Path(__file__).parent
EVAL = HERE.parent
def jl(p):
    p = Path(p)
    return [json.loads(l) for l in open(p, encoding="utf-8") if l.strip()] if p.exists() else []

# Saved scores: {id: (query, {chunkIndex: score})}
saved = {}
def add(cand_file, score_file, key="id"):
    q = {r[key]: r.get("query") for r in jl(cand_file)}
    for s in jl(score_file):
        i = s.get(key) or s.get("id") or s.get("caseId")
        if i in q and q[i]: saved[i] = (q[i], s["scores"])
add(EVAL / "final-test-20261117/candidates-ragbench.jsonl", EVAL / "final-test-20261117/scores-ragbench.jsonl")
add(EVAL / "final-test-20261117/candidates-qasper-pdf.jsonl", EVAL / "final-test-20261117/scores-qasper-pdf.jsonl")
add(EVAL / "final-test-20261117/candidates-qasper-docx.jsonl", EVAL / "final-test-20261117/scores-qasper-docx.jsonl")
add(EVAL / "ragbench-20261115/rerank/candidates.jsonl", EVAL / "ragbench-20261115/rerank/scores.jsonl")
s1q = json.load(open(EVAL / "scenario1-rerank-bge-v2-m3-int8-20261113/queries.json", encoding="utf-8"))
for s in jl(EVAL / "scenario1-rerank-bge-v2-m3-int8-20261113/scores.jsonl"):
    if s["caseId"] in s1q: saved.setdefault(s["caseId"], (s1q[s["caseId"]], s["scores"]))

rows = jl(HERE / "candidates.jsonl")
out = HERE / "scores.jsonl"
done = {r["id"] for r in jl(out)}
todo = [r for r in rows if r["id"] not in done]
rr = None
t0, reused, scored = time.time(), 0, 0
with open(out, "a", encoding="utf-8") as fo:
    for i, r in enumerate(todo, 1):
        idx = list(r["texts"].keys())
        sq, ss = saved.get(r["id"], (None, {}))
        have = {k: ss[k] for k in idx if sq == r["query"] and k in ss}
        need = [k for k in idx if k not in have]
        if need:
            if rr is None:
                sys.path.insert(0, r"X:\LocalCortex-rerank-test\scripts")
                from rr import Reranker
                rr = Reranker()
            vals = rr.score(r["query"], [r["texts"][k] for k in need])
            have.update({k: float(v) for k, v in zip(need, vals)})
        reused += len(idx) - len(need); scored += len(need)
        fo.write(json.dumps({"id": r["id"], "scores": {k: have[k] for k in idx}, "reused": len(idx) - len(need), "scored": len(need)}) + "\n"); fo.flush()
        if i % 50 == 0:
            el = time.time() - t0
            print(json.dumps({"done": i, "of": len(todo), "pairsReused": reused, "pairsScored": scored, "etaMin": round(el / i * (len(todo) - i) / 60)}), flush=True)
print(json.dumps({"finished": True, "rows": len(todo), "pairsReused": reused, "pairsScored": scored}))
