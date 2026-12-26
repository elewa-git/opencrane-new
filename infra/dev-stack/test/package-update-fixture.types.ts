/** @file Specify the package update fixture's settings and the mounted data it compares. */

/** Compare storage and mounts across the current, proposed and restored Computer Pod. */
export type PodVolumes = {
  /** Inspect every volume, including the Computer's persistent home. */
  volumes: object[];
  /** Keep mount paths with the containers that use them. */
  containers: Array<{
    /** Check the mounted directories when the Pod template is replaced. */
    volumeMounts: object[];
  }>;
};

/** Set a simulated operator context without using a live maintenance session. */
export type FixtureOptions = {
  /** Check that a different slot cannot act on this installation. */
  slot?: string;
  /** Run the operator command including preflight and certificate provisioning. */
  entry?: boolean;
  /** Simulate a background task that must not issue operator commands. */
  fleet?: string;
  /** Supply the original release's shared environment settings. */
  runtime?: Record<string, string>;
};
