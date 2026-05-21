require('../config/env');

const { PrismaClient } = require('@prisma/client');
const { createLogger } = require('../utils/logger');

const logger = createLogger('prisma');

const prisma = new PrismaClient({
  log:
    process.env.NODE_ENV === 'development'
      ? [
          { emit: 'event', level: 'error' },
          { emit: 'event', level: 'warn' },
        ]
      : [{ emit: 'event', level: 'error' }],
});

prisma.$on('error', (event) => logger.error({ event }, 'Prisma error'));
prisma.$on('warn', (event) => logger.warn({ event }, 'Prisma warning'));

module.exports = prisma;
