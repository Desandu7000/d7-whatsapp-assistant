// PM2 ecosystem configuration for DΞV7 WhatsApp Assistant
// Usage: pm2 start ecosystem.config.cjs
// Note: .cjs extension required because package.json uses "type": "module"

module.exports = {
  apps: [
    {
      name: 'dev7-assistant',
      script: 'main.js',
      watch: false,
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      max_memory_restart: '500M',
      env: {
        NODE_ENV: 'production'
      }
    },
    {
      name: 'dev7-monitor',
      script: 'pm2_monitor.js',
      watch: false,
      autorestart: true,
      restart_delay: 5000,
      env: {
        NODE_ENV: 'production'
      }
    }
  ]
};
