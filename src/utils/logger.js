const levels = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
};

function serialize(value) {
  return JSON.stringify(value, (_key, item) => {
    if (typeof item === 'bigint') return item.toString();
    if (item instanceof Error) {
      return {
        name: item.name,
        message: item.message,
        stack: item.stack,
        code: item.code,
      };
    }
    return item;
  });
}

function createLogger(scope = 'app') {
  const configuredLevel = process.env.LOG_LEVEL || 'info';
  const minLevel = levels[configuredLevel] ?? levels.info;

  function write(level, payload, message) {
    if (levels[level] > minLevel) return;

    const entry = {
      time: new Date().toISOString(),
      level,
      scope,
      message,
      ...(payload && typeof payload === 'object' ? payload : { payload }),
    };

    const line = serialize(entry);
    if (level === 'error') {
      console.error(line);
      return;
    }
    if (level === 'warn') {
      console.warn(line);
      return;
    }
    console.log(line);
  }

  return {
    error: (payload, message = 'error') => write('error', payload, message),
    warn: (payload, message = 'warning') => write('warn', payload, message),
    info: (payload, message = 'info') => write('info', payload, message),
    debug: (payload, message = 'debug') => write('debug', payload, message),
    child: (childScope) =>
      createLogger(typeof childScope === 'string' ? `${scope}:${childScope}` : `${scope}:child`),
  };
}

module.exports = {
  createLogger,
};
