# infra/vm

[OpenCrane](../../README.md) › [Infrastructure](../README.md) › Vm

**Setting up a machine for OpenCrane**

Check the fresh Ubuntu machine → **Install Kubernetes and isolation tools** → Hand over to the package installer

## What this is

OpenCrane needs a prepared computer before its package can be installed. A setup script
takes a fresh Ubuntu virtual machine and adds Kubernetes, which runs the programs, and
gVisor, which isolates assistant computers. The script's first real run still waits for the
pilot machine.

## Where it fits

An operator runs the script first, and the separate package installer then uses the prepared
machine to install OpenCrane.

This is part of the infrastructure tools. An operator runs it before the package
installer. It shares checked software releases with the developer-box setup.
The VM script controls which changes are made to the machine.

```mermaid
flowchart LR
  infra["infra/<br/>installation tools"] --> vm
  infra --> tools
  operator["Operator<br/>checks sizing and prepares the machine"] -->|runs bootstrap --apply| vm["infra/vm<br/>prepares package host"]
  vm -->|configures services| host["Ubuntu VM<br/>runs single node"]
  vm -.->|uses verified releases| tools["infra/devbox<br/>shares runtime tools"]
  package["infra/package<br/>installs the application"] -->|uses prepared host| host
```

### Business logic

```mermaid
flowchart TD
  decision{"Is Kubernetes already installed?"} -->|Yes| yesPath["Continue only if this script installed it"]
  decision -->|No| noPath["Check for other container software"]
```

- A normal run only explains the planned work, and the machine changes only when the
  operator explicitly asks for the changes to be applied.
- A repeated run continues only when the ownership record and installed checksum show that
  this script created the Kubernetes installation.
- A repeated run restarts Kubernetes, so running workloads may pause.
- Usage figures come from one recorded one-person journey, which did not sample
  installation.
- Those figures do not set a minimum machine size or recommend spare capacity.

## What it is responsible for

- The script refuses a machine with Docker, another Kubernetes installation or
  standalone containerd, the program that runs containers.
- It installs k3s, a small Kubernetes distribution, gVisor, the assistant controller
  and storage that keeps files on the machine.
- It disables swap and crash dumps before starting Kubernetes.
- Its default dry run explains the work. Only `--apply` changes the machine.
- A repeated run accepts only the k3s installation created by this script.

## Processes it handles

1. **An operator prepares a fresh VM.** The script checks the machine before making
   changes. It installs checked software releases, disables swap and crash dumps,
   and waits for Kubernetes, the assistant controller and local storage.
2. **An operator repeats preparation.** The script checks its ownership record and
   installed k3s checksum. It reapplies the same configuration and restarts k3s;
   running workloads may pause.
3. **An operator chooses a machine size.** The 24 November one-person journey passed on
   approved rebased product source `9cb7e672c`:
   sign-in, chat, PDF upload, desktop viewing and spending at desktop and phone widths.
   Whole-node peaks were 2.739 cores / 5.46 GiB including swap; the package peaked at
   2.274 cores / 2.96 GiB working set. Installation was not sampled. These observations
   do not qualify a minimum machine size or spare-capacity recommendation. Real Ubuntu
   bootstrap and reboot have not been run.

## How to run or test it

On a fresh Ubuntu 22.04 or 24.04 LTS x86-64 VM, from a repository checkout:

```sh
sudo infra/vm/bootstrap.sh --dry-run
sudo infra/vm/bootstrap.sh --apply
```

No arguments also print a dry run. Only `--apply` permits host changes.
After preparation, a reboot applies the host settings. The package installer then
checks those settings before installation. The dry run also refuses an existing
container runtime. This script is for a fresh VM; the developer box has its own setup.

Safe local checks use disposable containers without networking or privileges:

```sh
nice -n 10 node --test infra/vm/bootstrap.test.mjs
```

## Where to read more

- [Operator details](README.robot.md): settings, versions, limitations and measurement procedure.
- [Package guide](../package/README.md): install and check the application.
- [Developer stack](../dev-stack/README.md): claim and release spare local slots.
- [Measurements ledger](../../docs/process/ledger.md#measurements): recorded sizing evidence.
