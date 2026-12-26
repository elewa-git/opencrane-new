/** @file Use the same private Service name for certificate issuance and peer checks. */

const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;

/** Reject URLs, hostnames and additional certificate fields where one DNS label is expected. */
function validLabel(value: string)
{
  return typeof value === 'string' && dnsLabel.test(value);
}

/** Bind a service owned by the caller to one installation, preserving its public refusal. */
export function privateServiceName(service: string, namespace: string, refusal: string)
{
  if (!validLabel(service) || !validLabel(namespace))
    throw new Error(refusal);
  return `${service}.${namespace}.svc`;
}
