Package installs and in-place updates now wait for projections and event delivery,
run one nightly backup, warm sign-in discovery and confirm the approved computer
image reached every eligible node before reporting ready. A failed step stops the
command with its reason. Updates reuse the install's per-node image pull Jobs.
