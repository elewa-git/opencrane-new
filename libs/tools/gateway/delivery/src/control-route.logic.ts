/**
 * @file Add the private route that proves which tool list the gateway loaded.
 *
 * Delivery calls this route after installing a list. The route answers only on the local machine.
 */
import { gatewayPort, prepareGatewayRoutes } from './gateway-renderer.ts';

const controlListener = 'control';

/** Status the route returns when the gateway has loaded this list. */
export const controlSuccess = 200;

/** Bind the control response to loopback and keep it outside the repeatable route digest. */
export function controlFile(
  config: ReturnType<typeof prepareGatewayRoutes>['config'],
  controlPort: number,
  path: string,
  response: string,
)
{
  const { gateways, routes, ...settings } = config;
  const control = { port: gatewayPort(controlPort) };
  const controlRoute = {
    name: 'configuration',
    gateways: controlListener,
    matches: [{ path: { exact: path }, method: 'GET' }],
    policies: {
      authorization: { rules: ['source.address == "127.0.0.1"'] },
      directResponse: { status: controlSuccess, body: response },
    },
  };
  const file = {
    gateways: { ...gateways, [controlListener]: control },
    routes: [...routes, controlRoute],
    ...settings,
  };
  return JSON.stringify(file);
}
