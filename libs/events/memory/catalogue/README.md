# Memory tool catalogue

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Memory event checks](../README.md) › Memory tool catalogue

**Making the built-in Memory tools available for discovery and review**

The built-in Memory service is registered → **Describe its tools and installed policy** → Discovery, review and access checks use the same details

Reviewers need to know exactly which Memory tools they are considering. A shared description
means the tool they review matches the one members are offered.

## Where it fits

The Memory server code uses these definitions to describe its tools. It gets back catalogue
entries for reading, saving, correcting and forgetting facts, which it can advertise during
discovery.

### Business logic

- Reading facts has the same digest and review details in both catalogues.
- Registration, review and publication are attributed to the installer until an admin
  intervenes.

[Catalogue definitions](src/README.md) · [Technical guide](README.robot.md)
