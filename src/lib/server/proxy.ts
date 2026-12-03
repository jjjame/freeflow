export interface ProxyConfig {
  origin: string;
  protocolHeader: string;
  hostHeader: string;
  addressHeader: string;
  xffDepth: number;
}

export interface RequestContext {
  origin: string;
  clientAddress: string;
}

export function deriveRequestContext(config: ProxyConfig, headers: Headers): RequestContext {
  const forwardedFor = headers.get(config.addressHeader) ?? '';
  const addresses = forwardedFor
    .split(',')
    .map((address) => address.trim())
    .filter((address) => address !== '');
  const index = addresses.length - config.xffDepth;

  return {
    origin: config.origin,
    clientAddress: index >= 0 ? addresses[index] : '',
  };
}
