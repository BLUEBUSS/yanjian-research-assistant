import { readFileSync } from 'node:fs';

export function parseEnvText(text) {
  const values={};
  for (const line of text.split(/\r?\n/)) {
    const match=line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match) continue;
    const [,name,raw]=match;
    values[name]=/^("[\s\S]*"|'[\s\S]*')$/.test(raw) ? raw.slice(1,-1) : raw.replace(/\s+#.*$/,'');
  }
  return values;
}
export function resolveConfigValue(value,env) {
  if (typeof value !== 'string') return '';
  const reference=value.match(/^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/);
  return reference ? env[reference[1]] ?? '' : value;
}

/** Optional local file is read only by the server; never serialized or packaged. */
export function getConfig(env = process.env) {
  let selected={};
  let values=env;
  if (env.MODEL_ENV_FILE) {
    try { values={...parseEnvText(readFileSync(env.MODEL_ENV_FILE,'utf8')),...env}; } catch { /* Remain unconfigured. */ }
  }
  if (env.MODEL_CONFIG_FILE) {
    try {
      const data=JSON.parse(readFileSync(env.MODEL_CONFIG_FILE,'utf8'));
      const primary=data.agents?.defaults?.model?.primary ?? '';
      const separator=primary.indexOf('/');
      const providerName=env.MODEL_PROVIDER ?? primary.slice(0,separator);
      const provider=data.models?.providers?.[providerName];
      if (provider) selected={apiKey:resolveConfigValue(provider.apiKey,values),baseUrl:resolveConfigValue(provider.baseUrl,values),model:primary.slice(separator+1)};
    } catch { /* Configuration status stays false; no sensitive parse error is logged. */ }
  }
  const config={
    apiKey:resolveConfigValue(env.MODEL_API_KEY || selected.apiKey || '',values),
    baseUrl:env.MODEL_BASE_URL || selected.baseUrl || '',
    model:env.MODEL_NAME || selected.model || '',
    marketProxy:env.MARKET_PROXY_URL || undefined,researchVerified:false,
    host:env.HOST || '127.0.0.1',port:Number(env.PORT || 8080),modelVerified:false,marketVerified:false,
  };
  config.modelConfigured=Boolean(config.apiKey && config.baseUrl && config.model);
  return config;
}

export function publicStatus(config) {
  return {version:'1.0.0',modelConfigured:config.modelConfigured,marketConfigured:true,
    modelVerified:Boolean(config.modelVerified),marketVerified:Boolean(config.marketVerified),modes:['replay','live'],
    publicResearchEnabled:true,researchVerified:Boolean(config.researchVerified),
    modelLabel:config.modelConfigured ? '服务端模型已配置' : '未配置模型',
    dataLabel:'公开股票资料检索已接入，成功范围和数据时间以每次结果为准；无模型时仅预览资料'};
}
