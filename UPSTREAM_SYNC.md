# Upstream synchronization record

Date: 2026-12-04
Source: hacrot3000/chatgpt-queue-sender main at 6269a49e3ad402368bf964852b513f3a8267b798
Original imported runtime: hacrot3000/chatqueue at 3049e6d3f17aaaaf64623bae71bc383469347b7b
Target branch: feature/security-web-compat, pre-sync bf9a1f66326fc5b2621132661eb8b845240f46b3

## Comparison

All 21 active source/config files (JS, CSS, HTML, manifest and locales) at the original import match the pinned upstream after normalizing CRLF/LF and trailing whitespace. All eight icon blobs match. This includes the generation tracking, queue safety, prompt backup/storage safety, refresh recovery and narrow export-control fixes in upstream 6269a49e, a0d7006d, fdb688d3 and 052c25b4. Do not overwrite the independently hardened runtime with the older upstream snapshot.

## Imported changes

- Adapt the ZIP validation from upstream 4f5f9255 to our existing allowlisted macOS/Linux packaging script. Check POSIX entry names, duplicate/missing entries, CRC and archived manifest before replacing the previous XPI. Use a unique temporary file. The existing dist ignore rule is retained (equivalent purpose to fe20d816).
- Port five dependency-free upstream regression scripts verbatim: custom-prompts-storage-safety, custom-prompts-race, queue-scope-simulation, composer-safety-simulation, schedule-manager-ui-simulation. Run with `bash tools/test-upstream-regressions.sh`.
- Keep the local 60-check security smoke suite, 0.9.15 runtime, diagnostics, queue limit, composer draft guard, uncertain-submission recovery, authenticated download controls, sender/origin validation and existing permissions unchanged. No new external endpoints, package dependencies, or install/upload hooks.
- The remaining upstream suite (including jsdom generation-state regression) and npm/AMO build pipeline are not imported in this pass; they need adaptation to local runtime changes. Do not interpret this sync as a full upstream test suite pass.

## Validation

The five selected upstream scripts passed against the pinned local source using an isolated JavaScript harness with mocked Node fs/vm/URL, a JSON clone for fixture data, and timers. This is not a full Node/Firefox run. The local smoke suite previously passed 60 checks; runtime and its test source are unchanged by this sync. To verify on the development machine:
```sh
git pull --ff-only
bash tools/test-upstream-regressions.sh
bash tools/install-firefox.sh --build-only
```
The network of the local execution container cannot resolve GitHub, so a native checkout and live browser validation were not performed. Keep main unchanged. Future syncs should compare against the pinned upstream revision, review new network/credential/storage paths, and preserve local safeguards.
