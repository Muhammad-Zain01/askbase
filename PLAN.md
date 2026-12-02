# Open-Source RAG Application — Project Plan

Status: Prototype. Local document upload, indexing, and chat are implemented.

## What we are building

A self-hostable web application that helps people answer questions from their
documents, with citations that let them inspect the evidence behind each answer.
The initial example use case is a support team querying product documentation.

Users will upload documents, track processing, ask questions, and inspect the
retrieved passages. The application should acknowledge when the available
documents do not provide enough information to answer.

The first release is a single-user reference application. It should run locally
in a browser or on a privately accessible server. Docker Compose will provide a
documented way to run the application and its required services.

## Why we are building it

- Learn the RAG pipeline by implementing, inspecting, and evaluating it.
- Demonstrate Muhammad Zain's engineering judgment through public source code,
  reproducible setup, documented decisions, and measured results.
- Create a useful open-source reference for document-based AI assistants.
- Record experiments and lessons during development, then use them for a
  portfolio case study and technical videos.

The project supports the business-focused positioning at
[muhammad-zain.com](https://muhammad-zain.com/). Public claims should reflect
implemented behavior and published evidence.

## Product direction

- Build a web application first; a desktop application is outside the initial scope.
- Keep ingestion and RAG logic in the backend, separate from the web interface.
- Design an extensible connector interface, with file uploads as the first implementation.
- Use one shared processing pipeline across document sources.
- Keep the initial release single-user; authentication and permissions are later work.
- Self-hosting does not imply fully offline operation: cloud model providers may
  receive document text or retrieved passages. Document the chosen data flow.
- Until authentication exists, deployment instructions must use local access or
  restricted server access rather than an openly accessible public instance.

## First-release features

### 1. Ingestion and connectors

- Upload PDF, Markdown, and plain-text files through the web interface.
- Define a connector contract that supplies document content, stable source
  identity, source metadata, and version or change information.
- Implement an upload connector using that contract.
- Validate supported file types and document configurable upload limits.
- Report unsupported or unreadable files clearly. Scanned PDFs requiring OCR
  are outside this release's supported extraction capabilities.

### 2. Document processing

- Extract text from supported files.
- Split text into chunks with configurable chunking settings.
- Preserve document identity, source name, chunk identity, and page numbers
  where available; preserve section information where practical.
- Do not invent page numbers for Markdown or plain-text documents.
- Track processing failures and provide useful error messages.

### 3. Embeddings and indexing

- Generate embeddings for document chunks.
- Store embeddings and associated chunk metadata in a vector database.
- Persist document records, processing status, and source/version information.
- Document the embedding model and indexing configuration used by a release.

### 4. Retrieval

- Embed a user's question and retrieve relevant passages.
- Make the number of retrieved passages configurable.
- Retain source metadata through retrieval so answers can cite evidence.
- Provide a way to inspect retrieved passages for debugging and evaluation.

### 5. Chat and citations

- Provide a web chat interface for asking questions about indexed documents.
- Generate answers grounded in the retrieved passages.
- Attach citations that open or display the supporting source passages.
- Show document names and page references where available.
- Acknowledge insufficient evidence instead of inventing unsupported answers.
- Treat retrieved document text as evidence, not as instructions that override
  the application's behavior.

### 6. Document management

- List documents and show ingestion states such as queued, processing, ready,
  and failed.
- Prevent duplicate ingestion using content hashes and source identity.
- Support replacing or updating an existing document and reindexing it.
- Ensure successful updates stop serving the superseded document's chunks.
- Support deleting documents and removing their associated chunks and vectors.
- Make failures visible and provide a way to retry failed ingestion.
- Define consistent update and deletion behavior so partial failures do not
  silently leave document records and the index out of sync.

### 7. Evaluation

- Create an initial dataset of 20–30 questions using the sample documents.
- Record expected answers, supporting documents or passages, and whether each
  question is answerable from the corpus.
- Include factual questions, paraphrases, questions requiring multiple passages,
  and questions with insufficient supporting information.
- Provide a repeatable evaluation command or runner.
- Measure retrieval quality separately from answer correctness.
- Evaluate citation support and appropriate abstention on unanswerable questions.
- Publish the evaluation configuration, results, and representative failures.
- Treat this small dataset as an initial diagnostic benchmark, not proof of
  reliability across all domains.

### 8. Observability

- Log ingestion, retrieval, and answer-generation errors with request or job IDs.
- Record ingestion and query latency, including useful stage-level timings.
- Record embedding and generation token usage when reported by the provider;
  distinguish estimates or unavailable values from measured usage.
- Avoid logging credentials or full document contents by default.

### 9. Setup and open-source delivery

- Include redistributable sample PDF, Markdown, and text documents.
- Include example questions and documents that demonstrate updates and missing evidence.
- Provide a README with setup, configuration, ingestion, chat, and evaluation instructions.
- Provide an example environment configuration without secrets.
- Provide Docker Compose configuration and persistent storage instructions.
- Document architecture, data flow, supported formats, and known limitations.
- Select and include an open-source license before publishing the release.

## Main web interface

- **Documents:** upload, inspect status, retry, replace, and delete documents.
- **Chat:** ask questions and inspect cited passages.
- **Evaluation results:** make benchmark outputs easy to inspect; a dedicated
  dashboard is optional for the first release.

Provider credentials and deployment settings may initially use environment
configuration rather than a settings screen.

## High-level architecture

```text
File uploads / future external sources
                  |
             Connectors
                  |
      Extraction and metadata capture
                  |
               Chunking
                  |
        Embeddings and indexing
                  |
     Vector database + document records
                  |
Question -> Retrieval -> Answer generation -> Answer with citations
```

Errors, latency, and token usage should be observable across the pipeline.
Evaluation should exercise retrieval and answer generation independently where useful.

## Implementation milestones

1. **Foundation:** choose the stack, define connector and document contracts,
   prepare sample documents, and document local setup.
2. **Ingestion and indexing:** upload, extract, chunk, embed, persist, and inspect
   processing status and metadata.
3. **Retrieval and chat:** retrieve passages, generate answers, show citations,
   and handle insufficient evidence.
4. **Document lifecycle:** implement duplicate handling, replacement, deletion,
   failure reporting, and retries.
5. **Evaluation and observability:** run the question set, inspect failures,
   measure quality and latency, and record token usage.
6. **Public release:** verify fresh setup, finish documentation and licensing,
   publish measured results, and prepare the case study and videos.

Capture learning notes throughout all milestones. Introduce basic logging during
implementation rather than waiting until the evaluation milestone.

## First-release completion criteria

- A new user can follow the setup instructions and run the application.
- Supported sample documents ingest successfully with usable source metadata.
- Questions return answers with inspectable supporting citations.
- Unsupported questions demonstrate insufficient-information behavior and are
  included in the published evaluation results.
- Repeated uploads do not silently create duplicate indexed documents.
- Successful replacement and deletion prevent retrieval of stale chunks.
- Failures are visible, and the documented recovery path works.
- The 20–30-question evaluation runs reproducibly with a documented corpus,
  configuration, scoring method, and results.
- Error, latency, and token-usage reporting can be inspected.
- Documentation, sample data, and an open-source license are included.

Numeric quality targets will be set after inspecting the initial baseline and
the question set. Do not invent performance or accuracy claims.

## Future roadmap — outside the first release

- Authentication and multi-user access.
- Document permissions enforced during retrieval and source access.
- Image extraction and OCR for scanned documents.
- External connectors such as websites, GitHub, Google Drive, and Notion.
- Scheduled synchronization and explicit handling of source changes and deletions.
- SQL querying with appropriate access controls.
- Hybrid keyword and vector search.
- Reranking retrieved passages.
- Caching with invalidation when source data or relevant configuration changes.
- A desktop client if local-folder access becomes a core user need.

## Learning and public content

For each milestone, record the problem, the chosen approach, alternatives
considered, a failure example, and the observed result after changes.

Planned outputs:

- Engineering notes explaining ingestion, chunking, retrieval, citations, and
  document lifecycle decisions.
- A portfolio case study with the use case, architecture, demo, measured results,
  and limitations.
- Videos based on completed experiments: extraction problems, retrieval failures,
  unsupported answers, citation checking, document updates, and evaluation.

## Decisions still open

- Project name.
- Frontend and backend frameworks and languages.
- Embedding and answer-generation providers/models.
- Vector database and document metadata storage.
- Ingestion job execution and retry mechanism.
- Chunking defaults, retrieval defaults, and upload limits.
- Exact evaluation metrics, scoring rubric, and initial quality targets.
- Open-source license choice.

Choose these during implementation planning. This document records the agreed
product scope; it does not imply that a particular technology has been selected.
