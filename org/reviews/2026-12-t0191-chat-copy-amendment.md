# T-0191 Chat Copy oracle amendment

Recorded 2026-12-07 as a new entry under the R2 frozen-oracle amendment
policy. The original [task record](../tasks/T-0191.json),
[oracle brief](../briefs/T-0191-oracle.md) and
[freeze provenance](2026-10-t0191-unit-oracle-provenance.json) remain intact.

- Original unit oracle author: Sartre. The original independent reviewer
  was Laplace. The freeze provenance identifies the original authoring
  session and the task record identifies both roles.
- Amendment author: Codex in a separate test-maintenance session that
  authored none of the Chat implementation. A separate independent
  reviewer technically cleared the exact fixture patch. The coordinator
  relayed that review. Project owner Daniel Parke explicitly authorised
  this bounded amendment and its checks on 2026-12-07.
- Public base: `0b0f51d4eb6cd932f5c73cf8f3f9e6d15e65a177`.
- File: `tests/unit/components-chat-markdown.test.tsx`.
- Before: Git blob `fa2487e467ae43e21bbaccfb27df72062b85fc08`, SHA-256
  `1d6f85f4c9020e53333240d7ef9ec7ad79ee2356261db87f01ac540d94fa5fa5`. These bytes match the original LF-normalised freeze.
- After: Git blob `1920310dbebf8e758d59a9843bd95ddfb71c1b76`, SHA-256
  `03b195a3ec770f97a85bacc77b7108aa6a4185578617e092c025e0ff70aed386`.
- Independently reviewed fixture patch SHA-256:
  `68226fb170abdc46548342c94889a1c990591582f75a1d5405d42da3a79a8edd`.

## Reason and limits

At [the #237 macOS failure](https://github.com/Daniel-Parke/PatterStage/actions/runs/47842874487/job/146710847170),
the Copy test stopped at the accessible button lookup before the click.
The relevant Chat source and test were identical to public dev. In a
controlled local test, holding React Query notification delivery reproduced
the missing role. Releasing delivery restored the button. The hosted log
did not establish which loading step was pending.

The two existing Copy scenarios use the same fixture data, public Chat
page, transcript request, accessible Copy action and exact clipboard
bytes. The test loads the conversation list fixture first and explicitly
settles the transcript request. It verifies one clipboard write, visible
success on confirmation, and visible refusal without success on failure.
All test identities remain. No wait, retry, skip or coverage floor changes.
Cold conversation loading and recovery remain exercised by the unchanged
`b13-chat-export-and-load-errors` coverage.

One focused hosted macOS check is diagnostic qualification. The normal
full CI and independent review still apply before merging to dev.
