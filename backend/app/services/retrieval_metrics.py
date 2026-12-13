from math import log2


METRICS = ("recall_at_k", "mrr_at_k", "ndcg_at_k")


def _location(passage):
    return passage.get("page"), passage.get("chunk")


def _unavailable(k, reason):
    return {name: {"value": None, "status": "not_applicable", "reason": reason, "cutoff": k} for name in METRICS}


def ranked_retrieval(case, document_passages, retrieved, document_id, k):
    """Score the saved human labels against this run's document and ranked results."""
    labels = [quote for quote in case["evidence"] if quote.get("relevance") is not None]
    if not labels:
        return _unavailable(k, "Add reviewed passage relevance labels to score ranked retrieval.")

    by_location = {_location(p): p["text"] for p in document_passages}
    relevant = {}
    for quote in labels:
        location = _location(quote)
        if quote["text"] not in by_location.get(location, ""):
            return _unavailable(k, "A reviewed passage does not match the indexed document in this target.")
        relevant[location] = max(relevant.get(location, 0), quote["relevance"])

    gains, seen = [], set()
    for passage in retrieved[:k]:
        location = _location(passage)
        grade = 0
        if passage.get("document_id") == document_id and location not in seen:
            grade = relevant.get(location, 0)
            seen.add(location)
        gains.append(grade)

    ranks = [rank for rank, grade in enumerate(gains, 1) if grade]
    ideal = sorted(relevant.values(), reverse=True)[:k]
    dcg = sum((2 ** grade - 1) / log2(rank + 1) for rank, grade in enumerate(gains, 1))
    ideal_dcg = sum((2 ** grade - 1) / log2(rank + 1) for rank, grade in enumerate(ideal, 1))
    values = len(ranks) / len(relevant), 1 / ranks[0] if ranks else 0.0, dcg / ideal_dcg
    return {name: {"value": value, "status": "scored", "reason": None, "cutoff": k}
            for name, value in zip(METRICS, values, strict=True)}
