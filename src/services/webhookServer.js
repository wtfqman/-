const http = require('node:http');
const { createLogger } = require('../utils/logger');

const logger = createLogger('webhook-server');

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        reject(new Error('Request body is too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

function createWebhookServer({ config, paymentService, deliveryService, bot }) {
  const server = http.createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== config.webhookPath) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'not_found' }));
      return;
    }

    try {
      const payload = await readJsonBody(req);
      const result = await paymentService.handleYooKassaWebhook(payload);

      if (result.purchase && result.isNewSuccess) {
        await deliveryService.deliverPurchase(
          bot.telegram,
          result.purchase.user.telegramId.toString(),
          result.purchase.id,
          { expectedUserId: result.purchase.userId }
        );
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    } catch (error) {
      logger.error({ error }, 'Webhook processing failed');
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false }));
    }
  });

  return {
    start() {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.webhookPort, () => {
          server.off('error', reject);
          logger.info(
            { port: config.webhookPort, path: config.webhookPath },
            'YooKassa webhook server started'
          );
          resolve();
        });
      });
    },

    close() {
      server.close();
    },
  };
}

module.exports = {
  createWebhookServer,
};
