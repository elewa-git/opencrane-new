# Developer machine setup

[OpenCrane](../../README.md) › [Infrastructure](../README.md) › Developer machine setup

**Setting up a developer machine**

Start with an Ubuntu machine → **Install tools and local cluster** → Check the cluster is ready

## What this is

Before a developer can run OpenCrane, their machine needs the right tools and somewhere to
run assistants' private computers. This setup installs both on Ubuntu. It creates a small
Kubernetes system, which starts and manages those computers with an added security layer
around each one.

## Where it fits

The development copy and the local package run on the prepared cluster, while the pilot
machine setup reuses only the checked runtime downloads.

This is infrastructure used before [infra/dev-stack](../dev-stack/README.md)
starts the rest of OpenCrane. It uses k3d, a way to run a small
[Kubernetes](../../GLOSSARY.md#kubernetes) system on one machine.
[gVisor](../../GLOSSARY.md#gvisor) adds a security layer around each
[computer](../../GLOSSARY.md#computer).
The VM bootstrap reuses its verified runtime downloads without running developer setup.

```mermaid
flowchart LR
  infra["infra<br/>infrastructure"] --> devbox["infra/devbox<br/>machine setup"]
  vm["infra/vm<br/>prepares pilot host"] -.->|uses runtime helpers| devbox
  infra --> stack["infra/dev-stack<br/>local OpenCrane"]
  infra --> package["infra/package<br/>Helm install"]
  devbox -->|creates| cluster["k3d cluster<br/>local Kubernetes"]
  devbox -->|starts| registry["Local registry<br/>image store"]
  stack -->|uses| cluster
  package -->|uses| cluster
  cluster -->|runs| computers["apps/computer<br/>assistant computers"]
```

### Business logic

- Removing the cluster takes separate commands and also deletes the files in its own store.
  Current uploads use a different store in the development copy.

## What it is responsible for

- Installs fixed versions of the tools and checks their downloads have not been tampered with.
- Creates the local Kubernetes system with gVisor and Agent Sandbox, which manages computers.
- Starts a local store for container images.
- Installs a [MinIO](../../GLOSSARY.md#minio-file-storage) file store in the cluster.
  Current upload handling uses the dev stack's separate MinIO; this copy is unused.
- Adds an 8 GB swap file, which lets the machine use disk space when memory runs short.
- Checks that the cluster can only be controlled from this machine, not from the network.

## Processes it handles

1. **A developer prepares a machine.** Setup downloads and checks the tools,
   creates the local cluster and checks that image downloads and gVisor work.
2. **A developer runs setup again.** It reuses installed tools and the existing
   cluster. It stops if the cluster or image store can be reached from outside this machine.
3. **A developer removes the cluster.** Separate k3d commands delete the cluster
   and image store. Deleting the cluster also removes its MinIO data.

## How to run or test it

Setup runs from the repository root on an x86-64 Ubuntu machine with Docker and
passwordless `sudo`. The operator notes explain what remains after removal.

```sh
./infra/devbox/setup.sh
k3d cluster delete ocn
k3d registry delete ocn-registry
```

## Where to read more

- [Local cluster checks](test/README.md) for existing API bindings.
- [README.robot.md](README.robot.md): tool versions, image settings and network checks.
- [infra/dev-stack](../dev-stack/README.md): the local product copy that uses this machine.
- [apps/computer](../../apps/computer/README.md): the computers this cluster runs.
