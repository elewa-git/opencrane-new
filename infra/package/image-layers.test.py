import hashlib
import json
import os
import shlex
import subprocess
import tarfile
import unittest
from pathlib import Path, PurePosixPath


REMOVED_PATHS = (
    "app/node_modules/@opencrane/computer",
    "app/node_modules/@opencrane/demo-mcp",
    "app/node_modules/@opencrane/logging-fixture",
    "app/tests/events",
    "app/tests/fixtures",
    "app/node_modules/secure-json-parse/benchmarks",
    "app/node_modules/pino/test",
    "app/libs/tools/discovery/node_modules/fast-uri/test",
    "app/libs/tools/discovery/node_modules/json-schema-traverse/spec",
    "usr/local/lib/node_modules/npm",
    "usr/local/bin/npm",
    "usr/local/bin/npx",
)
NATIVE_BINARY = (
    "opt/native/node_modules/@openai/codex-linux-x64/vendor/"
    "x86_64-unknown-linux-musl/bin/codex"
)
NATIVE_LAUNCHER = "opt/native/node_modules/@openai/codex/bin/codex.js"
NATIVE_HELPERS = (
    "private-codex.ts", "codex-config.ts", "codex-connection.ts", "http.ts",
    "assistant-brief.ts",
)
NATIVE_PROMPTS = (
    "soul.md", "persona.md", "agent-personal.md", "agent-shared.md", "agent-routine.md",
    "environment-tools.md", "environment-private.md", "LICENSE-Codex", "NOTICE-Codex",
)


def read_checked_blob(archive, digest):
    contents = archive.extractfile("blobs/" + digest.replace(":", "/")).read()
    actual = "sha256:" + hashlib.sha256(contents).hexdigest()
    if actual != digest:
        raise ValueError("Saved image identity differs from its contents")
    return json.loads(contents)


class SourceReviewTests(unittest.TestCase):
    def test_runtime_cleanup_follows_nested_validator_packages(self):
        """Keep the removal paths in step with npm when a validator changes workspace."""
        lock = json.loads(Path("package-lock.json").read_text())
        dockerfile = Path("infra/package/Dockerfile").read_text()
        cleanup = dockerfile.split("RUN rm -rf /app/apps/computer", 1)[1]
        command = cleanup.replace("\\\n", " ").splitlines()[0]
        removed = set(shlex.split(command))
        fixtures = {"fast-uri": "test", "json-schema-traverse": "spec"}
        for location, package in lock["packages"].items():
            if not location.startswith("libs/") or package.get("dev"):
                continue
            path = PurePosixPath(location)
            if path.parent.name != "node_modules" or path.name not in fixtures:
                continue
            expected = PurePosixPath("app") / path / fixtures[path.name]
            with self.subTest(package=location):
                self.assertIn("/" + str(expected), removed)
                self.assertIn(str(expected), REMOVED_PATHS)

    def check_development_context(self, contents):
        rules = []
        for line in contents.splitlines():
            rule = line.strip()
            if rule.lstrip("!").startswith("infra/dev-stack"):
                rules.append(rule)
        # Require named exceptions so this check does not need to copy Docker's glob rules.
        self.assertEqual(rules[:3], [
            "infra/dev-stack", "!infra/dev-stack", "infra/dev-stack/*",
        ])
        checker = ImageLayerTests("test_development_files_stay_within_the_narrow_allowlist")
        checker.paths = {"app/infra/package/web-page.mjs"}
        for rule in rules[3:]:
            self.assertTrue(rule.startswith("!infra/dev-stack/"), rule)
            checker.paths.add("app/" + rule.removeprefix("!"))
        checker.test_development_files_stay_within_the_narrow_allowlist()

    def test_registry_tests_and_npm_links_are_refused_in_runtime_layers(self):
        checker = ImageLayerTests("test_registry_test_packages_are_not_installed")
        checker.paths = {"app/node_modules/@opencrane/test-events-example"}
        with self.assertRaisesRegex(AssertionError, "test-events-example"):
            checker.test_registry_test_packages_are_not_installed()
        checker.paths = {"app/tests/events/example/test/record.test.ts"}
        with self.assertRaisesRegex(AssertionError, "app/tests/events"):
            checker.test_removed_files_are_absent_from_every_shipped_layer()

    def test_docker_context_development_files_use_the_image_allowlist(self):
        self.check_development_context(Path(".dockerignore").read_text())

    def test_new_development_context_file_requires_review(self):
        contents = Path(".dockerignore").read_text()
        contents += "\n!infra/dev-stack/unreviewed-helper.ts\n"
        with self.assertRaisesRegex(AssertionError, "unreviewed-helper.ts"):
            self.check_development_context(contents)

    def test_broad_development_context_exception_is_refused(self):
        contents = Path(".dockerignore").read_text()
        contents += "\n!infra/dev-stack/*.ts\n"
        with self.assertRaises(AssertionError):
            self.check_development_context(contents)

    def test_missing_development_context_exclusion_is_refused(self):
        contents = Path(".dockerignore").read_text()
        contents = contents.replace("infra/dev-stack/*\n", "")
        with self.assertRaises(AssertionError):
            self.check_development_context(contents)

    def test_instruction_files_have_reviewed_hashes(self):
        review = json.loads(Path("infra/package/native-runtime-inventory.json").read_text())
        required = ["app/apps/computer/src/codex/assistant-brief.ts"]
        for name in NATIVE_PROMPTS:
            required.append("app/apps/computer/src/prompts/" + name)
        for path in required:
            with self.subTest(source=path):
                self.assertIn(path, review["files"])

    def test_native_review_input_hashes_match_repository_source(self):
        review = json.loads(Path("infra/package/native-runtime-inventory.json").read_text())
        inputs = (
            (review["sourceLock"], "sourceLockSha256"),
            (review["nativeLicenceReview"], "nativeLicenceReviewSha256"),
            ("apps/computer/licences.json", "computerInventorySha256"),
        )
        for path, hash_field in inputs:
            with self.subTest(source=path):
                actual = hashlib.sha256(Path(path).read_bytes()).hexdigest()
                self.assertEqual(actual, review[hash_field])

    def test_provider_memory_and_warm_up_runtime_paths_are_permitted(self):
        checker = ImageLayerTests("test_development_files_stay_within_the_narrow_allowlist")
        checker.paths = {
            "app/infra/package/web-page.mjs", "app/infra/package/provider-secrets.mjs",
            "app/infra/package/model-settings.ts", "app/infra/package/model-settings.types.ts",
            "app/infra/dev-stack/journey-guard.ts",
            "app/infra/package/pilot-memory-history.ts",
            "app/infra/package/pilot-memory-evidence.ts",
            "app/infra/package/memory-restore-check.ts",
            "app/infra/package/scheduled-backup-checkpoints.ts",
            "app/infra/dev-stack/terminal-masking-example.ts",
        }
        checker.test_development_files_stay_within_the_narrow_allowlist()

    def test_reviewed_helper_hashes_match_repository_source(self):
        review = json.loads(Path("infra/package/native-runtime-inventory.json").read_text())
        for path, expected in review["files"].items():
            if path.startswith("app/"):
                with self.subTest(source=path):
                    actual = hashlib.sha256(Path(path[4:]).read_bytes()).hexdigest()
                    self.assertEqual(actual, expected)


class ImageLayerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Read every saved layer, including files hidden by later deletions.
        archive_path = os.environ["PACKAGE_IMAGE_ARCHIVE"]
        cls.paths = set()
        cls.sources = {}
        cls.executables = set()
        cls.symlinks = {}
        cls.native_hashes = {}
        cls.native_review = json.loads(
            Path("infra/package/native-runtime-inventory.json").read_text()
        )
        cls.nonempty_layers = 0
        result = subprocess.run(["docker", "image", "inspect", os.environ["PACKAGE_IMAGE_NAME"]],
                                capture_output=True, text=True, check=True)
        cls.inspection = json.loads(result.stdout)[0]
        with tarfile.open(archive_path) as archive:
            manifest = json.load(archive.extractfile("manifest.json"))
            if len(manifest) != 1:
                raise ValueError("Save exactly one package image")
            image = manifest[0]
            configuration_bytes = archive.extractfile(image["Config"]).read()
            cls.configuration = json.loads(configuration_bytes)
            cls.configuration_digest = "sha256:" + hashlib.sha256(configuration_bytes).hexdigest()
            cls.archive_index = json.load(archive.extractfile("index.json"))
            cls.archive_config_path = image["Config"]
            first_image = read_checked_blob(archive, cls.archive_index["manifests"][0]["digest"])
            descriptors = first_image.get("manifests", cls.archive_index["manifests"])
            for descriptor in descriptors:
                saved_manifest = read_checked_blob(archive, descriptor["digest"])
                if saved_manifest["config"]["digest"] == cls.configuration_digest:
                    break
            else:
                raise ValueError("Saved image does not name the tested configuration")
            cls.layers = image["Layers"]
            for layer_path in cls.layers:
                has_files = False
                with archive.extractfile(layer_path) as layer_file:
                    with tarfile.open(fileobj=layer_file, mode="r|*") as layer:
                        for member in layer:
                            has_files = True
                            path = str(PurePosixPath(member.name)).lstrip("/")
                            cls.paths.add(path)
                            if member.issym():
                                cls.symlinks[path] = member.linkname
                            if member.isfile() and path.startswith("app/"):
                                if path.endswith((".ts", ".mjs")) and "/node_modules/" not in path:
                                    contents = layer.extractfile(member).read()
                                    cls.sources[path[4:]] = contents.decode()
                                    if path in cls.native_review["files"]:
                                        cls.native_hashes[path] = hashlib.sha256(contents).hexdigest()
                            if member.isfile() and path in cls.native_review["files"]:
                                if path not in cls.native_hashes:
                                    source = layer.extractfile(member)
                                    checksum = hashlib.sha256()
                                    while True:
                                        chunk = source.read(1024 * 1024)
                                        if not chunk:
                                            break
                                        checksum.update(chunk)
                                    cls.native_hashes[path] = checksum.hexdigest()
                            if member.isfile() and member.mode & 0o111:
                                cls.executables.add(path)
                if has_files:
                    cls.nonempty_layers += 1

    def test_archive_identifies_the_exercised_image(self):
        inspection = self.inspection
        manifests = self.archive_index["manifests"]
        self.assertEqual(len(manifests), 1)
        self.assertEqual(manifests[0]["digest"], inspection["Id"])
        self.assertEqual(self.archive_config_path,
                         "blobs/sha256/" + self.configuration_digest.removeprefix("sha256:"))
        self.assertEqual(self.configuration["config"], inspection["Config"])
        self.assertEqual(self.configuration["rootfs"]["diff_ids"], inspection["RootFS"]["Layers"])

    def check_imports(self, sources):
        result = subprocess.run(
            ["node", "infra/package/bootstrap-imports.mjs"],
            input=json.dumps(sources), capture_output=True, text=True, timeout=90)
        return result

    def test_bootstrap_model_and_backup_runtime_imports_match_source_recursively(self):
        result = self.check_imports(self.sources)
        self.assertEqual(result.returncode, 0, "Packaged bootstrap, model or backup imports failed")

    def test_missing_transitive_import_refuses_even_with_bootstrap_present(self):
        required = ("infra/dev-stack/config.ts", "infra/dev-stack/identity.ts",
                    "infra/dev-stack/private-directories.ts", "libs/event-store/nats/identity/src/certificates.ts",
                    "apps/ops/src/provisioning/openssl.ts")
        for module in required:
            with self.subTest(module=module):
                sources = dict(self.sources)
                sources.pop(module, None)
                self.assertIn("infra/package/bootstrap.ts", sources)
                result = self.check_imports(sources)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(result.stderr, "FAIL packaged runtime imports\n")

    def test_provider_gateway_has_system_https_trust(self):
        self.assertIn("etc/ssl/certs/ca-certificates.crt", self.paths)
        result = subprocess.run([
            "docker", "run", "--rm", "--network", "none", "--entrypoint", "openssl",
            os.environ["PACKAGE_IMAGE_NAME"], "crl2pkcs7", "-nocrl", "-certfile",
            "/etc/ssl/certs/ca-certificates.crt", "-outform", "DER",
        ], capture_output=True, check=False)
        self.assertEqual(result.returncode, 0)
        self.assertGreater(len(result.stdout), 1000)

    def test_missing_model_import_refuses_even_with_entry_point_present(self):
        required = ("infra/dev-stack/connection-custody-bridge.ts",
                    "infra/dev-stack/model-stub.ts", "infra/dev-stack/stage-b-model.ts",
                    "infra/dev-stack/chat-links-model.ts", "infra/dev-stack/file-sharing-model.ts",
                    "infra/dev-stack/exec-tool-call.ts", "infra/dev-stack/terminal-masking-example.ts",
                    "infra/dev-stack/private-services.ts", "infra/dev-stack/private-gateway.ts",
                    "infra/dev-stack/private-approval.ts",
                    "apps/admin-api/src/main.ts", "apps/approver/src/main.ts",
                    "apps/approver/src/personal-main.ts",
                    "apps/agent-gateway/src/main.ts", "apps/agent-gateway/src/relay-listener.ts",
                    "apps/budget/src/main.ts", "apps/server/src/models-main.ts")
        for module in required:
            with self.subTest(module=module):
                sources = dict(self.sources)
                sources.pop(module, None)
                self.assertIn("infra/dev-stack/secondary-models.ts", sources)
                result = self.check_imports(sources)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(result.stderr, "FAIL packaged runtime imports\n")

    def test_missing_backup_import_refuses_even_with_entry_point_present(self):
        required = ("infra/package/scheduled-backup.ts",
                    "infra/package/scheduled-backup-source.ts",
                    "infra/package/pilot-writers.ts", "infra/package/writer-shutdown.ts",
                    "infra/package/scheduled-backup-checkpoints.ts", "infra/package/event-backup.ts",
                    "infra/package/pilot-file-inventory.ts",
                    "infra/package/object-credentials.mjs", "infra/package/backup-bytes.ts")
        for module in required:
            with self.subTest(module=module):
                sources = dict(self.sources)
                sources.pop(module, None)
                self.assertIn("infra/package/scheduled-backup-run.ts", sources)
                result = self.check_imports(sources)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(result.stderr, "FAIL packaged runtime imports\n")

    def test_missing_restore_import_refuses_even_with_entry_point_present(self):
        required = ("pilot-restore.ts", "pilot-backup-contract.ts", "pilot-member-keys.ts",
                    "pilot-projections.ts",
                    "pilot-file-inventory.ts",
                    "pilot-restore-database.ts", "pilot-restore-target.ts", "pilot-storage.ts",
                    "pilot-restore-kube.ts", "package-database.ts", "event-restore.ts")
        for name in required:
            with self.subTest(module=name):
                sources = dict(self.sources)
                sources.pop("infra/package/" + name, None)
                self.assertIn("infra/package/pilot-restore-run.ts", sources)
                result = self.check_imports(sources)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(result.stderr, "FAIL packaged runtime imports\n")

    def test_development_files_stay_within_the_narrow_allowlist(self):
        # Keep the Memory helper because the packaged model stub loads it for Recall and Remember.
        allowed = {"config.ts", "identity.ts", "owner-bootstrap.ts", "private-directories.ts",
                   "connection-custody-bridge.ts", "model-stub.ts", "stage-b-model.ts",
                   "chat-links-model.ts", "file-sharing-model.ts", "exec-tool-call.ts",
                   "memory-tool-model.ts",
                   "terminal-masking-example.ts",
                   "secondary-models.ts", "private-services.ts", "private-gateway.ts", "private-approval.ts",
                   "journey-guard.ts", "zitadel.json"}
        package_files = {"bootstrap.ts", "web.mjs", "web-page.mjs", "worker.mjs", "kubeconfig.mjs",
                         "scanner.mjs", "object-credentials.mjs", "object-lease-ready.mjs",
                         "model-settings.ts", "model-settings.types.ts", "provider-secrets.mjs",
                         "scheduled-backup-run.ts", "scheduled-backup.ts",
                         "scheduled-backup-source.ts", "scheduled-backup-checkpoints.ts",
                         "pilot-writers.ts", "writer-shutdown.ts",
                         "event-backup.ts", "backup-bytes.ts",
                         "event-restore.ts", "package-database.ts", "pilot-projections.ts",
                         "pilot-backup-contract.ts", "pilot-member-keys.ts", "pilot-file-inventory.ts",
                         "pilot-storage.ts", "pilot-memory-history.ts",
                         "pilot-memory-evidence.ts", "memory-restore-check.ts",
                         "pilot-restore.ts",
                         "pilot-restore-database.ts", "pilot-restore-kube.ts",
                         "pilot-restore-target.ts", "pilot-restore-run.ts"}
        self.assertIn("app/infra/package/web-page.mjs", self.paths)
        for path in self.paths:
            if path.startswith("app/infra/package/"):
                self.assertIn(path.removeprefix("app/infra/package/"), package_files)
            if path.startswith("app/infra/dev-stack/"):
                self.assertIn(path.removeprefix("app/infra/dev-stack/"), allowed)
            self.assertFalse(path.startswith(("app/.keys/", "app/.tools/", "app/.git/")))

    def test_provider_startup_is_present_with_exact_source_bytes(self):
        required = ("infra/package/provider-secrets.mjs", "infra/package/model-settings.ts",
                    "infra/package/model-settings.types.ts", "infra/dev-stack/journey-guard.ts")
        for path in required:
            with self.subTest(module=path):
                self.assertIn("app/" + path, self.paths)
                self.assertEqual(self.sources[path], Path(path).read_text())

    def test_scanner_imports_and_storage_readiness_entry_point_are_packaged(self):
        required = ("app/infra/clamav/database.mjs", "app/infra/package/object-lease-ready.mjs")
        for path in required:
            with self.subTest(path=path):
                self.assertTrue(path in self.paths, f"Missing packaged runtime helper: {path}")
        command = ["docker", "run", "--rm", "--network", "none", "--read-only",
                   self.inspection["Id"], "node", "--input-type=module", "-e",
                   "await import('./infra/clamav/packaged.mjs')"]
        result = subprocess.run(command, capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, "Packaged scanner imports are incomplete")

    def test_storage_clients_can_load_without_a_mounted_lease(self):
        required = ("app/infra/package/pilot-storage.ts", "app/infra/package/object-credentials.mjs",
                    "app/libs/files/storage/src/storage.ts")
        for path in required:
            with self.subTest(path=path):
                self.assertIn(path, self.paths)
        source = """
            import assert from 'node:assert/strict';
            import { storageClient } from '@opencrane/files-storage';
            import { objectLeaseReady } from './infra/package/object-lease-ready.mjs';
            import { pilotStorage } from './infra/package/pilot-storage.ts';

            assert.equal(typeof storageClient, 'function');
            assert.equal(typeof pilotStorage, 'function');
            assert.equal(await objectLeaseReady('/missing-test-lease.json'), false);
        """
        command = ["docker", "run", "--rm", "--network", "none", "--read-only",
                   self.inspection["Id"], "node", "--experimental-strip-types",
                   "--input-type=module", "-e", source]
        result = subprocess.run(command, capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, "Packaged storage client imports are incomplete")

    def test_document_worker_inspects_files_in_the_packaged_server(self):
        source = """
            import assert from 'node:assert/strict';
            import { inspectFile } from './apps/server/src/files/inspection/inspect-file.ts';

            const bytes = Buffer.from('Meeting at ten.');
            assert.equal(await inspectFile('notes.txt', bytes), 'text/plain');
            await assert.rejects(inspectFile('notes.pdf', bytes), { reason: 'content_mismatch' });
        """
        command = ["docker", "run", "--rm", "--network", "none", "--read-only",
                   self.inspection["Id"], "node", "--experimental-strip-types",
                   "--input-type=module", "-e", source]
        result = subprocess.run(command, capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, "Packaged document inspection failed")

    def test_worker_scanner_import_is_packaged(self):
        command = ["docker", "run", "--rm", "--network", "none", "--read-only",
                   self.inspection["Id"], "node", "--experimental-strip-types",
                   "--input-type=module", "-e", "await import('./infra/clamav/image-worker.mjs')"]
        result = subprocess.run(command, capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, "Packaged projection worker imports are incomplete")

    def bootstrap_result(self, environment=()):
        image = self.inspection["Id"]
        fixture = Path("infra/package/bootstrap-runtime-fixture.mjs").resolve()
        arguments = ["docker", "run", "--rm", "--network", "none", "--read-only",
                     "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
                     "--tmpfs", "/tmp:uid=1000,gid=1000,mode=1777",
                     "--mount", f"type=bind,src={fixture},"
                     "dst=/app/infra/package/bootstrap-runtime-fixture.mjs,readonly",
                     "--env", "NODE_OPTIONS=--import=/app/infra/package/bootstrap-runtime-fixture.mjs"]
        for setting in environment:
            arguments.extend(["--env", setting])
        arguments.extend([image, "node", "--experimental-strip-types", "infra/package/bootstrap.ts"])
        result = subprocess.run(arguments, capture_output=True, text=True, timeout=30)
        # Withhold dependency errors and fixture values, even when Node cannot load an import.
        self.assertEqual(result.returncode, 0, "Synthetic packaged bootstrap failed")
        return result

    def test_real_bootstrap_entry_point_with_synthetic_services(self):
        result = self.bootstrap_result()
        self.assertIn("PASS package databases, event stream, OpenFGA and separate owner",
                      result.stdout)
        self.assertIn("PASS synthetic bootstrap completed through owner setup", result.stdout)

    def test_real_token_bootstrap_entry_point_with_synthetic_services(self):
        result = self.bootstrap_result(("DEV_OWNER_BOOTSTRAP=0",))
        self.assertIn("PASS package databases, event stream, OpenFGA and owner claim readiness",
                      result.stdout)
        self.assertIn("PASS synthetic token bootstrap completed without owner setup", result.stdout)
        self.assertNotIn("PASS package databases, event stream, OpenFGA and separate owner",
                         result.stdout)

    def test_removed_files_are_absent_from_every_shipped_layer(self):
        for removed in REMOVED_PATHS:
            with self.subTest(path=removed):
                matches = []
                for path in self.paths:
                    if path == removed or path.startswith(removed + "/"):
                        matches.append(path)
                self.assertEqual(len(matches), 0, f"Shipped files remain under {removed}")

    def test_registry_test_packages_are_not_installed(self):
        for path in self.paths:
            self.assertFalse(path.startswith("app/node_modules/@opencrane/test-events-"), path)

    def test_cleaned_filesystem_has_one_nonempty_layer(self):
        # Allow the empty layer that Docker may add when restoring WORKDIR.
        self.assertEqual(self.nonempty_layers, 1)
        self.assertEqual(len(self.configuration["rootfs"]["diff_ids"]), len(self.layers))

    def test_runtime_configuration_is_preserved(self):
        configuration = self.configuration["config"]
        self.assertEqual(configuration["User"], "node")
        self.assertEqual(configuration["WorkingDir"], "/app")
        self.assertEqual(configuration["Entrypoint"], ["docker-entrypoint.sh"])
        self.assertEqual(configuration["Cmd"],
                         ["node", "--experimental-strip-types", "apps/server/src/main.ts"])
        self.assertIn("NODE_VERSION=22.23.1", configuration["Env"])
        self.assertIn("YARN_VERSION=1.22.22", configuration["Env"])
        self.assertIn("PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
                      configuration["Env"])
        revision = os.environ["PACKAGE_IMAGE_REVISION"]
        self.assertEqual(configuration["Labels"]["org.opencontainers.image.revision"], revision)

    def test_runtime_files_and_executable_permissions_are_preserved(self):
        for path in ("usr/local/bin/node", "usr/local/bin/docker-entrypoint.sh",
                     "usr/local/bin/kubectl", "usr/local/bin/agentgateway"):
            with self.subTest(path=path):
                self.assertIn(path, self.executables)
        for path in ("etc/passwd", "etc/group", "var/lib/dpkg/status", "usr/local/LICENSE",
                     "app/apps/server/src/main.ts", "app/infra/package/bootstrap.ts",
                     "app/infra/dev-stack/owner-bootstrap.ts"):
            with self.subTest(path=path):
                self.assertIn(path, self.paths)

    def test_native_codex_and_only_its_imported_helpers_ship(self):
        self.assertEqual(self.native_hashes, self.native_review["files"])
        lock = Path(self.native_review["sourceLock"]).read_bytes()
        self.assertEqual(hashlib.sha256(lock).hexdigest(), self.native_review["sourceLockSha256"])
        licence_review = Path(self.native_review["nativeLicenceReview"]).read_bytes()
        self.assertEqual(
            hashlib.sha256(licence_review).hexdigest(),
            self.native_review["nativeLicenceReviewSha256"],
        )
        computer_inventory = Path("apps/computer/licences.json").read_bytes()
        self.assertEqual(
            hashlib.sha256(computer_inventory).hexdigest(),
            self.native_review["computerInventorySha256"],
        )
        osi_ids = set(json.loads(Path("infra/package/osi-licences.json").read_text()))
        self.assertIn(self.native_review["nativeLicence"], osi_ids)
        self.assertIn(self.native_review["helperLicence"], osi_ids)
        self.assertEqual(
            self.native_hashes[NATIVE_BINARY],
            "1748767b230ebfc3d4ab7e4e254920d0c0ad9691fd8c11f190e7d44511a4a92e",
        )
        self.assertEqual(
            self.native_hashes[NATIVE_LAUNCHER],
            "61b0194f3bb6534439c8d26a3ed57d0805f84b884588b761795323eeb92fcf70",
        )
        self.assertEqual(
            self.symlinks["usr/local/bin/codex"],
            "/opt/native/node_modules/@openai/codex/bin/codex.js",
        )
        computer_paths = {path for path in self.paths if path.startswith("app/apps/computer/")}
        expected = {"app/apps/computer/src", "app/apps/computer/src/codex"}
        for name in NATIVE_HELPERS:
            expected.add("app/apps/computer/src/codex/" + name)
        expected.add("app/apps/computer/src/prompts")
        for name in NATIVE_PROMPTS:
            expected.add("app/apps/computer/src/prompts/" + name)
        self.assertEqual(computer_paths, expected)
        for name in NATIVE_HELPERS:
            path = "app/apps/computer/src/codex/" + name
            source = Path("apps/computer/src/codex", name).read_text()
            self.assertEqual(self.sources[path[4:]], source)
        private_files = (
            path for path in self.paths
            if path.startswith("app/") and "/node_modules/" not in path
        )
        self.assertFalse(any("/test/" in path or "/fixtures/" in path for path in private_files))

    def test_native_launcher_and_helpers_load_without_network(self):
        image = self.inspection["Id"]
        script = """
            function loadAssistantBrief([, config]) {
                const sessions = [
                    {},
                    {sharingClass: 'shared_only', executionMode: 'restricted'},
                    {senderAttemptId: 'routine', executionMode: 'restricted'},
                    {executionMode: 'restricted'},
                ];
                for (const facts of sessions) {
                    config.computerSessionInstructions(facts);
                }
                return import('/app/apps/computer/src/codex/assistant-brief.ts');
            }
            function renderAssistantBrief(brief) {
                brief.renderSoul('Approved identity');
                process.stdout.write('ready');
            }
            const helpers = Promise.all([
                import('/app/apps/computer/src/codex/private-codex.ts'),
                import('/app/apps/computer/src/codex/codex-config.ts'),
                import('/app/apps/computer/src/codex/codex-connection.ts'),
                import('/app/apps/computer/src/codex/http.ts'),
            ]);
            const assistantBrief = helpers.then(loadAssistantBrief);
            assistantBrief.then(renderAssistantBrief);
        """
        arguments = ["docker", "run", "--rm", "--network", "none", "--read-only",
                     "--entrypoint", "node", image, "--experimental-strip-types", "-e", script]
        result = subprocess.run(arguments, capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, "Native imports failed")
        self.assertEqual(result.stdout, "ready")
        version = subprocess.run(
            ["docker", "run", "--rm", "--network", "none", "--read-only",
             "--entrypoint", "/usr/local/bin/codex", image, "--version"],
            capture_output=True, text=True, timeout=30,
        )
        self.assertEqual(version.returncode, 0, "Native version check failed")
        self.assertEqual(version.stdout.strip(), "codex-cli 0.159.2")


if __name__ == "__main__":
    unittest.main()
