#!/bin/sh
# Test the CI runners without treating each separate spike as part of the root Node project.
set -eu
exec node --test scripts/ci/*.test.mjs
