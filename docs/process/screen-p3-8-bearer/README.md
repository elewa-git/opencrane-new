# Personal tool connections display receipt

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Personal tool connections display receipt

**Managing personal tool connections**

Open saved connections → **Check a connection's details** → Review its removal

Someone who has connected a personal tool needs to see that connection and understand what
revoking it will do. These eight pictures record the saved list, an empty list, the details
and the revoke review at desktop and phone widths. They come from the built website with
simulated replies.

Reviewers compare the pictures with the approved designs, which they match only in part.
Account names, access scopes and check times could not be shown because the server replies
do not include them. Live installation and provider token behaviour have not been tested.

The eight PNGs here come from the built website with intercepted API replies.
They show an empty saved list, a saved profile list, safe profile details and a
revoke review at 1280 and 390 pixels. The browser check found no horizontal
overflow, checked 44-pixel controls and returned focus after review Cancel.

Compared with the matching INT-60, INT-61, INT-65 and INT-66 handoff frames:

- **PARTIAL:** The paper settings shell, stacked phone rows and full-width phone
  review follow the frames. The review states the local effect, no account
  fallback and the provider-token limit. It names the safe integration and
  profile ids in both review captures.
- **NOT RUN:** The empty frame's eligible, unconnected server cannot be shown.
  The landed member API lists saved profiles for one supplied server only.
- **NOT RUN:** The list frame's provider account name, scopes and checked time,
  and the replacement frame's verified identity, need backend fields that the
  landed list and detail replies do not provide. The safe detail capture says
  “identity unverified” and does not claim a replacement happened.
- **NOT RUN:** Live installation and provider token behaviour. No dev stack or
  paid service was used for these captures.

The component tests cover loading, empty and paged lists, failed refresh,
search, refused access, reversed detail replies and one unknown revoke reference
restored after navigation.
