"""Download a revision of the official framework and invoke its project installer."""
import json
import os
import re
import shlex
import shutil
import stat
import subprocess
import sys
import tempfile
import zipfile
from http.client import HTTPException
from pathlib import Path, PurePosixPath
from urllib.request import Request, urlopen

REPOSITORY = "Aoudsung/codex-research-orchestrator"
NAME = "codex-research-orchestrator"
MAX_DOWNLOAD = 64 * 1024 * 1024
MAX_EXPANDED = 128 * 1024 * 1024


def fetch_bundle(directory, revision):
    ref = revision or "refs/heads/main"
    archive = directory / "upstream.zip"
    request = Request(f"https://codeload.github.com/{REPOSITORY}/zip/{ref}",
                      headers={"User-Agent": NAME + "-updater"})
    try:
        with urlopen(request, timeout=30) as response, archive.open("wb") as output:
            while chunk := response.read(256 * 1024):
                if output.tell() + len(chunk) > MAX_DOWNLOAD:
                    raise ValueError("GitHub archive exceeds the download limit")
                output.write(chunk)
    except (OSError, HTTPException) as error:
        raise ValueError(f"Cannot download {REPOSITORY} at {ref}: {error}. "
                         "Retry or use --source with an extracted framework bundle.") from error

    source = directory / "bundle"
    try:
        with zipfile.ZipFile(archive) as bundle:
            commit = bundle.comment.decode("ascii")
            if not re.fullmatch(r"[0-9a-f]{40}", commit) or (revision and commit != revision):
                raise ValueError("GitHub archive did not identify the requested commit")
            prefix = None
            expanded = 0
            for entry in bundle.infolist():
                path = PurePosixPath(entry.filename)
                parts = path.parts
                if (not parts or path.is_absolute() or ".." in parts or "\\" in entry.filename
                        or ":" in entry.filename or stat.S_ISLNK(entry.external_attr >> 16)):
                    raise ValueError("Unexpected path or link in GitHub archive")
                prefix = prefix or parts[0]
                if parts[0] != prefix:
                    raise ValueError("GitHub archive has multiple top-level directories")
                if entry.is_dir() or len(parts) < 2 or parts[1] not in {"setup.py", "skills", "runtimes"}:
                    continue
                expanded += entry.file_size
                if expanded > MAX_EXPANDED:
                    raise ValueError("Framework contents exceed the extraction limit")
                target = source.joinpath(*parts[1:])
                target.parent.mkdir(parents=True, exist_ok=True)
                with bundle.open(entry) as incoming, target.open("xb") as output:
                    shutil.copyfileobj(incoming, output)
                if entry.external_attr >> 16 & 0o111:
                    target.chmod(0o755)
    except zipfile.BadZipFile as error:
        raise ValueError("Incomplete GitHub ZIP. Retry or supply an extracted bundle with --source.") from error
    return source, commit


def update_project(args, project, receipt):
    if not isinstance(receipt, dict) or receipt.get("name") != NAME or not isinstance(receipt.get("components"), dict):
        raise ValueError("No recognized project installation. Run setup.py install --project <workspace> from the framework bundle.")
    revision = args.revision.lower() if args.revision else None
    if revision and not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("--revision requires the full 40-character GitHub commit SHA")
    with tempfile.TemporaryDirectory(prefix="orchestrator-update-") as tmp:
        if args.source:
            source, commit = Path(args.source).expanduser().resolve(), None
        else:
            source, commit = fetch_bundle(Path(tmp), revision)
        helper = source / "skills" / NAME / "scripts"
        if not (source / "setup.py").is_file() or not (helper / "github_update.py").is_file():
            raise ValueError("Choose an extracted framework bundle with project update support (1.6.0 or later).")
        command = [sys.executable, "-B", str(source / "setup.py"), "install", "--project", str(project),
                   "--upgrade", "--keep-components", "--json"]
        if commit:
            command.extend(["--source-commit", commit])
        if args.check:
            command.append("--dry-run")
        result = subprocess.run(command, stdout=subprocess.PIPE, text=True, encoding="utf-8",
                                env={**os.environ, "PYTHONIOENCODING": "utf-8"})
        try:
            report = json.loads(result.stdout)
        except ValueError as error:
            raise ValueError(f"Framework installer exited with code {result.returncode} without a valid report") from error
        if result.returncode:
            raise ValueError(report.get("error", "Framework installer could not complete the update"))
        changes = report["planned_changes"]
        status = "up-to-date" if not changes else ("update-available" if args.check else "updated")
        report.update(command="update", status=status, installed_version=report.get("previous_version", receipt.get("version")),
                      target_version=report["version"], source_commit=commit)
        if args.check and changes:
            if commit:
                args_line = ["--revision", commit]
            else:
                args_line = ["--source", str(source)]
            launcher = project / ".research-orchestrator/update.py"
            if launcher.is_file() and report.get("launcher_status") != "customized":
                report["next_action"] = shlex.join([sys.executable, str(launcher), *args_line])
            else:
                # Legacy projects need their first update through the downloaded checkout.
                report["next_action"] = shlex.join([sys.executable, str(Path(sys.argv[0]).resolve()), "update",
                                                     "--project", str(project), *args_line])
        return report
