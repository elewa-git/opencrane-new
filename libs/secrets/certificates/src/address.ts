/** @file Limit each private listener to the IP of its own host or Pod. */
import { BlockList, isIP } from 'node:net';

const ipv4 = 'ipv4';
const ipv6 = 'ipv6';
const allInterfaces = new BlockList();
allInterfaces.addAddress('0.0.0.0', ipv4);
allInterfaces.addAddress('::', ipv6);

/** Reject names, IPv6 zones and wildcards, keeping the service's own error messages. */
export function serviceAddress(address: string, invalid: string, wildcard = invalid)
{
  const family = isIP(address);
  if (family === 0 || address.includes('%'))
    throw new Error(invalid);
  const protocol = family === 6 ? ipv6 : ipv4;
  if (allInterfaces.check(address, protocol))
    throw new Error(wildcard);
  return address;
}
