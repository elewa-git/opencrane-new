import importlib.util
import contextlib
import io
import gzip
import hashlib
import json
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path


source = Path(__file__).with_name("check-licences.py")
specification = importlib.util.spec_from_file_location("package_licences", source)
checker = importlib.util.module_from_spec(specification)
specification.loader.exec_module(checker)


def unreviewed_package_fixture():
    reviewed = checker.read_json(source.with_name("reviewed-images.json"))
    inventory = checker.read_json(source.with_name("licence-inventory.json"))
    # Keep historical candidate checks independent of later image promotion.
    reviewed.pop("packageImage", None)
    reviewed.pop("natsCluster", None)
    return reviewed, inventory


class LicenceTests(unittest.TestCase):
    def test_cc0_is_allowed_only_as_a_named_part_bundled_inside_minio(self):
        notice = ["github.com/dchest/siphash@v1.2.3", ["CC0-1.0"],
                  "Reviewed source notice SHA-256", "Static hashing code bundled in AGPL MinIO"]
        entry = ["go-module", "github.com/dchest/siphash", "v1.2.3", "CC0-1.0", "Source notice"]
        checker.check_bundled_notice(notice, {"AGPL-3.0-only"})
        checker.check_entry(entry, {"AGPL-3.0-only"}, set(), None, [notice])
        with self.assertRaises(ValueError):
            checker.check_entry(entry, {"AGPL-3.0-only"}, set())
        changed = list(entry)
        changed[2] = "v1.2.4"
        with self.assertRaises(ValueError):
            checker.check_entry(changed, {"AGPL-3.0-only"}, set(), None, [notice])

    def corepack_fixture(self):
        path = source.parents[2] / "docs/process/p5-4-images9/check-corepack.py"
        module_spec = importlib.util.spec_from_file_location("corepack", path)
        corepack = importlib.util.module_from_spec(module_spec)
        module_spec.loader.exec_module(corepack)
        review = checker.read_json(path.with_name("inventory.json"))
        with tarfile.open(path.with_name("corepack-source.tar.gz")) as archive:
            rows, contents = corepack.scan(archive, "deps/", "lib/node_modules/")
        return corepack, review, rows, contents

    def test_corepack_authentic_inventory_preserves_blocked_grants_and_promotion(self):
        corepack, review, rows, contents = self.corepack_fixture()
        self.assertEqual(corepack.check_review(review, contents), 21)
        corepack.check_files(rows, review, source_only=True)
        self.assertEqual(len(contents[corepack.BUNDLE]), 967004)
        regions = gzip.decompress(corepack.RECORD.with_name("regions.json.gz").read_bytes())
        self.assertEqual(len(json.loads(regions)), 175)
        reviewed, inventory = unreviewed_package_fixture()
        with self.assertRaisesRegex(ValueError, "exact source revision"):
            checker.check_package_review(reviewed, inventory)

    def test_corepack_refuses_missing_duplicate_substituted_or_approved_rows(self):
        corepack, original, _, contents = self.corepack_fixture()
        for field in ("files", "modules", "embeddedParts", "inlineGrants"):
            for index in range(len(original[field])):
                for case in ("missing", "duplicate", "substitute"):
                    with self.subTest(field=field, index=index, case=case):
                        review = json.loads(json.dumps(original))
                        rows = review[field]
                        if case == "missing":
                            rows.pop(index)
                        elif case == "duplicate":
                            rows.append(rows[index])
                        else:
                            rows[index][-1] = "substituted"
                        with self.assertRaises(ValueError):
                            corepack.check_review(review, contents)
        for field in ("status", "nodeCommit", "nodeFiles", "candidateSha256",
                      "bundleSha256", "regionsSha256", "ancestry", "corepackVersion"):
            review = dict(original)
            review[field] = "complete"
            with self.assertRaises(ValueError):
                corepack.check_review(review, contents)
        for index, row in enumerate(original["modules"]):
            for column in range(len(row)):
                review = json.loads(json.dumps(original))
                review["modules"][index][column] = "changed version, patch, hash or approval"
                with self.assertRaises(ValueError):
                    corepack.check_review(review, contents)
        for name in contents:
            for replacement in (None, b"substituted"):
                changed = dict(contents)
                if replacement is None:
                    del changed[name]
                else:
                    changed[name] = replacement
                with self.assertRaises((ValueError, KeyError)):
                    corepack.check_review(original, changed)
        changed = dict(contents)
        changed[corepack.BUNDLE] = contents[corepack.BUNDLE].split(b"/*! Bundled license")[0]
        with self.assertRaises(ValueError):
            corepack.check_review(original, changed)

    def test_corepack_files_wrappers_links_and_extra_layer_copies_refuse(self):
        corepack, review, rows, _ = self.corepack_fixture()
        installed = json.loads(json.dumps(review["files"]))
        corepack.check_files(installed, review)
        for index in range(len(installed)):
            for case in ("missing", "duplicate", "bytes or target", "type"):
                with self.subTest(index=index, case=case):
                    changed = json.loads(json.dumps(installed))
                    if case == "missing":
                        changed.pop(index)
                    elif case == "duplicate":
                        changed.append(changed[index])
                    elif case == "type":
                        changed[index][1] = "unsupported"
                    else:
                        changed[index][-1] = "changed"
                    with self.assertRaises(ValueError):
                        corepack.check_files(changed, review)
        with self.assertRaises(ValueError):
            corepack.check_files(rows + rows, review, source_only=True)

    def test_corepack_source_official_candidate_and_dependency_refusals_are_independent(self):
        corepack, review, rows, contents = self.corepack_fixture()
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            fixture = gzip.decompress(corepack.RECORD.with_name("corepack-source.tar.gz").read_bytes())
            source_rows = []
            source_contents = {}
            for name, kind, size, digest in rows:
                relative = name.removeprefix("lib/node_modules/")
                source_rows.append([relative, kind, size, digest])
                source_contents[relative] = contents[name]
            for stage in ("matching", "source", "source bytes", "official", "official bytes",
                          "candidate", "signature", "git"):
                with self.subTest(stage=stage):
                    first = (source_rows, source_contents)
                    second = (review["files"], contents)
                    if stage == "source":
                        first = (source_rows[:-1], source_contents)
                    elif stage == "source bytes":
                        first = (source_rows, dict.fromkeys(source_contents, b"changed"))
                    elif stage == "official":
                        second = (review["files"][:-1], contents)
                    elif stage == "official bytes":
                        second = (review["files"], dict.fromkeys(contents, b"changed"))
                    with contextlib.ExitStack() as stack:
                        upstream = stack.enter_context(patch.object(corepack.pcre, "check_upstream"))
                        git = stack.enter_context(patch.object(corepack.pcre, "run_checked",
                                                              return_value=fixture))
                        candidate = stack.enter_context(patch.object(corepack, "check_candidate"))
                        stack.enter_context(patch.object(corepack, "read_archive",
                                                         side_effect=[first, second]))
                        if stage == "signature":
                            upstream.side_effect = ValueError("private dependency output")
                        elif stage == "git":
                            git.return_value = b"malformed archive"
                        elif stage == "candidate":
                            candidate.side_effect = ValueError("private dependency output")
                        if stage == "matching":
                            corepack.check_evidence(directory, directory)
                            candidate.assert_called_once_with(directory, review)
                        else:
                            with self.assertRaises((ValueError, tarfile.TarError)):
                                corepack.check_evidence(directory, directory)

    def test_corepack_candidate_checks_every_layer_and_preserves_dependency_failure(self):
        corepack, review, _, contents = self.corepack_fixture()
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            for index, rows in enumerate((review["files"][:-1], review["files"][-1:])):
                with tarfile.open(directory / f"layer{index}.tar", "w") as archive:
                    for name, kind, size, digest in rows:
                        member = tarfile.TarInfo("usr/local/" + name)
                        if kind == "link":
                            member.type = tarfile.SYMTYPE
                            member.linkname = digest
                            archive.addfile(member)
                        else:
                            member.size = size
                            archive.addfile(member, io.BytesIO(contents[name]))
            layers = ["layer0.tar", "layer1.tar"]
            for case in ("matching", "extra layer", "missing layer", "outside location"):
                changed_layers = list(layers)
                if case == "extra layer":
                    changed_layers.append(layers[0])
                elif case == "missing layer":
                    changed_layers.pop()
                elif case == "outside location":
                    self.write_licence_tar(directory / "extra.tar", {"opt/corepack/file": b"extra"})
                    changed_layers.append("extra.tar")
                manifest = json.dumps([{"Layers": changed_layers}]).encode()
                entries = {"manifest.json": manifest}
                for name in changed_layers:
                    entries[name] = (directory / name).read_bytes()
                self.write_licence_tar(directory / "candidate.tar", entries)
                with patch.object(corepack.pcre, "check_candidate") as dependency:
                    if case == "matching":
                        corepack.check_candidate(directory, review)
                        dependency.assert_called_once()
                    else:
                        with self.assertRaises(ValueError):
                            corepack.check_candidate(directory, review)
            with patch.object(corepack.pcre, "check_candidate", side_effect=ValueError("refused")):
                with self.assertRaisesRegex(ValueError, "refused"):
                    corepack.check_candidate(directory, review)

    def test_corepack_unknown_and_changed_byte_regions_cannot_be_completed(self):
        corepack, _, _, contents = self.corepack_fixture()
        data = gzip.decompress(corepack.RECORD.with_name("regions.json.gz").read_bytes())
        original = json.loads(data)
        for index in range(len(original)):
            for case in ("missing", "duplicate", "hash", "gap", "overlap"):
                changed = json.loads(data)
                if case == "missing":
                    changed.pop(index)
                elif case == "duplicate":
                    changed.insert(index, changed[index])
                elif case == "hash":
                    changed[index][-1] = "0" * 64
                elif case == "gap":
                    changed[index][0] += 1
                else:
                    changed[index][0] -= 1
                with self.assertRaises(ValueError):
                    corepack.check_regions(changed, contents[corepack.BUNDLE])

    def test_corepack_hostile_archives_and_cli_withhold_private_values(self):
        corepack, _, _, _ = self.corepack_fixture()
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "private-fixture.tar"
            for name, kind, target in (("../corepack/escape", tarfile.REGTYPE, ""),
                                       ("/corepack/escape", tarfile.REGTYPE, ""),
                                       ("lib/node_modules/corepack/a", tarfile.SYMTYPE, "/private"),
                                       ("lib/node_modules/corepack/a", tarfile.LNKTYPE, "../private")):
                with tarfile.open(path, "w") as archive:
                    member = tarfile.TarInfo(name)
                    member.type = kind
                    member.linkname = target
                    archive.addfile(member)
                with self.assertRaises(ValueError):
                    corepack.read_archive(path, "")
            for failure in (ValueError("private output"), tarfile.ReadError(str(path)),
                            OSError(str(path))):
                output = io.StringIO()
                with patch.object(corepack, "check_evidence", side_effect=failure):
                    with contextlib.redirect_stderr(output):
                        self.assertEqual(corepack.main([str(path), str(path)]), 1)
                self.assertEqual(output.getvalue(), corepack.REFUSAL + "\n")
            result = subprocess.run([sys.executable, str(corepack.RECORD.with_name(
                "check-corepack.py")), str(path), str(path)], capture_output=True, text=True)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(result.stderr, corepack.REFUSAL + "\n")
            isolated = path.parent / "isolated/check-corepack.py"
            isolated.parent.mkdir()
            shutil.copyfile(corepack.RECORD.with_name("check-corepack.py"), isolated)
            result = subprocess.run([sys.executable, str(isolated), str(path), str(path)],
                                    capture_output=True, text=True)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(result.stderr, corepack.REFUSAL + "\n")

    def assert_corepack_refusal(self, result):
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "")
        self.assertEqual(result.stderr,
                         "FAIL Corepack inventory evidence is missing, changed or unsupported\n")

    def run_corepack_input_fixture(self, directory, stage):
        checker_path = source.parents[2] / "docs/process/p5-4-images9/check-corepack.py"
        script = """
import gzip
import hashlib
import importlib.util
import sys
from pathlib import Path
from unittest.mock import patch

checker_path = Path(sys.argv[1])
directory = Path(sys.argv[2])
stage = sys.argv[3]
specification = importlib.util.spec_from_file_location("corepack", checker_path)
corepack = importlib.util.module_from_spec(specification)
specification.loader.exec_module(corepack)

def check_candidate_fixture(candidate_directory, upstream_directory):
    corepack.check_candidate(candidate_directory, corepack.trusted_review())

if stage in ("regions", "regions decoder"):
    source_archive = checker_path.with_name("corepack-source.tar.gz").read_bytes()
    git_archive = gzip.decompress(source_archive)
    corepack.RECORD = directory / "inventory.json"
    if stage == "regions decoder":
        compressed = (directory / "regions.json.gz").read_bytes()
        corepack.REGIONS_SHA256 = hashlib.sha256(compressed).hexdigest()
    with patch.object(corepack.pcre, "check_upstream"):
        with patch.object(corepack.pcre, "run_checked", return_value=git_archive):
            sys.exit(corepack.main([str(directory), str(directory)]))
else:
    with patch.object(corepack.pcre, "check_candidate"):
        with patch.object(corepack, "check_evidence", check_candidate_fixture):
            sys.exit(corepack.main([str(directory), str(directory)]))
"""
        arguments = [sys.executable, "-c", script, str(checker_path), str(directory), stage]
        return subprocess.run(arguments, capture_output=True, text=True, check=False)

    def test_corepack_malformed_compression_withholds_paths_and_output(self):
        corepack, _, _, _ = self.corepack_fixture()
        original = corepack.RECORD.with_name("regions.json.gz").read_bytes()
        corrupt = bytearray(original)
        corrupt[10] = 0xff
        for compressed in (bytes(corrupt), original[:-8], b"unsupported compression"):
            with self.subTest(compressed=compressed[:11]):
                with tempfile.TemporaryDirectory() as temporary:
                    directory = Path(temporary)
                    shutil.copyfile(corepack.RECORD, directory / "inventory.json")
                    (directory / "regions.json.gz").write_bytes(compressed)
                    for stage in ("regions", "regions decoder"):
                        with self.subTest(stage=stage):
                            result = self.run_corepack_input_fixture(directory, stage)
                            self.assert_corepack_refusal(result)

    def test_corepack_checks_compressed_checksum_before_decompressing(self):
        corepack, review, _, contents = self.corepack_fixture()
        compressed = bytearray(corepack.RECORD.with_name("regions.json.gz").read_bytes())
        # Change only the gzip timestamp so decompression would still succeed.
        compressed[4] ^= 1
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            shutil.copyfile(corepack.RECORD, directory / "inventory.json")
            (directory / "regions.json.gz").write_bytes(compressed)
            with patch.object(corepack, "RECORD", directory / "inventory.json"):
                with patch.object(corepack.gzip, "decompress", wraps=gzip.decompress) as decoder:
                    with self.assertRaises(ValueError):
                        corepack.check_review(review, contents)
                    decoder.assert_not_called()

    def test_corepack_malformed_and_nested_json_withhold_paths_and_output(self):
        nested_json = b"[" * 200000 + b"0" + b"]" * 200000
        for manifest in (b"{", b"\xff", nested_json):
            with self.subTest(manifest=manifest[:11]):
                with tempfile.TemporaryDirectory() as temporary:
                    directory = Path(temporary)
                    entries = {"manifest.json": manifest}
                    self.write_licence_tar(directory / "candidate.tar", entries)
                    result = self.run_corepack_input_fixture(directory, "manifest")
                    self.assert_corepack_refusal(result)

    def test_corepack_symlink_loop_withholds_paths_and_output(self):
        checker_path = source.parents[2] / "docs/process/p5-4-images9/check-corepack.py"
        with tempfile.TemporaryDirectory() as temporary:
            loop = Path(temporary) / "private-loop"
            loop.symlink_to(loop.name)
            arguments = [sys.executable, str(checker_path), str(loop), str(loop)]
            result = subprocess.run(arguments, capture_output=True, text=True, check=False)
            self.assert_corepack_refusal(result)

    def test_corepack_dependency_json_failure_withholds_paths_and_output(self):
        checker_path = source.parents[2] / "docs/process/p5-4-images9/check-corepack.py"
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            isolated = directory / "p5-4-images9/check-corepack.py"
            isolated.parent.mkdir()
            shutil.copyfile(checker_path, isolated)
            dependency = directory / "p5-4-images6/check-pcre.py"
            dependency.parent.mkdir()
            dependency.write_text("import json\nfrom pathlib import Path\n"
                                  "json.loads(Path(__file__).with_name('nested.json').read_bytes())\n")
            nested_json = b"[" * 200000 + b"0" + b"]" * 200000
            dependency.with_name("nested.json").write_bytes(nested_json)
            arguments = [sys.executable, str(isolated), str(directory), str(directory)]
            result = subprocess.run(arguments, capture_output=True, text=True, check=False)
            self.assert_corepack_refusal(result)

    def wasm_fixture(self):
        path = source.parents[2] / "docs/process/p5-4-images8/check-wasm.py"
        module_spec = importlib.util.spec_from_file_location("wasm", path)
        wasm = importlib.util.module_from_spec(module_spec)
        module_spec.loader.exec_module(wasm)
        review = checker.read_json(path.with_name("wasm.json"))
        _, _, inputs = self.pcre_fixture()
        for name in wasm.SOURCES:
            inputs[name] = gzip.decompress(path.with_name(name + ".gz").read_bytes())
        return wasm, review, inputs

    def test_wasm_full_terms_resolve_only_its_reference_and_leave_promotion_blocked(self):
        wasm, review, inputs = self.wasm_fixture()
        self.assertEqual(wasm.check_review(review, inputs), "V8 Wasm C/C++ API")
        self.assertIn(b"Version 2.0, January 2004", inputs["wasm-LICENSE"])
        self.assertIn(b"END OF TERMS AND CONDITIONS", inputs["wasm-LICENSE"])
        self.assertIn(b"APPENDIX: How to apply", inputs["wasm-LICENSE"])
        node, historical, notice = self.node_review_fixture()
        self.assertEqual(node.check_review(historical, notice), 43)
        self.assertEqual(len(historical["blockedReferences"]), 10)
        valgrind, earlier, terms = self.valgrind_fixture()
        self.assertEqual(valgrind.check_review(earlier, terms), "V8 Valgrind client API")
        pcre, earlier, terms = self.pcre_fixture()
        self.assertEqual(pcre.check_review(earlier, terms), "V8 PCRE test suite")
        reviewed, inventory = unreviewed_package_fixture()
        with self.assertRaisesRegex(ValueError, "exact source revision"):
            checker.check_package_review(reviewed, inventory)

    def test_wasm_requires_exact_source_version_notice_and_build_inputs(self):
        wasm, original, inputs = self.wasm_fixture()
        for field in original:
            for replacement in (None, "wrong"):
                with self.subTest(field=field, replacement=replacement):
                    review = json.loads(json.dumps(original))
                    if replacement is None:
                        del review[field]
                    else:
                        review[field] = replacement
                    with self.assertRaises((ValueError, KeyError, TypeError)):
                        wasm.check_review(review, inputs)
        for name in wasm.INPUTS:
            for replacement in (None, b"changed", b"MIT: Permission is hereby granted"):
                with self.subTest(name=name, replacement=replacement):
                    changed = dict(inputs)
                    if replacement is None:
                        del changed[name]
                    else:
                        changed[name] = replacement
                    with self.assertRaises((ValueError, KeyError)):
                        wasm.check_review(original, changed)

    def test_wasm_refuses_missing_duplicate_substituted_grants_and_absence(self):
        wasm, original, inputs = self.wasm_fixture()
        for field in ("references", "declarations"):
            for case in ("missing", "duplicate", "name", "terms", "location", "reason"):
                with self.subTest(field=field, case=case):
                    review = json.loads(json.dumps(original))
                    rows = review[field]
                    if case == "missing":
                        rows.clear()
                    elif case == "duplicate":
                        rows.append(rows[0])
                    elif case == "name":
                        rows[0][0] = "another component or section"
                    elif case == "terms":
                        rows[0][1] = ["MIT"]
                    elif field == "references":
                        rows[0][1] = "V8 Valgrind client API"
                    elif case == "location":
                        rows[0][2] = "other/file.h"
                    else:
                        rows[0][3] = " "
                    with self.assertRaises(ValueError):
                        wasm.check_review(review, inputs)
        for method in ("filename absent", "source missing", "not compiled"):
            review = dict(original, method=method)
            with self.assertRaisesRegex(ValueError, "absence"):
                wasm.check_review(review, inputs)

    def test_wasm_reuses_verification_and_requires_git_release_source_equality(self):
        wasm, _, inputs = self.wasm_fixture()
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            entries = {}
            git_results = []
            for name, location in wasm.SOURCES.items():
                entries["node-v22.23.1/" + location] = inputs[name]
                git_results.append(inputs[name])
            archive = directory / "node-v22.23.1.tar.xz"
            for case in ("matching", "missing", "changed"):
                changed = dict(entries)
                first = next(iter(changed))
                if case == "missing":
                    del changed[first]
                elif case == "changed":
                    changed[first] += b"changed"
                self.write_licence_tar(archive, changed, "w:xz")
                with patch.object(wasm.pcre, "check_upstream", return_value=dict(inputs)) as verify:
                    with patch.object(wasm.pcre, "run_checked", side_effect=git_results) as git:
                        if case == "matching":
                            self.assertEqual(wasm.check_upstream(directory), inputs)
                        else:
                            with self.assertRaises(ValueError):
                                wasm.check_upstream(directory)
                        verify.assert_called_once_with(directory)
                        expected = []
                        for location in wasm.SOURCES.values():
                            expected.append(unittest.mock.call([
                                "git", "-C", str(directory / "upstream"), "show",
                                f"{wasm.pcre.COMMIT}:{location}"]))
                        self.assertEqual(git.call_args_list, expected)
            with patch.object(wasm.pcre, "check_upstream", side_effect=ValueError("refused")):
                with self.assertRaisesRegex(ValueError, "refused"):
                    wasm.check_upstream(directory)

    def test_wasm_inherited_signature_and_binary_comparison_wiring(self):
        wasm, review, inputs = self.wasm_fixture()
        pcre = wasm.pcre
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            tag = f"object {pcre.COMMIT}\ntype commit\ntag v22.23.1\n".encode()
            (directory / "node-tag").write_bytes(tag + b"-----BEGIN PGP SIGNATURE-----test")
            entries = {"node-v22.23.1/src/node_version.h": inputs["node-version.h"],
                       "node-v22.23.1/LICENSE": inputs["node-LICENSE"],
                       "node-v22.23.1/README.md": b"890C08DB8579162FEE0DF9DB8BEAB4DFCF555EF4"}
            self.write_licence_tar(directory / "node-v22.23.1.tar.xz", entries, "w:xz")
            binary = {"node-v22.23.1-linux-x64/bin/node": b"binary harness only",
                      "node-v22.23.1-linux-x64/LICENSE": inputs["node-LICENSE"]}
            self.write_licence_tar(directory / "node-v22.23.1-linux-x64.tar.xz", binary, "w:xz")

            def verified_command(arguments):
                if arguments[0] == "gpgv":
                    signatures.append(arguments)
                    if len(signatures) == rejected_signature:
                        raise ValueError("signature refused")
                    if "--output" in arguments:
                        sums = []
                        for name in ("node-v22.23.1.tar.xz", "node-v22.23.1-linux-x64.tar.xz"):
                            digest = review["files"][name]
                            if case == "checksum":
                                digest = "0" * 64
                            sums.append(f"{digest} {name}\n")
                        Path(arguments[arguments.index("--output") + 1]).write_text("".join(sums))
                    return b""
                return inputs[git_names.pop(0)]

            for case in ("release signature", "tag signature", "tag", "version", "commit",
                         "signer", "checksum", "binary", "notice", "matching"):
                rejected_signature = 0
                if case == "release signature":
                    rejected_signature = 1
                elif case == "tag signature":
                    rejected_signature = 2
                changed_tag = tag
                for field, original in (("tag", b"type commit"), ("version", b"v22.23.1"),
                                        ("commit", pcre.COMMIT.encode())):
                    if case == field:
                        changed_tag = changed_tag.replace(original, b"changed")
                (directory / "node-tag").write_bytes(
                    changed_tag + b"-----BEGIN PGP SIGNATURE-----test")
                changed_entries = dict(entries)
                if case == "signer":
                    changed_entries["node-v22.23.1/README.md"] = b"different signer"
                self.write_licence_tar(directory / "node-v22.23.1.tar.xz", changed_entries, "w:xz")
                self.write_licence_tar(
                    directory / "node-v22.23.1-linux-x64.tar.xz", binary, "w:xz")
                signatures = []
                git_names = ["regexp-pcre.js", "node-version.h", "node-LICENSE"]
                with patch.object(pcre.candidate, "checked_bytes") as hashes:
                    with patch.object(pcre, "run_checked", side_effect=verified_command):
                        binary_digest = hashlib.sha256(binary[
                            "node-v22.23.1-linux-x64/bin/node"]).hexdigest()
                        with patch.object(pcre, "BINARY", binary_digest):
                            if case in ("binary", "notice"):
                                changed = dict(binary)
                                member = "bin/node"
                                if case == "notice":
                                    member = "LICENSE"
                                changed["node-v22.23.1-linux-x64/" + member] = b"changed"
                                self.write_licence_tar(
                                    directory / "node-v22.23.1-linux-x64.tar.xz", changed, "w:xz")
                                with self.assertRaises(ValueError):
                                    pcre.check_upstream(directory)
                            elif case != "matching":
                                with self.assertRaises(ValueError):
                                    pcre.check_upstream(directory)
                            else:
                                pcre.check_upstream(directory)
                                self.assertEqual(len(signatures), 2)
                            self.assertEqual(hashes.call_count, len(pcre.FILES))
            with patch.object(pcre.subprocess, "run") as process:
                process.return_value.returncode = 1
                with self.assertRaises(ValueError):
                    pcre.run_checked(["gpgv", "test"])

    def test_wasm_inherited_candidate_check_reads_every_layer_and_build_recipe(self):
        wasm, _, inputs = self.wasm_fixture()
        pcre = wasm.pcre
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            first = directory / "first.tar"
            second = directory / "second.tar"
            first_entries = {"usr/local/LICENSE": inputs["node-LICENSE"]}
            self.write_licence_tar(first, first_entries)
            second_entries = {"usr/local/bin/node": b"changed binary"}
            self.write_licence_tar(second, second_entries)
            manifest = [{"Layers": ["first.tar", "second.tar"]}]
            candidate_entries = {"manifest.json": json.dumps(manifest).encode(),
                                 "first.tar": first.read_bytes(), "second.tar": second.read_bytes()}
            self.write_licence_tar(directory / "candidate.tar", candidate_entries)
            base = (b"FROM node:22.23.1-bookworm-slim@sha256:"
                    b"6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3\n")
            for recipe in (base * 2, b"FROM wrong\n"):
                source_entries = {"infra/package/Dockerfile": recipe}
                self.write_licence_tar(directory / "source.tar", source_entries)
                with patch.object(pcre.candidate, "check_evidence") as evidence:
                    with patch.object(pcre, "check_shipped") as shipped:
                        if recipe == base * 2:
                            pcre.check_candidate({}, directory)
                        else:
                            with self.assertRaisesRegex(ValueError, "build inputs"):
                                pcre.check_candidate({}, directory)
                        evidence.assert_called_once_with({}, directory)
                        shipped.assert_called_once_with([
                            ("usr/local/LICENSE", pcre.node.NODE_NOTICE),
                            ("usr/local/bin/node", hashlib.sha256(b"changed binary").hexdigest())])
                with patch.object(pcre.candidate, "check_evidence"):
                    with self.assertRaisesRegex(ValueError, "every layer"):
                        pcre.check_candidate({}, directory)

            first_entries = {"usr/local/LICENSE": b"changed notice"}
            self.write_licence_tar(first, first_entries)
            candidate_entries = {"manifest.json": json.dumps(manifest).encode(),
                                 "first.tar": first.read_bytes(), "second.tar": second.read_bytes()}
            self.write_licence_tar(directory / "candidate.tar", candidate_entries)
            source_entries = {"infra/package/Dockerfile": base * 2}
            self.write_licence_tar(directory / "source.tar", source_entries)
            with patch.object(pcre.candidate, "check_evidence"):
                binary_digest = hashlib.sha256(b"changed binary").hexdigest()
                with patch.object(pcre, "BINARY", binary_digest):
                    with self.assertRaisesRegex(ValueError, "every layer"):
                        pcre.check_candidate({}, directory)

    def test_wasm_checks_all_bound_inputs_before_reporting_resolution(self):
        wasm, review, inputs = self.wasm_fixture()
        for refused in ("upstream", "review", "candidate", None):
            with self.subTest(refused=refused):
                with patch.object(wasm, "check_upstream", return_value=inputs) as upstream:
                    with patch.object(wasm, "check_review") as terms:
                        with patch.object(wasm.pcre, "check_candidate") as candidate:
                            checks = {"upstream": upstream, "review": terms, "candidate": candidate}
                            if refused:
                                checks[refused].side_effect = ValueError("refused")
                                with self.assertRaises(ValueError):
                                    wasm.check_evidence(Path("candidate"), Path("upstream"))
                            else:
                                wasm.check_evidence(Path("candidate"), Path("upstream"))
                                upstream.assert_called_once_with(Path("upstream"))
                                terms.assert_called_once_with(review, inputs)
                                record = checker.read_json(wasm.candidate.RECORD)
                                candidate.assert_called_once_with(record, Path("candidate"))

    def test_wasm_refuses_changed_or_missing_authenticated_inputs(self):
        wasm, review, _ = self.wasm_fixture()
        for name in review["files"]:
            with self.subTest(name=name), tempfile.TemporaryDirectory() as temporary:
                directory = Path(temporary)
                with patch.object(wasm.pcre, "FILES", {name: review["files"][name]}):
                    with self.assertRaises(OSError):
                        wasm.check_upstream(directory)
                    (directory / name).write_bytes(b"changed archive, signature or tag")
                    with self.assertRaisesRegex(ValueError, "Evidence bytes changed"):
                        wasm.check_upstream(directory)

    def test_wasm_cli_withholds_paths_and_source_on_refusal(self):
        path = source.parents[2] / "docs/process/p5-4-images8/check-wasm.py"
        for arguments in ([], ["private-fixture-marker", "private-fixture-marker"]):
            result = subprocess.run([sys.executable, str(path), *arguments],
                                    capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(result.stdout, "")
            self.assertEqual(result.stderr,
                             "FAIL Wasm API source-bound evidence is missing, "
                             "changed or unsupported\n")

    def test_wasm_cli_withholds_malformed_archive_and_captured_dependency_output(self):
        wasm, _, inputs = self.wasm_fixture()
        for case in ("archive", "truncated", "dependency"):
            with self.subTest(case=case), tempfile.TemporaryDirectory() as temporary:
                directory = Path(temporary)
                archive = directory / "node-v22.23.1.tar.xz"
                archive.write_bytes(b"private-archive-marker")
                if case == "truncated":
                    entries = {"node-v22.23.1/" + wasm.SOURCE_PATH: inputs["wasm-LICENSE"]}
                    self.write_licence_tar(archive, entries, "w:xz")
                    contents = archive.read_bytes()
                    archive.write_bytes(contents[:len(contents) // 2])
                with patch.object(wasm.pcre, "check_upstream", return_value=dict(inputs)):
                    with patch.object(wasm.pcre.subprocess, "run") as dependency:
                        dependency.return_value.returncode = 1
                        dependency.return_value.stdout = b"private-output-marker"
                        dependency.return_value.stderr = b"private-error-marker"
                        stdout = io.StringIO()
                        stderr = io.StringIO()
                        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                            if case != "dependency":
                                git_results = []
                                for name in wasm.SOURCES:
                                    git_results.append(inputs[name])
                                git_patch = patch.object(
                                    wasm.pcre, "run_checked", side_effect=git_results)
                                with git_patch:
                                    result = wasm.main([str(directory), str(directory)])
                            else:
                                result = wasm.main([str(directory), str(directory)])
                        self.assertEqual(result, 1)
                        self.assertEqual(stdout.getvalue(), "")
                        self.assertEqual(stderr.getvalue(),
                            "FAIL Wasm API source-bound evidence is missing, "
                            "changed or unsupported\n")

    def valgrind_fixture(self):
        path = source.parents[2] / "docs/process/p5-4-images7/check-valgrind.py"
        module_spec = importlib.util.spec_from_file_location("valgrind", path)
        valgrind = importlib.util.module_from_spec(module_spec)
        module_spec.loader.exec_module(valgrind)
        review = checker.read_json(path.with_name("valgrind.json"))
        _, _, inputs = self.pcre_fixture()
        for name in ("valgrind.h", "valgrind-LICENSE"):
            inputs[name] = gzip.decompress(path.with_name(name + ".gz").read_bytes())
        return valgrind, review, inputs

    def test_valgrind_actual_full_terms_resolve_only_its_reference(self):
        valgrind, review, inputs = self.valgrind_fixture()
        self.assertEqual(valgrind.check_review(review, inputs), "V8 Valgrind client API")
        self.assertIn(b"Copyright (C) 2000-2010 Julian Seward", inputs["valgrind.h"])
        self.assertIn(b"4. The name of the author", inputs["valgrind-LICENSE"])
        self.assertNotIn("bzip2-1.0.6", valgrind.candidate.OSI)
        with self.assertRaisesRegex(ValueError, "Unknown or non-OSI"):
            checker.check_entry(["npm", "other", "1", "bzip2-1.0.6", "terms"],
                                valgrind.candidate.OSI, set())
        with self.assertRaisesRegex(ValueError, "Unknown or non-free"):
            checker.check_bundled_notice(
                ["Other bundle", ["bzip2-1.0.6"], "other.h", "Unreviewed terms"],
                valgrind.candidate.OSI)
        reviewed, inventory = unreviewed_package_fixture()
        with self.assertRaisesRegex(ValueError, "exact source revision"):
            checker.check_package_review(reviewed, inventory)
        node, historical, notice = self.node_review_fixture()
        self.assertEqual(node.check_review(historical, notice), 43)
        self.assertEqual(len(historical["blockedReferences"]), 10)
        pcre, pcre_review, pcre_inputs = self.pcre_fixture()
        self.assertEqual(pcre.check_review(pcre_review, pcre_inputs), "V8 PCRE test suite")

    def test_valgrind_requires_exact_source_version_notice_and_build_inputs(self):
        valgrind, original, inputs = self.valgrind_fixture()
        for field in original:
            for replacement in (None, "wrong"):
                with self.subTest(field=field, replacement=replacement):
                    review = json.loads(json.dumps(original))
                    if replacement is None:
                        del review[field]
                    else:
                        review[field] = replacement
                    with self.assertRaises((ValueError, KeyError, TypeError)):
                        valgrind.check_review(review, inputs)
        for name in valgrind.INPUTS:
            for replacement in (None, b"changed", b"MIT: Permission is hereby granted"):
                with self.subTest(name=name, replacement=replacement):
                    changed = dict(inputs)
                    if replacement is None:
                        del changed[name]
                    else:
                        changed[name] = replacement
                    with self.assertRaises((ValueError, KeyError)):
                        valgrind.check_review(original, changed)

    def test_valgrind_refuses_missing_duplicate_substituted_grants_and_absence(self):
        valgrind, original, inputs = self.valgrind_fixture()
        for field in ("references", "declarations"):
            for case in ("missing", "duplicate", "name", "terms", "location", "reason"):
                with self.subTest(field=field, case=case):
                    review = json.loads(json.dumps(original))
                    rows = review[field]
                    if case == "missing":
                        rows.clear()
                    elif case == "duplicate":
                        rows.append(rows[0])
                    elif case == "name":
                        rows[0][0] = "another component or section"
                    elif case == "terms":
                        rows[0][1] = ["MIT"]
                    elif field == "references":
                        rows[0][1] = "V8 PCRE test suite"
                    elif case == "location":
                        rows[0][2] = "other/file.h"
                    else:
                        rows[0][3] = " "
                    with self.assertRaises(ValueError):
                        valgrind.check_review(review, inputs)
        for method in ("filename absent", "source missing", "not compiled"):
            review = dict(original, method=method)
            with self.assertRaisesRegex(ValueError, "absence"):
                valgrind.check_review(review, inputs)

    def write_licence_tar(self, path, entries, mode="w"):
        with tarfile.open(path, mode) as archive:
            for name, contents in entries.items():
                member = tarfile.TarInfo(name)
                member.size = len(contents)
                archive.addfile(member, io.BytesIO(contents))

    def test_valgrind_reuses_verification_and_requires_git_release_source_equality(self):
        valgrind, _, inputs = self.valgrind_fixture()
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            entries = {}
            git_results = []
            for name, location in valgrind.SOURCES.items():
                entries["node-v22.23.1/" + location] = inputs[name]
                git_results.append(inputs[name])
            archive = directory / "node-v22.23.1.tar.xz"
            for case in ("matching", "missing", "changed"):
                changed = dict(entries)
                first = next(iter(changed))
                if case == "missing":
                    del changed[first]
                elif case == "changed":
                    changed[first] += b"changed"
                self.write_licence_tar(archive, changed, "w:xz")
                with patch.object(valgrind.pcre, "check_upstream", return_value=dict(inputs)) as verify:
                    with patch.object(valgrind.pcre, "run_checked", side_effect=git_results) as git:
                        if case == "matching":
                            self.assertEqual(valgrind.check_upstream(directory), inputs)
                        else:
                            with self.assertRaises(ValueError):
                                valgrind.check_upstream(directory)
                        verify.assert_called_once_with(directory)
                        expected = []
                        for location in valgrind.SOURCES.values():
                            expected.append(unittest.mock.call([
                                "git", "-C", str(directory / "upstream"), "show",
                                f"{valgrind.pcre.COMMIT}:{location}"]))
                        self.assertEqual(git.call_args_list, expected)
            with patch.object(valgrind.pcre, "check_upstream", side_effect=ValueError("refused")):
                with self.assertRaisesRegex(ValueError, "refused"):
                    valgrind.check_upstream(directory)

    def test_valgrind_inherited_signature_and_binary_comparison_wiring(self):
        valgrind, review, inputs = self.valgrind_fixture()
        pcre = valgrind.pcre
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            tag = f"object {pcre.COMMIT}\ntype commit\ntag v22.23.1\n".encode()
            (directory / "node-tag").write_bytes(tag + b"-----BEGIN PGP SIGNATURE-----test")
            entries = {"node-v22.23.1/src/node_version.h": inputs["node-version.h"],
                       "node-v22.23.1/LICENSE": inputs["node-LICENSE"],
                       "node-v22.23.1/README.md": b"890C08DB8579162FEE0DF9DB8BEAB4DFCF555EF4"}
            self.write_licence_tar(directory / "node-v22.23.1.tar.xz", entries, "w:xz")
            binary = {"node-v22.23.1-linux-x64/bin/node": b"binary harness only",
                      "node-v22.23.1-linux-x64/LICENSE": inputs["node-LICENSE"]}
            self.write_licence_tar(directory / "node-v22.23.1-linux-x64.tar.xz", binary, "w:xz")

            def verified_command(arguments):
                if arguments[0] == "gpgv":
                    signatures.append(arguments)
                    if len(signatures) == rejected_signature:
                        raise ValueError("signature refused")
                    if "--output" in arguments:
                        sums = []
                        for name in ("node-v22.23.1.tar.xz", "node-v22.23.1-linux-x64.tar.xz"):
                            sums.append(f"{review['files'][name]} {name}\n")
                        Path(arguments[arguments.index("--output") + 1]).write_text("".join(sums))
                    return b""
                return inputs[git_names.pop(0)]

            for rejected_signature in (1, 2, 0):
                signatures = []
                git_names = ["regexp-pcre.js", "node-version.h", "node-LICENSE"]
                with patch.object(pcre.candidate, "checked_bytes") as hashes:
                    with patch.object(pcre, "run_checked", side_effect=verified_command):
                        with patch.object(pcre, "check_shipped") as shipped:
                            if rejected_signature:
                                with self.assertRaisesRegex(ValueError, "signature refused"):
                                    pcre.check_upstream(directory)
                            else:
                                pcre.check_upstream(directory)
                                self.assertEqual(len(signatures), 2)
                                copies = []
                                for name, contents in binary.items():
                                    location = name.replace("node-v22.23.1-linux-x64/", "usr/local/")
                                    copies.append((location, hashlib.sha256(contents).hexdigest()))
                                shipped.assert_called_once_with(copies)
                            self.assertEqual(hashes.call_count, len(pcre.FILES))
            with patch.object(pcre.subprocess, "run") as process:
                process.return_value.returncode = 1
                with self.assertRaises(ValueError):
                    pcre.run_checked(["gpgv", "test"])

    def test_valgrind_inherited_candidate_check_reads_every_layer_and_build_recipe(self):
        valgrind, _, inputs = self.valgrind_fixture()
        pcre = valgrind.pcre
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            first = directory / "first.tar"
            second = directory / "second.tar"
            self.write_licence_tar(first, {"usr/local/LICENSE": inputs["node-LICENSE"]})
            self.write_licence_tar(second, {"usr/local/bin/node": b"changed binary"})
            manifest = [{"Layers": ["first.tar", "second.tar"]}]
            self.write_licence_tar(directory / "candidate.tar", {
                "manifest.json": json.dumps(manifest).encode(),
                "first.tar": first.read_bytes(), "second.tar": second.read_bytes()})
            base = (b"FROM node:22.23.1-bookworm-slim@sha256:"
                    b"6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3\n")
            for recipe in (base * 2, b"FROM wrong\n"):
                self.write_licence_tar(directory / "source.tar", {"infra/package/Dockerfile": recipe})
                with patch.object(pcre.candidate, "check_evidence") as evidence:
                    with patch.object(pcre, "check_shipped") as shipped:
                        if recipe == base * 2:
                            pcre.check_candidate({}, directory)
                        else:
                            with self.assertRaisesRegex(ValueError, "build inputs"):
                                pcre.check_candidate({}, directory)
                        evidence.assert_called_once_with({}, directory)
                        shipped.assert_called_once_with([
                            ("usr/local/LICENSE", pcre.node.NODE_NOTICE),
                            ("usr/local/bin/node", hashlib.sha256(b"changed binary").hexdigest())])
                with patch.object(pcre.candidate, "check_evidence"):
                    with self.assertRaisesRegex(ValueError, "every layer"):
                        pcre.check_candidate({}, directory)

    def test_valgrind_checks_all_bound_inputs_before_reporting_resolution(self):
        valgrind, review, inputs = self.valgrind_fixture()
        for refused in ("upstream", "review", "candidate", None):
            with self.subTest(refused=refused):
                with patch.object(valgrind, "check_upstream", return_value=inputs) as upstream:
                    with patch.object(valgrind, "check_review") as terms:
                        with patch.object(valgrind.pcre, "check_candidate") as candidate:
                            checks = {"upstream": upstream, "review": terms, "candidate": candidate}
                            if refused:
                                checks[refused].side_effect = ValueError("refused")
                                with self.assertRaises(ValueError):
                                    valgrind.check_evidence(Path("candidate"), Path("upstream"))
                            else:
                                valgrind.check_evidence(Path("candidate"), Path("upstream"))
                                upstream.assert_called_once_with(Path("upstream"))
                                terms.assert_called_once_with(review, inputs)
                                record = checker.read_json(valgrind.candidate.RECORD)
                                candidate.assert_called_once_with(record, Path("candidate"))

    def test_valgrind_refuses_changed_or_missing_authenticated_inputs(self):
        valgrind, review, _ = self.valgrind_fixture()
        for name in review["files"]:
            with self.subTest(name=name), tempfile.TemporaryDirectory() as temporary:
                directory = Path(temporary)
                with patch.object(valgrind.pcre, "FILES", {name: review["files"][name]}):
                    with self.assertRaises(OSError):
                        valgrind.check_upstream(directory)
                    (directory / name).write_bytes(b"changed archive, signature or tag")
                    with self.assertRaisesRegex(ValueError, "Evidence bytes changed"):
                        valgrind.check_upstream(directory)

    def test_valgrind_cli_withholds_paths_and_source_on_refusal(self):
        path = source.parents[2] / "docs/process/p5-4-images7/check-valgrind.py"
        for arguments in ([], ["private-fixture-marker", "private-fixture-marker"]):
            result = subprocess.run([sys.executable, str(path), *arguments],
                                    capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(result.stdout, "")
            self.assertEqual(result.stderr,
                             "FAIL Valgrind source-bound evidence is missing, changed or unsupported\n")

    def pcre_fixture(self):
        path = source.parents[2] / "docs/process/p5-4-images6/check-pcre.py"
        module_spec = importlib.util.spec_from_file_location("pcre", path)
        pcre = importlib.util.module_from_spec(module_spec)
        module_spec.loader.exec_module(pcre)
        review = checker.read_json(path.with_name("pcre.json"))
        inputs = {}
        for name in ("regexp-pcre.js", "node-version.h"):
            inputs[name] = gzip.decompress(path.with_name(name + ".gz").read_bytes())
        _, _, inputs["node-LICENSE"] = self.node_review_fixture()
        return pcre, review, inputs

    def test_pcre_actual_terms_resolve_only_the_exact_reference(self):
        pcre, review, inputs = self.pcre_fixture()
        self.assertEqual(pcre.check_review(review, inputs), "V8 PCRE test suite")
        self.assertIn(b"Copyright (c) 1997-2007 University of Cambridge", inputs["regexp-pcre.js"])
        self.assertIn(b"Copyright (c) 2007, Google Inc.", inputs["regexp-pcre.js"])
        node, historical, notice = self.node_review_fixture()
        self.assertEqual(node.check_review(historical, notice), 43)
        self.assertEqual(len(historical["blockedReferences"]), 10)
        reviewed, inventory = unreviewed_package_fixture()
        with self.assertRaisesRegex(ValueError, "exact source revision"):
            checker.check_package_review(reviewed, inventory)

    def test_pcre_requires_exact_version_source_and_candidate_bindings(self):
        pcre, original, inputs = self.pcre_fixture()
        for field in ("nodeVersion", "upstreamCommit", "candidateSha256",
                      "nodeNoticesSha256", "nodeBinarySha256", "sourcePath", "files"):
            for case in ("missing", "changed"):
                with self.subTest(field=field, case=case):
                    review = json.loads(json.dumps(original))
                    if case == "missing":
                        del review[field]
                    else:
                        review[field] = "wrong"
                    with self.assertRaises((ValueError, KeyError)):
                        pcre.check_review(review, inputs)

    def test_pcre_refuses_missing_or_changed_actual_source_and_notice_bytes(self):
        pcre, review, original = self.pcre_fixture()
        for name in original:
            for case in ("missing", "changed", "permissive replacement"):
                with self.subTest(name=name, case=case):
                    inputs = dict(original)
                    if case == "missing":
                        del inputs[name]
                    elif case == "changed":
                        inputs[name] += b"changed"
                    else:
                        inputs[name] = b"MIT: Permission is hereby granted to everyone."
                    with self.assertRaises((ValueError, KeyError)):
                        pcre.check_review(review, inputs)

    def test_pcre_requires_the_reference_once_and_the_reviewed_grant_pairs(self):
        pcre, original, inputs = self.pcre_fixture()
        for case in ("deleted", "duplicated", "name", "section", "component",
                     "licence", "missing grant", "duplicate grant", "blank reason",
                     "unproved absence", "complete approval", "notice location"):
            with self.subTest(case=case):
                review = json.loads(json.dumps(original))
                if case == "deleted":
                    review["references"].clear()
                elif case == "duplicated":
                    review["references"].append(review["references"][0])
                elif case == "name":
                    review["references"][0][1] = "V8 Valgrind client API"
                elif case == "section":
                    review["references"][0][0] = "0" * 64
                elif case == "component":
                    review["declarations"][0][0] = "All V8 code"
                elif case == "licence":
                    review["declarations"][0][1] = ["MIT"]
                elif case == "missing grant":
                    review["declarations"].pop()
                elif case == "duplicate grant":
                    review["declarations"][1] = review["declarations"][0]
                elif case == "notice location":
                    review["declarations"][0][2] = "other/source.js"
                elif case == "blank reason":
                    review["declarations"][0][3] = " "
                elif case == "unproved absence":
                    review["method"] = "filename absent"
                else:
                    review["status"] = "APPROVED"
                with self.assertRaises(ValueError):
                    pcre.check_review(review, inputs)

    def test_pcre_requires_exact_binary_and_notice_copies_from_all_layers(self):
        pcre, review, inputs = self.pcre_fixture()
        copies = [("usr/local/bin/node", review["nodeBinarySha256"]),
                  ("usr/local/LICENSE", hashlib.sha256(inputs["node-LICENSE"]).hexdigest())]
        pcre.check_shipped(copies)
        for case in ("missing binary", "missing notice", "changed binary",
                     "changed notice", "old layer binary"):
            with self.subTest(case=case):
                changed = list(copies)
                if case == "missing binary":
                    changed.pop(0)
                elif case == "missing notice":
                    changed.pop(1)
                elif case == "old layer binary":
                    changed.append(("usr/local/bin/node", "0" * 64))
                else:
                    index = 0 if case == "changed binary" else 1
                    changed[index] = (changed[index][0], "0" * 64)
                with self.assertRaises(ValueError):
                    pcre.check_shipped(changed)

    def test_pcre_requires_unchanged_upstream_and_candidate_archives(self):
        pcre, review, _ = self.pcre_fixture()
        for name, expected in review["files"].items():
            with self.subTest(name=name), tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / name
                # Isolate each file check before signature and archive parsing.
                with patch.object(pcre, "FILES", {name: expected}):
                    with self.assertRaises(OSError):
                        pcre.check_upstream(Path(directory))
                    path.write_bytes(b"changed archive or signature bytes")
                    with self.assertRaisesRegex(ValueError, "Evidence bytes changed"):
                        pcre.check_upstream(Path(directory))
        for name in ("candidate.tar", "source.tar"):
            with self.subTest(name=name), tempfile.TemporaryDirectory() as directory:
                record = checker.read_json(pcre.candidate.RECORD)
                record["files"] = {name: record["files"][name]}
                path = Path(directory) / name
                with patch.object(pcre.candidate, "FILES", {name}):
                    with self.assertRaises(OSError):
                        pcre.check_candidate(record, Path(directory))
                    path.write_bytes(b"changed candidate archive bytes")
                    with self.assertRaisesRegex(ValueError, "Evidence bytes changed"):
                        pcre.check_candidate(record, Path(directory))

    def test_pcre_cli_withholds_missing_input_paths(self):
        path = source.parents[2] / "docs/process/p5-4-images6/check-pcre.py"
        with tempfile.TemporaryDirectory() as directory:
            missing = str(Path(directory) / "sensitive-fixture-marker")
            result = subprocess.run([sys.executable, str(path), missing, missing],
                                    capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(result.stdout, "")
            self.assertEqual(result.stderr,
                             "FAIL PCRE source-bound evidence is missing, changed or unsupported\n")

    def candidate_checker(self):
        path = source.parents[2] / "docs/process/p5-4-images4/check-candidate.py"
        module_spec = importlib.util.spec_from_file_location("candidate", path)
        candidate = importlib.util.module_from_spec(module_spec)
        module_spec.loader.exec_module(candidate)
        return candidate

    def node_review_fixture(self):
        path = source.parents[2] / "docs/process/p5-4-images5/check-node-notices.py"
        module_spec = importlib.util.spec_from_file_location("node_notices", path)
        node_review = importlib.util.module_from_spec(module_spec)
        module_spec.loader.exec_module(node_review)
        review = checker.read_json(path.with_name("node-notices.json"))
        contents = gzip.decompress(path.with_name("node-LICENSE.gz").read_bytes())
        return node_review, review, contents

    def test_complete_node_review_passes_only_its_bounded_check(self):
        node_review, review, contents = self.node_review_fixture()
        self.assertEqual(node_review.check_review(review, contents), 43)
        self.assertEqual(review["status"], "PARTIAL")
        reviewed, inventory = unreviewed_package_fixture()
        with self.assertRaisesRegex(ValueError, "exact source revision"):
            checker.check_package_review(reviewed, inventory)

    def test_node_review_refuses_missing_duplicate_or_changed_sections(self):
        node_review, original, contents = self.node_review_fixture()
        for case in ("missing", "duplicate", "hash", "heading", "blanket"):
            with self.subTest(case=case):
                review = json.loads(json.dumps(original))
                if case == "missing":
                    review["sections"].pop()
                elif case == "duplicate":
                    review["sections"].append(review["sections"][0])
                elif case == "hash":
                    review["sections"][0][1] = "0" * 64
                elif case == "heading":
                    review["sections"][0][0] = "Other component"
                else:
                    review["sections"][0][2] = "APPROVED"
                with self.assertRaises(ValueError):
                    node_review.check_review(review, contents)

    def test_node_review_requires_full_notice_and_exact_candidate(self):
        node_review, original, contents = self.node_review_fixture()
        for field in ("candidateSha256", "sourceRevision", "configurationDigest",
                      "localIndexDigest", "nodeNoticeSha256", "status"):
            with self.subTest(field=field):
                review = json.loads(json.dumps(original))
                review[field] = "changed"
                with self.assertRaises(ValueError):
                    node_review.check_review(review, contents)
        with self.assertRaises(ValueError):
            node_review.check_review(original, contents + b"changed")
        with self.assertRaises(ValueError):
            node_review.check_review(original, contents.replace(b"Node.js", b"Other", 1))

    def test_node_review_requires_individual_declarations_and_reasons(self):
        node_review, original, contents = self.node_review_fixture()
        for case in ("empty", "spaces", "unknown", "non-free", "missing", "source"):
            with self.subTest(case=case):
                review = json.loads(json.dumps(original))
                declaration = review["sections"][0][2][0]
                if case == "empty":
                    declaration[3] = ""
                elif case == "spaces":
                    declaration[3] = "   "
                elif case == "unknown":
                    declaration[1] = ["LicenseRef-Unknown"]
                elif case == "non-free":
                    declaration[1] = ["BUSL-1.1"]
                elif case == "source":
                    declaration[2] = "/other/notice"
                else:
                    review["sections"][0][2] = []
                with self.assertRaises(ValueError):
                    node_review.check_review(review, contents)

    def test_node_review_does_not_extend_application_or_other_bundle_rules(self):
        node_review, review, contents = self.node_review_fixture()
        node_review.check_review(review, contents)
        notice = ["other library", ["NAIST-2003"], "/usr/local/LICENSE", "free dictionary"]
        with self.assertRaises(ValueError):
            checker.check_bundled_notice(notice, node_review.candidate.OSI)
        entry = ["npm", "other", "1.0", "NAIST-2003", "example"]
        with self.assertRaises(ValueError):
            checker.check_entry(entry, node_review.candidate.OSI, set())
        review["sections"][0][2][0][1] = ["NAIST-2003"]
        with self.assertRaises(ValueError):
            node_review.check_review(review, contents)

    def test_node_review_refuses_blanket_grants_under_valid_section_hashes(self):
        node_review, original, contents = self.node_review_fixture()
        for section_index in (0, 6, 7, 11, 14, 35):
            with self.subTest(section_index=section_index):
                review = json.loads(json.dumps(original))
                section = review["sections"][section_index]
                section[2] = [[section[0].split(", located at ")[0], ["MIT"],
                               "/usr/local/LICENSE", "All bundled parts are approved."]]
                if section_index == 0:
                    section[2][0][0] = "All Node libraries"
                with self.assertRaises(ValueError):
                    node_review.check_review(review, contents)

    def test_node_unresolved_references_require_each_expected_identity_once(self):
        node_review, original, contents = self.node_review_fixture()
        for index in range(len(original["blockedReferences"])):
            for case in ("deletion", "duplication", "name", "section"):
                with self.subTest(index=index, case=case):
                    review = json.loads(json.dumps(original))
                    references = review["blockedReferences"]
                    if case == "deletion":
                        references.pop(index)
                    elif case == "duplication":
                        references[index] = references[(index + 1) % len(references)]
                    elif case == "name":
                        references[index][1] = "Other unresolved reference"
                    else:
                        references[index][0] = review["sections"][0][1]
                    with self.assertRaises(ValueError):
                        node_review.check_review(review, contents)

    def test_node_grants_require_the_reviewed_component_and_licence_pairs(self):
        node_review, original, contents = self.node_review_fixture()
        for section_index in range(len(original["sections"])):
            for grant_index in range(len(original["sections"][section_index][2])):
                for case in ("component", "licence"):
                    with self.subTest(section=section_index, grant=grant_index, case=case):
                        review = json.loads(json.dumps(original))
                        grant = review["sections"][section_index][2][grant_index]
                        if case == "component":
                            grant[0] = "Other component"
                        elif grant[1] == ["MIT"]:
                            grant[1] = ["ISC"]
                        else:
                            grant[1] = ["MIT"]
                        with self.assertRaises(ValueError):
                            node_review.check_review(review, contents)

    def test_node_grants_refuse_count_preserving_blanket_mit_entries(self):
        node_review, original, contents = self.node_review_fixture()
        for case in ("all licences", "ICU nested entries"):
            with self.subTest(case=case):
                review = json.loads(json.dumps(original))
                for heading, _, declarations in review["sections"]:
                    for index, grant in enumerate(declarations):
                        if case == "all licences":
                            grant[1] = ["MIT"]
                        elif heading.startswith("ICU, located at ") and index > 0:
                            grant[0] = f"ICU blanket grant {index}"
                            grant[1] = ["MIT"]
                with self.assertRaises(ValueError):
                    node_review.check_review(review, contents)

    def test_node_preamble_requires_both_reviewed_grants(self):
        node_review, original, contents = self.node_review_fixture()
        for index in range(len(original["node"])):
            for case in ("deletion", "duplication", "component", "licence"):
                with self.subTest(index=index, case=case):
                    review = json.loads(json.dumps(original))
                    grants = review["node"]
                    if case == "deletion":
                        grants.pop(index)
                    elif case == "duplication":
                        grants[index] = grants[1 - index]
                    elif case == "component":
                        grants[index][0] = "Other preamble component"
                    else:
                        grants[index][1] = ["ISC"]
                    with self.assertRaises(ValueError):
                        node_review.check_review(review, contents)

    def test_node_unresolved_references_cannot_be_approved(self):
        node_review, original, contents = self.node_review_fixture()
        for index in range(len(original["blockedReferences"])):
            with self.subTest(index=index):
                review = json.loads(json.dumps(original))
                review["blockedReferences"][index][3] = "APPROVED"
                with self.assertRaises(ValueError):
                    node_review.check_review(review, contents)
        original["completeImageApproval"] = True
        with self.assertRaises(ValueError):
            node_review.check_review(original, contents)

    def test_node_cli_withholds_missing_input_paths(self):
        path = source.parents[2] / "docs/process/p5-4-images5/check-node-notices.py"
        with tempfile.TemporaryDirectory() as directory:
            missing = str(Path(directory) / "sensitive-fixture-marker")
            result = subprocess.run([sys.executable, str(path), missing],
                                    capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(result.stdout, "")
            self.assertEqual(result.stderr,
                             "FAIL Node notice evidence is missing, changed or unsupported\n")

    def test_candidate_inventory_uses_a_checked_baseline(self):
        candidate = self.candidate_checker()
        record = checker.read_json(candidate.RECORD)
        entries = candidate.inventory(record)
        self.assertEqual(len(entries), 455)
        expected = {(entry[1], entry[2]) for entry in entries}
        self.assertIn(("@opencrane/demo-mcp", "0.1.0"), expected)
        self.assertIn(("follow-redirects", "1.16.1"), expected)
        self.assertIn(("zod", "4.6.6"), expected)
        record["baselineSha256"] = "0" * 64
        with self.assertRaises(ValueError):
            candidate.inventory(record)

    def test_candidate_comparison_and_refusals(self):
        candidate = self.candidate_checker()
        record = checker.read_json(candidate.RECORD)
        entries = candidate.inventory(record)
        artifacts = []
        for entry in entries:
            artifacts.append({"type": entry[0], "name": entry[1], "version": entry[2]})
        scan = {"artifacts": artifacts}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "scan.json"
            path.write_text(json.dumps(scan), encoding="utf-8")
            checker.check_scan("candidate", entries, path, candidate.OSI)
            old = checker.read_json(source.with_name("licence-inventory.json"))
            with self.assertRaises(ValueError):
                checker.check_scan("old", old["images"]["server"]["artifacts"], path,
                                   candidate.OSI)
            for case in ("older layer", "missing", "version", "unsupported"):
                with self.subTest(case=case):
                    changed = json.loads(json.dumps(scan))
                    if case == "older layer":
                        changed["artifacts"].append({"type": "npm", "name": "hidden",
                                                      "version": "1.0"})
                    elif case == "missing":
                        changed["artifacts"].pop()
                    elif case == "version":
                        changed["artifacts"][0]["version"] = "0.0"
                    else:
                        changed["artifacts"][0]["licenses"] = [
                            {"spdxExpression": "BUSL-1.1"}]
                    path.write_text(json.dumps(changed), encoding="utf-8")
                    with self.assertRaises(ValueError):
                        checker.check_scan("candidate", entries, path, candidate.OSI)

    def test_candidate_evidence_requires_exact_bytes(self):
        candidate = self.candidate_checker()
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "notice"
            path.write_bytes(b"reviewed fixture")
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            candidate.checked_bytes(path, digest)
            path.write_bytes(b"changed fixture")
            with self.assertRaises(ValueError):
                candidate.checked_bytes(path, digest)
            path.unlink()
            with self.assertRaises(OSError):
                candidate.checked_bytes(path, digest)

    def test_candidate_identity_refuses_changed_source_digest_and_scope(self):
        candidate = self.candidate_checker()
        record = checker.read_json(candidate.RECORD)
        metadata = {"imageID": record["configurationDigest"], "labels": {
            "org.opencontainers.image.revision": record["sourceRevision"]}}
        scan = {"source": {"type": "image", "metadata": metadata},
                "descriptor": {"configuration": {"search": {"scope": "all-layers"}}}}
        inspection = [{"Id": record["localIndexDigest"], "Config": {
            "Labels": metadata["labels"]}}]
        candidate.check_identity(record, scan, inspection)
        for case in ("source", "configuration", "index", "scope"):
            with self.subTest(case=case):
                changed = json.loads(json.dumps(record))
                if case == "source":
                    changed["sourceRevision"] = "a" * 40
                elif case == "configuration":
                    changed["configurationDigest"] = "sha256:" + "a" * 64
                elif case == "index":
                    changed["localIndexDigest"] = "sha256:" + "a" * 64
                else:
                    scan["descriptor"]["configuration"]["search"]["scope"] = "squashed"
                with self.assertRaises(ValueError):
                    candidate.check_identity(changed, scan, inspection)

    def test_candidate_debian_index_and_installed_versions_must_match(self):
        import lzma
        candidate = self.candidate_checker()
        index = lzma.compress(b"Package: example\nVersion: 1.0\n\n")
        digest = hashlib.sha256(index).hexdigest()
        release = f"SHA256:\n {digest}   {len(index)} main/binary-amd64/Packages.xz\n"
        packages = candidate.main_packages(release, index)
        candidate.check_installed("example\t1.0\n", packages, {("example", "1.0")})
        with self.assertRaises(ValueError):
            candidate.main_packages(release, index + b"altered")
        with self.assertRaises(ValueError):
            candidate.check_installed("example\t2.0\n", packages, {("example", "1.0")})
        with self.assertRaises(ValueError):
            candidate.check_installed("example\t1.0\n", set(), {("example", "1.0")})

    def test_candidate_requires_notice_and_signed_index_evidence(self):
        candidate = self.candidate_checker()
        record = checker.read_json(candidate.RECORD)
        for filename in ("node-LICENSE", "bookworm-InRelease", "scan.json"):
            with self.subTest(filename=filename):
                changed = json.loads(json.dumps(record))
                del changed["files"][filename]
                with self.assertRaisesRegex(ValueError, "evidence list is incomplete"):
                    candidate.check_evidence(changed, Path("unused"))

    def test_candidate_node_notice_sections_cannot_be_omitted_or_relabelled(self):
        candidate = self.candidate_checker()
        contents = b"Node notice\n- Library, located at deps/library:\nMIT text\n"
        section = contents.split(b"- ", 1)[1]
        digest = hashlib.sha256(b"- " + section).hexdigest()
        row = ["Library, located at deps/library:", digest, "NOT RUN"]
        notices = {"nodeSections": [row]}
        candidate.check_node_sections(notices, contents)
        for case in ("missing", "digest", "unreviewed approval"):
            with self.subTest(case=case):
                changed = json.loads(json.dumps(notices))
                if case == "missing":
                    changed["nodeSections"].clear()
                elif case == "digest":
                    changed["nodeSections"][0][1] = "0" * 64
                else:
                    changed["nodeSections"][0][2] = "APPROVED"
                with self.assertRaises(ValueError):
                    candidate.check_node_sections(changed, contents)

    def test_runtime_image_labels_its_source_revision(self):
        dockerfile = source.with_name("Dockerfile").read_text(encoding="utf-8")
        runtime = dockerfile.rsplit("FROM ", 1)[1]
        self.assertIn("ARG SOURCE_REVISION", runtime)
        self.assertIn('LABEL org.opencontainers.image.revision="$SOURCE_REVISION"', runtime)

    def promotion_fixture(self, directory):
        reviewed, inventory = unreviewed_package_fixture()
        revision = "a" * 40
        image_id = "sha256:" + "b" * 64
        pin = reviewed["images"]["server"]
        entries = inventory["images"]["server"]["artifacts"]
        artifacts = []
        for entry in entries:
            artifact = {"type": entry[0], "name": entry[1], "version": entry[2]}
            artifacts.append(artifact)
        scan = {"source": {"type": "image", "metadata": {
                    "imageID": image_id, "repoDigests": [pin]}},
                "descriptor": {"configuration": {"search": {"scope": "all-layers"}}},
                "artifacts": artifacts}
        scan_path = Path(directory) / "scan.json"
        scan_path.write_text(json.dumps(scan), encoding="utf-8")
        reviewed["natsCluster"] = {
            "replicas": 3, "server": pin, "web": pin, "sourceRevision": revision,
            "imageId": image_id, "scanSha256": hashlib.sha256(scan_path.read_bytes()).hexdigest(),
        }
        inventory["images"]["server"]["sourceRevision"] = revision
        inspection = [{"Id": image_id, "RepoDigests": [pin], "Config": {
            "Labels": {"org.opencontainers.image.revision": revision}}}]
        return reviewed, inventory, inspection, scan_path, revision

    def test_promotion_binds_source_image_and_full_layer_scan(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture = self.promotion_fixture(directory)
            checker.check_package_promotion(*fixture)

    def test_docker_index_identity_matches_the_scanned_configuration(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture = self.promotion_fixture(directory)
            reviewed, _, inspection, _, _ = fixture
            inspection[0]["Id"] = reviewed["images"]["server"].split("@")[1]
            checker.check_package_promotion(*fixture)

    def test_one_server_promotion_requires_the_same_source_and_scan_proof(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture = self.promotion_fixture(directory)
            reviewed, _, _, _, _ = fixture
            proof = reviewed.pop("natsCluster")
            del proof["replicas"]
            reviewed["packageImage"] = proof
            checker.check_package_promotion(*fixture)

    def test_promotion_refuses_a_package_deleted_only_from_the_final_filesystem(self):
        with tempfile.TemporaryDirectory() as directory:
            reviewed, inventory, inspection, path, revision = self.promotion_fixture(directory)
            scan = checker.read_json(path)
            # Include the older layer's package just as an all-layer scan would.
            removed_package = {"type": "npm", "name": "npm", "version": "10.9.4",
                               "licenses": [{"spdxExpression": "Artistic-2.0"}]}
            scan["artifacts"].append(removed_package)
            path.write_text(json.dumps(scan), encoding="utf-8")
            reviewed["natsCluster"]["scanSha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
            with self.assertRaisesRegex(ValueError, "scan differs from the reviewed inventory"):
                checker.check_package_promotion(reviewed, inventory, inspection, path, revision)

    def test_promotion_refuses_incomplete_or_mismatched_evidence(self):
        cases = ("missing label", "wrong label", "invalid revision", "wrong server",
                 "wrong web", "missing R3", "wrong replicas", "wrong inventory source",
                 "wrong inventory pin", "wrong image", "wrong scan image", "wrong scan digest",
                 "stale scan", "squashed scan", "missing package", "changed version",
                 "forbidden licence", "unknown licence")
        with tempfile.TemporaryDirectory() as directory:
            for case in cases:
                with self.subTest(case=case):
                    reviewed, inventory, inspection, path, revision = self.promotion_fixture(directory)
                    scan = checker.read_json(path)
                    cluster = reviewed["natsCluster"]
                    labels = inspection[0]["Config"]["Labels"]
                    if case == "missing label":
                        labels.clear()
                    elif case == "wrong label":
                        labels["org.opencontainers.image.revision"] = "c" * 40
                    elif case == "invalid revision":
                        revision = "main"
                    elif case in ("wrong server", "wrong web"):
                        role = case.split()[1]
                        cluster[role] = "example.test/wrong@sha256:" + "d" * 64
                    elif case == "missing R3":
                        del reviewed["natsCluster"]
                    elif case == "wrong replicas":
                        cluster["replicas"] = 1
                    elif case == "wrong inventory source":
                        inventory["images"]["server"]["sourceRevision"] = "c" * 40
                    elif case == "wrong inventory pin":
                        inventory["images"]["web"]["pin"] = "wrong"
                    elif case == "wrong image":
                        inspection[0]["RepoDigests"] = []
                    elif case == "wrong scan image":
                        scan["source"]["metadata"]["imageID"] = "sha256:" + "c" * 64
                    elif case == "wrong scan digest":
                        scan["source"]["metadata"]["repoDigests"] = []
                    elif case == "squashed scan":
                        scan["descriptor"]["configuration"]["search"]["scope"] = "squashed"
                    elif case == "missing package":
                        scan["artifacts"].pop()
                    elif case == "changed version":
                        scan["artifacts"][0]["version"] = "0.0"
                    elif case == "forbidden licence":
                        scan["artifacts"][0]["licenses"] = [{"spdxExpression": "BUSL-1.1"}]
                    elif case == "unknown licence":
                        scan["artifacts"][0]["licenses"] = [{"spdxExpression": "UNKNOWN"}]
                    path.write_text(json.dumps(scan), encoding="utf-8")
                    cluster["scanSha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
                    if case == "stale scan":
                        cluster["scanSha256"] = "0" * 64
                    with self.assertRaises(ValueError):
                        checker.check_package_promotion(reviewed, inventory, inspection, path, revision)

    def test_promotion_cli_requires_real_inspection_and_scans(self):
        result = subprocess.run(
            [sys.executable, str(source), "--promotion", "a" * 40, "/missing/inspection.json",
             "server", "/missing/scan.json", "web", "/missing/scan.json"],
            capture_output=True, text=True, check=False)
        self.assertEqual(result.returncode, 1)
        self.assertNotIn("/missing", result.stderr)

    def run_with_postgres_package(self, source_label, name, version, licence):
        with tempfile.TemporaryDirectory() as temporary_directory:
            package = Path(temporary_directory)
            for filename in ("check-licences.py", "licence-inventory.json",
                             "reviewed-images.json", "osi-licences.json", "Dockerfile",
                             "pgdg-trixie-main.json", "scanner-debian-main.json"):
                shutil.copy2(source.with_name(filename), package / filename)

            inventory_path = package / "licence-inventory.json"
            inventory = json.loads(inventory_path.read_text(encoding="utf-8"))
            entries = inventory["images"]["postgres"]["artifacts"]
            for entry in entries:
                if entry[1] == "libpq5":
                    entry[1] = name
                    entry[2] = version
                    entry[3] = licence
                    entry[4] = "Signed PostgreSQL apt package index"
                    if source_label == "PGDG":
                        if len(entry) == 5:
                            entry.append(source_label)
                        else:
                            entry[5] = source_label
                    elif len(entry) == 6:
                        entry.pop()
                    break
            inventory_path.write_text(json.dumps(inventory), encoding="utf-8")
            return subprocess.run(
                [sys.executable, str(package / "check-licences.py")],
                capture_output=True, text=True, check=False,
            )

    def test_package_absent_from_pgdg_exits_one(self):
        result = self.run_with_postgres_package(
            "PGDG", "libpq5", "0.0.pgdg13+1", "PostgreSQL")
        self.assertEqual(result.returncode, 1)
        self.assertIn("PGDG", result.stderr)

    def test_pgdg_package_labelled_debian_main_exits_one(self):
        result = self.run_with_postgres_package(
            "Debian-main", "libpq5", "18.6-1.pgdg13+2", "Debian-main")
        self.assertEqual(result.returncode, 1)
        self.assertIn("Debian main", result.stderr)

    def test_computer_inventory_must_match_the_reviewed_image_pin(self):
        reviewed_path = source.with_name("reviewed-images.json")
        reviewed = checker.read_json(reviewed_path)
        reviewed["images"]["computer"] = reviewed["images"]["nats"]
        read_json = checker.read_json

        def read_with_wrong_role(path):
            if path == reviewed_path:
                return reviewed
            return read_json(path)

        with patch.object(checker, "read_json", side_effect=read_with_wrong_role):
            with self.assertRaisesRegex(
                    ValueError, "computer licence inventory does not match its image pin"):
                checker.main({})

    def test_real_inventory_passes(self):
        result = subprocess.run(
            [sys.executable, str(source)], capture_output=True, text=True, check=False)
        self.assertEqual(result.returncode, 0, result.stderr)

    def run_with_debian_package(self, name, version):
        with tempfile.TemporaryDirectory() as temporary_directory:
            package = Path(temporary_directory)
            for filename in ("check-licences.py", "licence-inventory.json",
                             "reviewed-images.json", "osi-licences.json", "Dockerfile",
                             "pgdg-trixie-main.json", "scanner-debian-main.json"):
                shutil.copy2(source.with_name(filename), package / filename)
            for index in source.parent.glob("debian-main-*.json"):
                shutil.copy2(index, package / index.name)

            inventory_path = package / "licence-inventory.json"
            inventory = json.loads(inventory_path.read_text(encoding="utf-8"))
            entry = ["deb", name, version, "Debian-main", "Signed Debian main package index"]
            inventory["images"]["server"]["artifacts"].append(entry)
            inventory_path.write_text(json.dumps(inventory), encoding="utf-8")
            return subprocess.run(
                [sys.executable, str(package / "check-licences.py")],
                capture_output=True, text=True, check=False,
            )

    def test_package_absent_from_debian_main_exits_one(self):
        result = self.run_with_debian_package("made-up-non-free-package", "1.0")
        self.assertEqual(result.returncode, 1)
        self.assertIn("Debian main", result.stderr)

    def test_real_debian_main_package_passes(self):
        entry = ["deb", "adduser", "3.134", "Debian-main", "Signed Debian main index"]
        bookworm_main = checker.parse_debian_main_packages(checker.BOOKWORM_MAIN)
        self.assertEqual(checker.check_entry(entry, {"MIT"}, bookworm_main),
                         ("deb", "adduser", "3.134"))

    def test_different_debian_main_version_exits_one(self):
        result = self.run_with_debian_package("adduser", "0.0")
        self.assertEqual(result.returncode, 1)
        self.assertIn("adduser 0.0", result.stderr)

    def test_new_image_needs_a_new_debian_main_review(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            package = Path(temporary_directory)
            for filename in ("check-licences.py", "licence-inventory.json",
                             "reviewed-images.json", "osi-licences.json", "Dockerfile",
                             "pgdg-trixie-main.json", "scanner-debian-main.json"):
                shutil.copy2(source.with_name(filename), package / filename)

            inventory_path = package / "licence-inventory.json"
            inventory = json.loads(inventory_path.read_text(encoding="utf-8"))
            reviewed_path = package / "reviewed-images.json"
            reviewed = json.loads(reviewed_path.read_text(encoding="utf-8"))
            changed_pin = "example.test/new-base@sha256:" + "0" * 64
            for role in ("server", "web"):
                inventory["images"][role]["pin"] = changed_pin
                reviewed["images"][role] = changed_pin
                reviewed["packageImage"][role] = changed_pin
            inventory_path.write_text(json.dumps(inventory), encoding="utf-8")
            reviewed_path.write_text(json.dumps(reviewed), encoding="utf-8")

            result = subprocess.run(
                [sys.executable, str(package / "check-licences.py")],
                capture_output=True, text=True, check=False,
            )
            self.assertEqual(result.returncode, 1)
            self.assertIn("Debian main index was reviewed for a different server image",
                          result.stderr)

    def test_unknown_application_licence_is_refused(self):
        entry = ["npm", "new-library", "1.0.0", "UNKNOWN", "package metadata"]
        with self.assertRaisesRegex(ValueError, "Unknown or non-OSI"):
            checker.check_entry(entry, {"MIT"}, set())

    def test_non_osi_application_licence_is_refused(self):
        entry = ["npm", "new-library", "1.0.0", "BUSL-1.1", "package metadata"]
        with self.assertRaisesRegex(ValueError, "Unknown or non-OSI"):
            checker.check_entry(entry, {"MIT"}, set())

    def test_operating_system_package_needs_debian_main(self):
        entry = ["deb", "new-package", "1.0.0", "Debian-non-free", "package index"]
        with self.assertRaisesRegex(ValueError, "Debian main"):
            checker.check_entry(entry, {"MIT"}, set())

    def test_new_scanned_licence_is_refused(self):
        item = {"type": "npm", "name": "new-library",
                "licenses": [{"spdxExpression": "BUSL-1.1"}]}
        with self.assertRaisesRegex(ValueError, "Unknown or non-OSI"):
            checker.check_declared_licences(item, {"MIT"})

    def test_two_osi_scanned_licences_are_allowed(self):
        item = {"type": "npm", "name": "dual-library",
                "licenses": [{"spdxExpression": "(MPL-2.0 OR Apache-2.0)"}]}
        checker.check_declared_licences(item, {"MPL-2.0", "Apache-2.0"})

    def test_candidate_server_refuses_new_operating_system_parts(self):
        scan = {"source": {"type": "image"},
                "artifacts": [{"type": "deb", "name": "foreign", "version": "1"}]}
        inventory = {"images": {"server": {"artifacts": []}}}
        with patch.object(checker, "read_json", side_effect=[scan, inventory]):
            with self.assertRaisesRegex(ValueError, "changed reviewed"):
                checker.check_candidate_server("scan.json")

    def test_candidate_server_refuses_non_osi_binary_and_go_declarations(self):
        for package_type in ("binary", "go-module"):
            with self.subTest(package_type=package_type):
                item = {"type": package_type, "name": "reviewed", "version": "1",
                        "licenses": [{"spdxExpression": "BUSL-1.1"}]}
                scan = {"source": {"type": "image"}, "artifacts": [item]}
                inventory = {"images": {"server": {
                    "artifacts": [[package_type, "reviewed", "1", "MIT", "review"]]}}}
                osi = ["MIT"]
                with patch.object(checker, "read_json", side_effect=[scan, inventory, osi]):
                    with self.assertRaisesRegex(ValueError, "Unknown or non-OSI"):
                        checker.check_candidate_server("scan.json")

    def test_unknown_bundled_notice_is_refused(self):
        notice = ["library", ["SSPL-1.0"], "/usr/local/LICENSE", "example"]
        with self.assertRaisesRegex(ValueError, "Unknown or non-free"):
            checker.check_bundled_notice(notice, {"MIT"})

    def test_unknown_manually_reviewed_licence_is_refused(self):
        component = ["tool", "1.0.0", "UNKNOWN", "source"]
        with self.assertRaisesRegex(ValueError, "Unknown or non-OSI"):
            checker.check_manual_component(component, {"MIT"})

    def test_changed_computer_review_is_refused(self):
        image = {"reviewedInventory": "apps/computer/licences.json",
                 "reviewedInventorySha256": "0" * 64, "pin": "unused"}
        with self.assertRaisesRegex(ValueError, "Computer licence review changed"):
            checker.check_computer_review(image)

    def test_computer_package_cannot_keep_an_older_release(self):
        inventory = checker.read_json(source.with_name("licence-inventory.json"))
        computer = source.parent.parent.parent / "apps/computer"
        template_path = computer / "sandbox-template.json"
        template = checker.read_json(template_path)
        template["spec"]["podTemplate"]["spec"]["containers"][0]["image"] = (
            "k3d-ocn-registry:5000/opencrane/computer@sha256:" + "a" * 64)
        read_json = checker.read_json

        def read_with_newer_computer(path):
            if path == template_path:
                return template
            return read_json(path)

        with patch.object(checker, "read_json", side_effect=read_with_newer_computer):
            with self.assertRaisesRegex(ValueError, "Computer package pin differs"):
                checker.check_computer_review(inventory["images"]["computer"])

    def test_only_the_uninstalled_computer_guides_are_excluded(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            computer = root / "apps/computer"
            prompts = computer / "src/prompts"
            prompts.mkdir(parents=True)
            terminal = computer / "src/terminal/output/history"
            terminal.mkdir(parents=True)
            (computer / "src/README.md").write_text("Developer guide")
            (terminal / "README.md").write_text("Nested developer guide")
            (terminal / "terminal-output.ts").write_text("Print output")
            (prompts / "README.md").write_text("Prompt guide")
            (prompts / "README.robot.md").write_text("Prompt checks")
            (prompts / "persona.md").write_text("Runtime prompt")
            rules = computer / ".dockerignore"
            shipped = "src/**/README.md\n!src/prompts/README.md\n"
            rules.write_text(shipped)
            with patch.object(checker, "PACKAGE", root / "infra/package"):
                self.assertEqual(set(checker.computer_source_hashes()), {
                    "apps/computer/src/prompts/README.md",
                    "apps/computer/src/prompts/README.robot.md",
                    "apps/computer/src/prompts/persona.md",
                    "apps/computer/src/terminal/output/history/terminal-output.ts",
                })
                for changed in ["src/README.md\n", "src/**/README.md\n",
                                shipped + "!src/README.md\n", shipped + "src/terminal/\n"]:
                    rules.write_text(changed)
                    with self.assertRaisesRegex(ValueError, "source guide"):
                        checker.computer_source_hashes()

    def test_computer_package_requires_the_checked_source(self):
        inventory = checker.read_json(source.with_name("licence-inventory.json"))
        image = inventory["images"]["computer"]
        computer = source.parent.parent.parent / "apps/computer"
        evidence = checker.read_json(computer / "evidence.json")
        evidence["sourceFiles"] = {"apps/computer/src/bridge.ts": "0" * 64}
        template = checker.read_json(computer / "sandbox-template.json")
        template["spec"]["podTemplate"]["spec"]["containers"][0]["image"] = image["pin"]
        read_json = checker.read_json

        def read_with_changed_source(path):
            if path == computer / "evidence.json":
                return evidence
            if path == computer / "sandbox-template.json":
                return template
            return read_json(path)

        with patch.object(checker, "read_json", side_effect=read_with_changed_source):
            with self.assertRaisesRegex(ValueError, "Computer source changed"):
                checker.check_computer_review(image)


if __name__ == "__main__":
    unittest.main()
