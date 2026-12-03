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
  throw new Error('not implemented');
}
