Package installs and in-place updates now wait for tables filled from events and event delivery,
run one nightly backup, open sign-in once and confirm the approved computer
image reached every eligible node before reporting ready. A failed step stops the
command with its reason. Updates reuse the install's per-node image pull Jobs.
