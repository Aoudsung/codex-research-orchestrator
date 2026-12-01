# Start your first research project

Give Codex a goal. It handles ordinary setup, keeps the research records, and works out the next useful step with you. You do not need to fill a long form or learn the internal commands.

## Install once in your project

Use Python 3.11 or later. From a downloaded release or a clone of this repository, run:

```sh
python3 setup.py install --project /path/to/your-research-project
```

Replace the example path with your project directory. If you have not downloaded the repository yet:

```sh
git clone https://github.com/Aoudsung/codex-research-orchestrator.git
cd codex-research-orchestrator
python3 setup.py install --project /path/to/your-research-project
```

Open that project in Codex. Approve project trust or reload the host if it asks, then invoke `$codex-research-orchestrator` in a conversation or select it in the skill picker.

The full bundle installs the skill in `.agents/skills/codex-research-orchestrator` and optional collaboration files in `.research-orchestrator/runtime/agent-bridge`. It does not set up accounts, connect other agents, or start background services. You can use the research skill without connecting any other provider.

Repeating the installation is safe. After installation, use the updater in your research workspace to get new framework files.

If you installed only the standalone skill, you can start research immediately. Install the full bundle in the same project when you want the optional bridge runtime.

## Updating a workspace

Run these commands in the research workspace you want to update:

```sh
python3 .research-orchestrator/update.py --check
python3 .research-orchestrator/update.py
```

The check downloads the official GitHub archive into a temporary directory, compares the installed components with the candidate, and reports the target version, full commit SHA and planned paths. It makes no changes to the workspace. The apply command checks GitHub `main` again. Use the printed `--revision <full-commit-sha>` to apply the exact candidate you reviewed. Both commands accept `--json`.

The installer retains the project's runtime selection. Changed managed files are backed up under `.research-orchestrator/backups/`. Locally customized companion skills are reported and kept. Project records that use an unmodified built-in template can receive its new version. Customized templates remain in place and pending changes are listed for review. Research databases and client connection settings retain their contents. Restart or reload the client if its tool list still shows the earlier version.

**Older project with no updater.** From a newly extracted current bundle, preview the migration with `python3 setup.py update --source . --project /path/to/project --check`, then remove `--check` to apply it once. Subsequent updates work from the project itself.

**Offline or pinned installation.** Use `python3 .research-orchestrator/update.py --source /path/to/extracted-bundle` for a local 1.6.0-or-newer bundle. Add `--check` for a preview. Use `--revision` for a full commit SHA from the official repository. Older tagged releases retain their original installer.

## Say what you want to learn

Start with a question and whatever context you already have:

```text
Use $codex-research-orchestrator to investigate whether retrieval can
reduce factual errors in our support assistant. Start from the notes
in this project and help me identify the key question.
```

Codex reads relevant materials, preserves your original request, and creates minimal research records when needed. It asks only about gaps that affect the scientific question, deliverable, resources, or permissions. You can add constraints in ordinary language, such as “Use public sources only” or “Do not run experiments yet.”

The work stays centered on the question: what is uncertain, what evidence could change the judgment, and what follows from that evidence. Methods and candidate claims can change. Your confirmed requirements stay authoritative.

## Continue or check progress

For a visual workspace, ask Codex to open this project's collaboration workbench. With the complete bundle and Node.js 24+, it can show the recorded task flow, original messages, evidence, and source status, and expose explicit task and messaging controls. See the [workbench guide](workbench.md) for the demo and pause/resume behavior.

```text
Use $codex-research-orchestrator to continue this project's research.
```

Codex uses the current records, checks pauses and pending work, and continues the next authorized action. Existing research keeps its own entry points; it is not replaced with a new project.

For a short update:

```text
Use $codex-research-orchestrator to show the current conclusion,
the evidence behind it, and the next step.
```

The project records let another session resume without replaying the full conversation. Codex handles recordkeeping as work produces meaningful results.

## Add collaborators when useful

You can keep working with Codex alone. When a partner would help, name the peers and the job:

```text
Use $codex-research-orchestrator to help connect Claude Code to this
project so we can investigate separate explanations and compare them.
```

Peers can exchange questions, evidence, revisions, and results in both directions within the agreed scope. You choose their responsibilities; a provider name does not fix who leads, implements, or reviews. Independent analysis and review receive selected original materials and the relevant proposal, without prior evaluations that would bias the judgment.

Connection setup needs Node.js 24 or later and the full bundle's bridge runtime. It generates configuration with real absolute paths and can apply requested project settings for Codex, Claude Code, or Antigravity CLI/IDE. The host may still require trust approval or a reload. Each provider keeps its own supported authentication setup.

Codex checks the tools available in the current session before using them. See [connection details](mcp-setup.md) when you need them.

## If setup needs attention

Tell Codex what happened:

```text
Use $codex-research-orchestrator to check this project's setup and
fix the issue preventing me from starting.
```

The bundled diagnosis is read-only and reports the next action. If you want to run it yourself from the project directory:

```sh
python3 .agents/skills/codex-research-orchestrator/scripts/research_setup.py doctor --project .
```

Missing Node.js does not block research without the optional bridge. If configuration was applied but tools are absent, follow the host's trust or reload steps and check again.

You can ask Codex to initialize records, connect peers, or open the workbench without remembering command syntax. For manual use, the installed helper exposes `install`, `init`, `connect`, `doctor`, and `workbench`; add `--help` for the relevant options. The workbench is a foreground browser server and does not use the setup commands' `--json` output mode.
