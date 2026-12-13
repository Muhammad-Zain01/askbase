def judge_verdicts(metric, responses):
    """Use the actual Ragas responses that fed the score, including both directions of factual correctness."""
    def verdict(statement, supported, reason, comparison):
        return {"statement": statement, "supported": bool(supported), "reason": reason, "comparison": comparison}

    if metric == "context_recall":
        return [verdict(c.statement, c.attributed, c.reason, "reference_to_passages")
                for response in responses for c in response.classifications]
    if metric == "context_precision":
        return [verdict(f"Passage at rank {rank}", response.verdict, response.reason, "passage_relevance")
                for rank, response in enumerate(responses, 1)]
    if metric == "faithfulness":
        return [verdict(c.statement, c.verdict, c.reason, "answer_to_passages")
                for response in responses for c in response.statements if not isinstance(c, str)]
    if metric == "factual_correctness":
        checks, direction = [], 0
        for response in responses:
            if hasattr(response, "claims"):
                direction += 1
            else:
                comparison = "answer_to_reference" if direction == 1 else "reference_to_answer"
                checks.extend(verdict(c.statement, c.verdict, c.reason, comparison) for c in response.statements)
        return checks
    return []
