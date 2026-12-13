"""Build a fresh, authorized set of LangChain tools for one invocation."""

from app.tools.knowledge import Turn, knowledge_tool
from app.tools.web import page_tool


def tools_for(turn: Turn, service, question):
    tools = [knowledge_tool(turn)]
    if turn.target.kind == "draft" and not turn.evaluation and "https://" in question:
        provider = service.repository.policy(turn.org_id)["scraper"]
        if provider and (scrape := page_tool(turn, service, provider, question)):
            tools.append(scrape)
    return tools
