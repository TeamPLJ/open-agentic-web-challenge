# Riley fixture kit

See [all three kits](../README.md) for Jordan and Casey, post numbers and video coverage.

This directory is local test input. It is not a public site route. All subjects are fictional adults. Keep visible AI generation marks on the supplied images.
Use the first three photos only for the face reference. The original is the exact JPEG at PHOTO/1001.
The fifth scene is a comparison example, not a private holdout.

Set `PLJ_SAMPLES_DIR` to the parent of all three kits and `PLJ_MEDIA_DIR` to the matching media folder. Run `node scripts/riley-media.mjs` to validate the edition and check for unfinished assets. An unfinished slot blocks a festival release. Hash verification does not grant publication rights.

Use Node 24, Chrome and OpenSSL. After `npm ci`, keep `PLJ_MEDIA_DIR` set to the festival media folder and `PLJ_SAMPLES_DIR` to the kits folder. Run `npm run demo -- --festival --team` to review the two sites without provider access. From Demo guide, open Weave and Frame. To check examples directly, search for 1080 and 2002. Close the original Desk tab to stop all three servers.

For a blind search, leave addresses, account clues and copy inputs empty. Follow the [expanded rehearsal instructions](../../README.md#연결-시험과-가상-광고-검색) to run `npm run demo:expanded` with the local models. Start a new case, select both sites and face comparison only. After connecting the sites, register the three face photos together. Review what the search finds before giving a statement for a particular ad. Approve only that post. Keep the receipt for status checks.
