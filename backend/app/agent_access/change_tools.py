"""The tools that change something. Each one calls the service the dashboard calls. The catalog records every change
before it is made, under the target named here."""
from urllib.parse import urlsplit

from app.agent_access.catalog import AgentTool, Workspace
from app.agent_access.read_tools import all_sources, channel_line
from app.core.errors import ServiceError
from app.schemas.agent_access import (
    AddedSource, ChangedChannel, ChangedInstructions, ChannelInput, DocumentInput, InstructionsInput, PublishedVersion,
    PublishInput, RemovedSource, RemoveInput, RunEvaluationInput, ServingChannel, StartedEvaluation, SuggestedQuestion,
    TestQuestionInput, WebsiteInput,
)
from app.schemas.assistant import AssistantUpdate
from app.schemas.channels import ChannelUpdate, ChannelVersion
from app.schemas.evaluation import ManualCaseCreate, RunCreate
from app.schemas.source import AddWebsites
from app.schemas.source import WebsiteInput as SourceInput
from app.services.document_service import TEXT_TYPES
from app.services.key_service import WorkspaceAccess

# An evaluation asks a model for every question and grades each answer.
EVALUATIONS_A_DAY = 10
DRAFT = "Draft"


# Draft knowledge

def page_name(url: str) -> str:
    """An address for the record, without what can hold a password or a token."""
    try:
        parts = urlsplit(url.strip())
        return f"{parts.scheme}://{parts.hostname}{parts.path}" if parts.scheme and parts.hostname else "A website"
    except ValueError:
        return "A website"


def add_website(workspace: Workspace, access: WorkspaceAccess, body: WebsiteInput) -> AddedSource:
    before = {item["id"] for item in workspace.sources.list(access.org_id)}
    page = SourceInput(url=body.url, mode="single" if body.pages == 1 else "crawl", page_limit=body.pages)
    source_id, = workspace.sources.add(access.org_id, AddWebsites(websites=[page]))["source_ids"]
    url = workspace.sources.detail(access.org_id, source_id)["url"]
    return AddedSource(id=source_id, kind="website", name=url, already_existed=source_id in before, target=page_name(url))


def file_name(body: DocumentInput) -> str:
    name = body.name.replace("\\", "/").rsplit("/", 1)[-1]
    return name if name.lower().endswith(tuple(TEXT_TYPES)) else f"{name}.md"


def add_document(workspace: Workspace, access: WorkspaceAccess, body: DocumentInput) -> AddedSource:
    name = file_name(body)
    before = {item["id"] for item in workspace.documents.list_documents(access.org_id)}
    added = workspace.documents.jobs.upload(access.org_id, name, body.text.encode())
    return AddedSource(id=added.document_id, kind="document", name=name, already_existed=added.document_id in before, target=name)


def remove_source(workspace: Workspace, access: WorkspaceAccess, body: RemoveInput) -> RemovedSource:
    source = next((item for item in all_sources(workspace, access.org_id) if item.id == body.source_id), None)
    if source is None:
        raise ServiceError(404, "Nothing was removed. There is no website or document with this id in the Draft.")
    if source.name != body.name:
        raise ServiceError(409, "Nothing was removed. This id belongs to a source with another name. Check both in list_sources.")
    if source.kind == "website":
        workspace.sources.delete(access.org_id, source.id)
    else:
        workspace.documents.delete_document(access.org_id, source.id)
    return RemovedSource(id=source.id, kind=source.kind, name=source.name, target=source.name)


# Assistant

def update_instructions(workspace: Workspace, access: WorkspaceAccess, body: InstructionsInput) -> ChangedInstructions:
    previous = workspace.assistants.get(access.org_id).instructions
    saved = workspace.assistants.update(access.org_id, AssistantUpdate(instructions=body.instructions))
    return ChangedInstructions(instructions=saved.instructions, previous=previous, target=DRAFT)


def publish_draft(workspace: Workspace, access: WorkspaceAccess, body: PublishInput) -> PublishedVersion:
    done = workspace.versions.publish_for_agent(access.org_id, body.name, body.note or None, body.channel_ids)
    version = done.version
    return PublishedVersion(
        number=version.number, name=version.name, passages=version.point_count, removed_versions=list(done.removed),
        serving=[ServingChannel.model_validate(item) for item in done.serving], target=f"v{version.number}: {version.name}")


def update_channel(workspace: Workspace, access: WorkspaceAccess, body: ChannelInput) -> ChangedChannel:
    previous = workspace.channels.get(access.org_id, body.channel_id)
    if body.version is not None:
        pin = None if body.version == "latest" else body.version
        saved = workspace.channels.set_version(access.org_id, body.channel_id, ChannelVersion(version=pin))
        what = "follows the latest version" if pin is None else f"version {pin}"
    elif body.enabled is not None:
        saved = workspace.channels.update(access.org_id, body.channel_id, ChannelUpdate(enabled=body.enabled))
        what = "on" if body.enabled else "off"
    else:
        saved = workspace.channels.update(access.org_id, body.channel_id, ChannelUpdate(instructions=body.instructions))
        what = "instructions"
    return ChangedChannel(channel=channel_line(saved, full=True), previous=channel_line(previous, full=True),
                          target=f"{saved.name}: {what}")


# Evaluations

def document_name(workspace: Workspace, access: WorkspaceAccess, document_id: str) -> str:
    return next((item["filename"] for item in workspace.documents.list_documents(access.org_id) if item["id"] == document_id), document_id)


def suggest_test_question(workspace: Workspace, access: WorkspaceAccess, body: TestQuestionInput) -> SuggestedQuestion:
    # Always pending: the person who approves it checks the expected answer.
    saved = workspace.evaluations.add_question(access.org_id, ManualCaseCreate(
        document_id=body.document_id, question=body.question, reference_answer=body.expected_answer,
        kind="unanswerable" if body.unanswerable else "answer", review_status="pending"))
    return SuggestedQuestion(id=saved["id"], document_id=body.document_id, review_status=saved["review_status"],
                             target=document_name(workspace, access, body.document_id))


def run_evaluation(workspace: Workspace, access: WorkspaceAccess, body: RunEvaluationInput) -> StartedEvaluation:
    started = workspace.evaluations.create_run(access.org_id, RunCreate(document_id=body.document_id, target=body.target))
    return StartedEvaluation(evaluation_id=started["run_id"],
                             target=f"{document_name(workspace, access, body.document_id)} on {body.target}")


CHANGE_TOOLS = (
    AgentTool("add_website", "knowledge.write",
              "Add a web page, or up to 100 pages of a website, to the Draft knowledge. Visitors see it after the Draft is "
              "published. An address that is already there is returned as it is.",
              WebsiteInput, add_website, target=lambda body: page_name(body.url)),
    AgentTool("add_document", "knowledge.write",
              "Add a text or Markdown document to the Draft knowledge. Visitors see it after the Draft is published. It does not "
              "replace a document with the same name.", DocumentInput, add_document, target=file_name),
    AgentTool("update_instructions", "assistant.write",
              "Replace the Draft's instructions, which tell the assistant how to answer. Read the present ones with get_assistant "
              "first and send the whole text. Visitors see it after the Draft is published.",
              InstructionsInput, update_instructions, target=lambda body: DRAFT),
    AgentTool("suggest_test_question", "evaluations.run",
              "Suggest a test question with its expected answer for one document. A person approves it before an evaluation asks it.",
              TestQuestionInput, suggest_test_question, target=lambda body: body.document_id),
    AgentTool("run_evaluation", "evaluations.run",
              "Ask a document's approved test questions and score the answers of the Draft or of a version. It costs model calls. "
              f"A key can start {EVALUATIONS_A_DAY} a day.", RunEvaluationInput, run_evaluation,
              target=lambda body: f"{body.document_id} on {body.target}", daily=EVALUATIONS_A_DAY),
    AgentTool("publish_draft", "versions.publish",
              "Publish the Draft as a new version. Visitors of every channel that follows the latest version get it at once. Name "
              "those channels to the person you work for and get their agreement first.",
              PublishInput, publish_draft, target=lambda body: body.name, destructive=True),
    AgentTool("update_channel", "channels.manage",
              "Change one thing about a channel: switch it on or off, choose its version, or replace its own instructions. Visitors "
              "notice at once. To undo a publish, set the earlier version.",
              ChannelInput, update_channel, target=lambda body: body.channel_id, destructive=True),
    AgentTool("remove_source", "knowledge.delete",
              "Remove a website or document from the Draft knowledge. It cannot be undone. Tell the person you work for which sources "
              "you would remove and wait for their agreement first.",
              RemoveInput, remove_source, target=lambda body: body.name, destructive=True),
)
