When an assistant wakes up, OpenCrane checks the computer's own Pod together with its
Sandbox and claim. This saves a Kubernetes command on each check and prevents another
Pod owned by the same Sandbox from making the assistant appear ready.
